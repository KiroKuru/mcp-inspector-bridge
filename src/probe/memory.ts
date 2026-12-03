// @ts-nocheck
export function initMemory() {
    // 極值儲存器，壽命貫穿探針全程
    const memExtrema = {};

    window.__mcpGetMemoryRanking = function () {
        const eng = window.cc;
        if (!eng || !eng.assetManager || !eng.assetManager.assets) return null;

        const assets = eng.assetManager.assets;
        const bundles = eng.assetManager.bundles; // Map<string, Bundle> (2.4+)

        const globalResources = [];
        const bundleDataMap = {};
        const ownerMap = {}; // texture uuid -> list of parent asset names

        // Pass 1: 建立紋理歸屬反向映射表
        if (assets.forEach) {
            assets.forEach((asset, auuid) => {
                if (!asset) return;
                try {
                    if ((asset.constructor && asset.constructor.name === 'SpriteFrame') || (eng.SpriteFrame && asset instanceof eng.SpriteFrame)) {
                        let tex = asset._texture;
                        if (!tex && typeof asset.getTexture === 'function') tex = asset.getTexture();
                        if (tex) {
                            let tid = tex._uuid || tex.id || tex._id;
                            if (tid) {
                                if (!ownerMap[tid]) ownerMap[tid] = [];
                                let sName = asset.name || asset._name;
                                if (sName && sName !== 'Unnamed' && sName.indexOf(auuid.substring(0, 8)) === -1 && ownerMap[tid].indexOf(sName) === -1) {
                                    ownerMap[tid].push(sName);
                                }
                            }
                        }
                    }
                } catch (e) { }
            });
        }

        // 1. 初始化存在的 bundle 容器
        if (bundles && bundles.forEach) {
            bundles.forEach((bundle, name) => {
                bundleDataMap[name] = { name: name, currentMemory: 0, resources: [] };
            });
        } else if (bundles) {
            // Fallback for older maps or undefined
            for (let name in bundles) {
                if (typeof bundles[name] === 'object') {
                    bundleDataMap[name] = { name: name, currentMemory: 0, resources: [] };
                }
            }
        }

        // 虛擬兜底區
        bundleDataMap['[Internal/Global]'] = { name: '[Internal/Global]', currentMemory: 0, resources: [] };

        // 輔助函式，粗略或精確地計算單個資源的記憶體位元組數
        function getAssetSize(asset) {
            if (!asset) return 0;
            // 若有原生標記則非常準確
            if (asset._nativeSize !== undefined) return asset._nativeSize;
            if (asset._nativeAsset && asset._nativeAsset.byteLength) return asset._nativeAsset.byteLength;

            let cName = '';
            if (asset.__classname__) {
                cName = asset.__classname__;
            } else if (eng.js && typeof eng.js.getClassName === 'function') {
                cName = eng.js.getClassName(asset) || '';
            }
            const typeStr = cName || (asset.constructor ? asset.constructor.name : 'Unknown');

            if (typeStr.indexOf('Texture2D') !== -1 || (eng.Texture2D && asset instanceof eng.Texture2D)) {
                const w = asset.width || 0;
                const h = asset.height || 0;
                let bpp = 4; // 預設 rgba8888 估算
                return w * h * bpp;
            }
            if ((typeStr.indexOf('AudioClip') !== -1 || (eng.AudioClip && asset instanceof eng.AudioClip)) && asset._duration) {
                // 預估 128kbps 的音訊在解壓時的體積 (簡單粗暴的下限預估)
                return Math.floor(asset._duration * 128 * 1024 / 8);
            }
            if (typeStr.indexOf('SpriteFrame') !== -1 || (eng.SpriteFrame && asset instanceof eng.SpriteFrame)) {
                // 引用類資源，其巨大記憶體本身落在依存的 Texture(圖集) 上，切勿重複累積大片 Bytes 導致虛高
                return 128; // 中繼資料佔位
            }
            if (typeStr.indexOf('Skeleton') !== -1 || (eng.sp && eng.sp.SkeletonData && asset instanceof eng.sp.SkeletonData)) {
                return 2048; // JSON 骨骼點及拓撲
            }
            return 512; // 其他微型資源：Prefab/Material/Effect 等
        }

        // 2. 遍歷所有存活 asset
        if (assets.forEach) {
            assets.forEach((asset, uuid) => {
                if (!asset) return;

                let typeName = (asset.constructor && asset.constructor.name) || (asset.__classname__) || 'Asset';
                // cc.js.getClassName 更好
                if (eng.js && typeof eng.js.getClassName === 'function') {
                    const cName = eng.js.getClassName(asset);
                    if (cName) typeName = cName;
                }

                // 優先尋找它的 Bundle 歸屬與原生建置路徑 (大幅降低大批 Unnamed 現象)
                let foundBundle = false;
                let bNameTarget = '[Internal/Global]';
                let bundleInfoPath = '';

                if (bundles && bundles.forEach) {
                    bundles.forEach((bundle, bName) => {
                        if (!foundBundle && bundle.getAssetInfo) {
                            const info = bundle.getAssetInfo(uuid);
                            if (info) {
                                foundBundle = true;
                                bNameTarget = bName;
                                if (info.path) {
                                    const parts = info.path.split(/[\/\\]/);
                                    bundleInfoPath = parts[parts.length - 1];
                                }
                            }
                        }
                    });
                }

                // 多級名稱回落策略與污染判定
                function isUselessName(n, u) {
                    if (!n) return true;
                    if (n === 'Unnamed' || n === 'Unknown') return true;
                    const shortU = u.substring(0, 8);
                    // 包含了原資產 UUID 截斷序列的名稱往往是引擎底層生成的臨時無意義名
                    if (n.indexOf(shortU) !== -1) return true;
                    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-/.test(n)) return true;
                    return false;
                }

                let name = bundleInfoPath;
                if (isUselessName(name, uuid)) name = asset.name || asset._name;
                if (isUselessName(name, uuid)) {
                    if (asset.nativeUrl) {
                        const urlParts = String(asset.nativeUrl).split(/[\/\\]/);
                        name = urlParts[urlParts.length - 1]; // 通常是 xxxxxxxx.png，但可能被上方的 shortU 攔下來
                    }
                }

                // 依然無意義？使用反向掃描探測到的擁有者名字 (針對依附物件提取)
                if (isUselessName(name, uuid) && ownerMap[uuid] && ownerMap[uuid].length > 0) {
                    name = '[Tex] ' + ownerMap[uuid][0]; // 借用父層名字
                }

                if (isUselessName(name, uuid)) {
                    name = '[Unnamed] ' + uuid.substring(0, 8);
                }

                const refCount = asset.refCount || 0;
                const size = getAssetSize(asset);

                const resItem = {
                    id: uuid,
                    name: name,
                    type: typeName,
                    memory: size,
                    refCount: refCount
                };

                if (bundleDataMap[bNameTarget]) {
                    bundleDataMap[bNameTarget].resources.push(resItem);
                    bundleDataMap[bNameTarget].currentMemory += size;
                }
            });
        }

        // 3. 建構回傳列表、排序，並更新極值記錄
        const resultList = [];
        const allRes = [];
        let totalMem = 0;

        for (let bName in bundleDataMap) {
            const block = bundleDataMap[bName];
            totalMem += block.currentMemory;

            if (!memExtrema[bName]) {
                memExtrema[bName] = { max: block.currentMemory, min: block.currentMemory };
            } else {
                // Min 處理：因為初始化或全空期間可能是0，碰到真實有效波谷時才拉低
                if (memExtrema[bName].min === 0 && block.currentMemory > 0) {
                    memExtrema[bName].min = block.currentMemory;
                } else if (block.currentMemory < memExtrema[bName].min && block.currentMemory > 0) {
                    memExtrema[bName].min = block.currentMemory;
                }
                // Max 無腦上抬
                if (block.currentMemory > memExtrema[bName].max) {
                    memExtrema[bName].max = block.currentMemory;
                }
            }

            block.maxMemory = memExtrema[bName].max;
            block.minMemory = memExtrema[bName].min;
            block.resourceCount = block.resources.length;

            // Bundle 內部區域倒序
            block.resources.sort((a, b) => b.memory - a.memory);

            // 收集彙總
            for (let i = 0; i < block.resources.length; i++) {
                allRes.push(block.resources[i]);
            }

            resultList.push(block);
        }

        // 全景榜單倒序
        allRes.sort((a, b) => b.memory - a.memory);

        return {
            totalMemory: totalMem,
            bundles: resultList,
            allResources: allRes
        };
    };
}
