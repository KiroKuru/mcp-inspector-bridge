const { nextTick, onUnmounted, watch } = require('vue');
const { getWebContentsIdCompat } = require('../store');
declare const Editor: any;

export function useNodeSystem(globalState: any, gameView: any, nodeTreeRef: any, activeTab: any) {
    
    const syncNodeDetail = (oldObj: any, newObj: any) => {
        if (!oldObj || oldObj.id !== newObj.id) return newObj;
        for (let key in newObj) {
            if (key !== 'components') oldObj[key] = newObj[key];
        }
        if (oldObj.components && newObj.components && oldObj.components.length === newObj.components.length) {
            for (let i = 0; i < newObj.components.length; i++) {
                const oComp = oldObj.components[i];
                const nComp = newObj.components[i];
                oComp.enabled = nComp.enabled;
                oComp.name = nComp.name;
                if (oComp.properties && nComp.properties) {
                    const pMap: Record<string, any> = {};
                    oComp.properties.forEach((p: any) => pMap[p.key] = p);
                    nComp.properties.forEach((np: any) => {
                        if (pMap[np.key]) {
                            pMap[np.key].value = np.value;
                        } else {
                            oComp.properties.push(np); 
                        }
                    });
                }
            }
        } else {
            oldObj.components = newObj.components;
        }
        return oldObj;
    };

    const isWebViewReady = (wv: any): boolean => {
        if (!wv) return false;
        if (typeof wv.isConnected === 'boolean' && !wv.isConnected) return false;
        try {
            const id = getWebContentsIdCompat(wv);
            if (!id || id <= 0) return false;
            return true;
        } catch (e) {
            return false;
        }
    };

    const onNodeSelect = (node: any, isAutoRefresh: boolean = false) => {
        console.log(`[Vue Store Update] onNodeSelect triggered: id=${node ? node.id : 'null'}, autoRefresh=${isAutoRefresh}`);
        console.log(`[Selection-Debug] Trigger: Panel-onNodeSelect | NodeID: ${node ? node.id : 'null'} | AutoRefresh: ${isAutoRefresh} -> Sending setSelectionTarget to WebView`);
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            try {
                const selCode = `if(window.__mcpCrawler && window.__mcpCrawler.setSelectionTarget){ window.__mcpCrawler.setSelectionTarget(${node ? "'" + node.id + "'" : "null"}); }`;
                wv.executeJavaScript(selCode).catch(() => {});
            } catch (e) {}

            if (!node) {
                if (!isAutoRefresh) globalState.nodeDetail = null;
                return;
            }

            const code = `window.__mcpCrawler ? JSON.stringify(window.__mcpCrawler.getNodeDetail('${node.id}')) : null`;
            wv.executeJavaScript(code).then((res: string) => {
                if (res) {
                    const newObj = JSON.parse(res);
                    const updateState = (finalObj: any) => {
                        if (isAutoRefresh && globalState.nodeDetail && globalState.nodeDetail.id === finalObj.id) {
                            syncNodeDetail(globalState.nodeDetail, finalObj);
                        } else {
                            globalState.nodeDetail = Object.assign({}, finalObj);
                        }
                    };

                    if (!newObj.prefabUuid && typeof Editor !== 'undefined' && Editor.Ipc) {
                        try {
                            Editor.Ipc.sendToPanel('scene', 'scene:query-node', node.id, (err: any, dumpObj: any) => {
                                console.log('[Editor Fallback] scene:query-node result for ' + node.id, { err, dumpObj });
                                if (!err && dumpObj) {
                                    try {
                                        const parsedDump = typeof dumpObj === 'string' ? JSON.parse(dumpObj) : dumpObj;
                                        const v = parsedDump.value || parsedDump;
                                        
                                        // A reliable deep search function to locate the asset uuid within the prefab structure
                                        const findUuid = (obj: any, depth = 0): string | null => {
                                            if (!obj || typeof obj !== 'object' || depth > 6) return null;
                                            
                                            // 預製體引用通常存在 asset 節點下，提取其中的 uuid 值 (同時規避提取到目前節點的自身 uuid 或者是 fileId)
                                            if (obj.uuid && typeof obj.uuid === 'string' && obj.uuid.length > 10 && obj.uuid.indexOf('-') !== -1 && obj.uuid !== node.id) {
                                                return obj.uuid;
                                            }
                                            if (obj._uuid && typeof obj._uuid === 'string' && obj._uuid.length > 10 && obj._uuid.indexOf('-') !== -1 && obj._uuid !== node.id) {
                                                return obj._uuid;
                                            }
                                            
                                            // 遍歷物件，特別是我們要往 .value, .asset 等深入
                                            for (let key in obj) {
                                                if (key === 'fileId' || key === 'root' || key === 'sync') continue; // 跳過不相關的
                                                const res = findUuid(obj[key], depth + 1);
                                                if (res) return res;
                                            }
                                            return null;
                                        };

                                        // Start looking in the prefab property of the node dump
                                        const prefabDump = v.__prefab__ || (v.prefab && v.prefab.value) || v._prefab;
                                        if (prefabDump) {
                                            const foundId = findUuid(prefabDump);
                                            if (foundId) {
                                                newObj.prefabUuid = foundId;
                                                console.log('[Editor Fallback] Successfully located true prefabUuid:', foundId);
                                            } else {
                                                console.warn('[Editor Fallback] Could not find a valid UUID inside the prefab dump object!', prefabDump);
                                            }
                                        }

                                    } catch (e) {
                                        console.error('[Editor Fallback] Error parsing dump:', e);
                                    }
                                }
                                updateState(newObj);
                            });
                        } catch (e) {
                            console.error('[Editor Fallback] sendToPanel error:', e);
                            updateState(newObj);
                        }
                    } else {
                        updateState(newObj);
                    }
                } else {
                    if (!isAutoRefresh) globalState.nodeDetail = null;
                }
            }).catch(() => {
                if (!isAutoRefresh) globalState.nodeDetail = null;
            });
        }
    };

    const onNodeHover = (node: any) => {
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            try {
                const hoverId = node ? node.id : '';
                const code = `if(window.__mcpCrawler && window.__mcpCrawler.setHoverTarget){ window.__mcpCrawler.setHoverTarget('${hoverId}'); }`;
                wv.executeJavaScript(code).catch(() => {});
            } catch (e) {}
        }
    };

    const onUpdateNodeProp = (payload: any) => {
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            const { uuid, compName, propKey, value, compIndex, arrayIndex } = payload;
            let valStr: string;
            if (typeof value === 'string') {
                valStr = JSON.stringify(value);
            } else if (typeof value === 'object' && value !== null) {
                valStr = JSON.stringify(value);
            } else {
                valStr = String(value);
            }
            const compStr = compName ? '"' + compName + '"' : 'null';
            const arrIdxStr = arrayIndex !== undefined ? arrayIndex : -1;
            
            const code = `
                if (window.__mcpCrawler && typeof window.__mcpCrawler.updateNodeProperty === 'function') {
                    window.__mcpCrawler.updateNodeProperty('${uuid}', ${compStr}, '${propKey}', ${valStr}, ${compIndex !== undefined ? compIndex : -1}, ${arrIdxStr});
                } else {
                    console.error("[MCP Bridge] 致命錯誤: window.__mcpCrawler.updateNodeProperty 未就緒或遺失。");
                }
            `;
            const __p1 = wv.executeJavaScript(code);
            if (__p1 && __p1.catch) __p1.catch(() => { });

            try {
                if (!globalState.isEditorSceneActive) {
                    console.warn('[Bridge] 場景未啟用，攔截了向 Editor 的底層 IPC 呼叫以防報錯');
                    return;
                }
                if (typeof Editor !== 'undefined' && Editor.Ipc) {
                    Editor.Ipc.sendToPanel('scene', 'scene:query-node', uuid, (err: any, dumpObj: any) => {
                        if (err) { return; }
                        try {
                            const dump = typeof dumpObj === 'string' ? JSON.parse(dumpObj) : dumpObj;
                            const comps = dump.value.__comps__ || dump.value.components || dump.__comps__ || dump.components || dump;
                            const fs = require('fs');
                            const p = require('path').join(__dirname, '../../../memory/dump.json');
                            fs.writeFileSync(p, JSON.stringify(comps, null, 2));
                        } catch (e: any) {}
                    });
                }
            } catch (e) {
                console.error('[Bridge Webview Error] Failed to query scene node info:', e);
            }
        }
    };

    const toggleNodePicker = () => {
        globalState.isNodePickerActive = !globalState.isNodePickerActive;
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            const method = globalState.isNodePickerActive ? 'enable' : 'disable';
            const code = `if(window.__mcpNodePicker) window.__mcpNodePicker.${method}();`;
            const p = wv.executeJavaScript(code);
            if (p && p.catch) p.catch(()=>{});
        }
    };

    const onRenderDebuggerToggle = (newVal: boolean) => {
        const wv: any = gameView.value;
        if (!isWebViewReady(wv)) return;
        wv.executeJavaScript(`
                var targetWin = window;
                var frm = document.getElementById('GameDiv');
                if (frm && frm.contentWindow && frm.contentWindow.__mcpRenderDebuggerHook) {
                    targetWin = frm.contentWindow;
                }
                if (targetWin.__mcpRenderDebuggerHook) {
                    if (${newVal}) {
                        targetWin.__mcpRenderDebuggerHook.injectHooks();
                    } else {
                        targetWin.__mcpRenderDebuggerHook.restoreHooks();
                    }
                }
            `).catch((err: any) => console.error("[RenderDebugger] executeJavaScript 拋出異常:", err));
    };

    // ===== 補定位狀態：樹快取未命中時掛起，等待重同步資料到達後自動重試 =====
    let pendingLocateUuid: string | null = null; // 掛起待補定位的節點 UUID
    let locateRetryCount = 0;                    // 目前掛起定位已重試次數
    const MAX_LOCATE_RETRY = 3;                  // 重試上限，防止無窮迴圈

    /**
     * 定位並展開指定 UUID 的節點（包含自動切換至節點樹 Tab 邏輯）
     * 樹快取未命中時掛起 pendingLocateUuid，待重同步資料到達後由 watch 自動重試補定位
     * @param uuid 目標節點 UUID
     */
    const locateAndExpandNode = (uuid: string) => {
        if (!uuid) return;
        activeTab.value = 0; // 自動切換至節點樹 Tab
        nextTick(() => {
            const nt: any = nodeTreeRef.value;
            // 首次呼叫的同步異常按未命中處理，避免拋出中斷後續掛起/兜底流程導致定位靜默失敗
            let success = false;
            try {
                success = !!(nt && typeof nt.expandToNode === 'function' && nt.expandToNode(uuid));
            } catch (err) {
                console.warn('[Bridge] expandToNode 首次呼叫異常，轉入補定位重試:', err);
            }
            if (success) {
                // 定位成功：清空掛起狀態（最新定位覆蓋舊掛起）
                pendingLocateUuid = null;
                locateRetryCount = 0;
                return;
            }
            console.warn(`[Bridge] 節點樹快取中未找到節點(UUID: ${uuid})，啟用屬性兜底同步`);
            // 記錄掛起定位（含樹元件未掛載場景），後到拾取覆蓋舊掛起
            pendingLocateUuid = uuid;
            locateRetryCount = 0;
            onNodeSelect({ id: uuid }, true);
            try {
                const syncCode = "if(window.__mcpSyncNodeTree) { window.__mcpSyncNodeTree(); }";
                const wv: any = gameView.value;
                if (wv && typeof wv.executeJavaScript === 'function') {
                    wv.executeJavaScript(syncCode).catch(() => {});
                }
            } catch(err) {}
        });
    };

    /**
     * 監聽節點樹重同步完成（update-tree 回流重新整理 globalState.lastTreeUpdate），
     * 若存在掛起的補定位請求則自動重試展開；最多重試 MAX_LOCATE_RETRY 次後可見告警放棄
     * 注意 1：使用 flush: 'post' 確保重試在元件以新樹完成渲染後執行，避免讀到舊樹
     * 注意 2：lastTreeUpdate 歸零（預覽重新整理/初始化）只是樹失效訊號而非新資料到達，
     *         此時直接忽略且不消耗重試計數，保持掛起定位待重新整理後的真實更新繼續補定位
     */
    watch(() => globalState.lastTreeUpdate, () => {
        if (!pendingLocateUuid) return;
        // 樹失效訊號（預覽重新整理/初始化歸零）：不消耗重試預算，保持掛起定位
        if (globalState.lastTreeUpdate === 0) return;
        try {
            const nt: any = nodeTreeRef.value;
            const success = nt && typeof nt.expandToNode === 'function' && nt.expandToNode(pendingLocateUuid);
            if (success) {
                pendingLocateUuid = null;
                locateRetryCount = 0;
                return;
            }
        } catch (err) {
            console.warn('[Bridge] 補定位重試發生異常:', err);
        }
        locateRetryCount++;
        if (locateRetryCount >= MAX_LOCATE_RETRY) {
            const msg = `[Bridge] 節點樹重同步後仍未找到節點(UUID: ${pendingLocateUuid})，已放棄補定位`;
            if (typeof Editor !== 'undefined' && Editor.warn) Editor.warn(msg);
            else console.warn(msg);
            pendingLocateUuid = null;
            locateRetryCount = 0;
        }
    }, { flush: 'post' });

    const onRenderDebuggerLocate = (id: string) => {
        locateAndExpandNode(id);
    };

    let locateResourceTimer: any = null;
    const locateResource = (res: any) => {
        if (!res || !res.id) return;
        const uuid: string = res.id;
        if (uuid.length < 5 || uuid.startsWith('default-') || uuid.indexOf('preview-') !== -1) return;

        if (locateResourceTimer) clearTimeout(locateResourceTimer);
        locateResourceTimer = setTimeout(() => {
            if (typeof Editor !== 'undefined' && Editor.Ipc) {
                Editor.Ipc.sendToAll('assets:hint', uuid);
            }
        }, 300);
    };

    const onLocateNode = (uuid: string) => {
        if (nodeTreeRef.value) {
            const targetId = uuid;
            const success = (nodeTreeRef.value as any).expandToNode(targetId);
            if (!success) console.warn(`[Bridge] 樹元件未能展開節點：${targetId}`);
        }
    };

    let locateAssetTimeout: any = null;
    const onLocateAsset = (uuid: string) => {
        if (!uuid) return;
        if (locateAssetTimeout) clearTimeout(locateAssetTimeout);
        locateAssetTimeout = setTimeout(() => {
            try {
                let targetUuid = uuid;
                if (uuid.length === 22 || uuid.length === 23) {
                    if (typeof Editor !== 'undefined' && Editor.Utils && Editor.Utils.UuidUtils && Editor.Utils.UuidUtils.decompressUuid) {
                        try {
                            targetUuid = Editor.Utils.UuidUtils.decompressUuid(uuid);
                        } catch (err) {}
                    } else {
                        // Fallback pure JS decompression if Editor.Utils is unavailable in this context
                        try {
                            const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
                            const values = new Array(123);
                            for (let i = 0; i < 123; ++i) values[i] = 0;
                            for (let i = 0; i < 64; ++i) values[BASE64_KEYS.charCodeAt(i)] = i;
                            const HexChars = '0123456789abcdef'.split('');
                            let str = uuid;
                            let hexChars = [];
                            let start = str.length === 23 ? 5 : 2;
                            for (let i = start; i < str.length; i += 2) {
                                let lhs = values[str.charCodeAt(i)];
                                let rhs = values[str.charCodeAt(i + 1)];
                                hexChars.push(HexChars[lhs >> 2]);
                                hexChars.push(HexChars[((lhs & 3) << 2) | Math.floor(rhs / 16)]);
                                hexChars.push(HexChars[rhs & 0xF]);
                            }
                            str = str.slice(0, start) + hexChars.join('');
                            targetUuid = str.slice(0, 8) + '-' + str.slice(8, 12) + '-' + str.slice(12, 16) + '-' + str.slice(16, 20) + '-' + str.slice(20);
                        } catch (err) {}
                    }
                }
                if (typeof Editor !== 'undefined' && Editor.Ipc) Editor.Ipc.sendToAll('assets:hint', targetUuid);
            } catch (e: any) {
                console.warn(`[Bridge] IPC 發送失敗: ${e.message}`);
            }
        }, 300);
    };

    const onPrintComp = (uuid: string, compIndex: number) => {
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            const code = `
                if (window.__mcpCrawler && typeof window.__mcpCrawler.printComponentData === 'function') {
                    window.__mcpCrawler.printComponentData('${uuid}', ${compIndex});
                }
            `;
            const __p = wv.executeJavaScript(code);
            if (__p && __p.catch) __p.catch(() => {});
        }
    };

    const onPrintNode = (uuid: string) => {
        const wv: any = gameView.value;
        if (isWebViewReady(wv)) {
            const code = `
                if (window.__mcpCrawler && typeof window.__mcpCrawler.printNodeData === 'function') {
                    window.__mcpCrawler.printNodeData('${uuid}');
                }
            `;
            const __p = wv.executeJavaScript(code);
            if (__p && __p.catch) __p.catch(() => {});
        }
    };

    // 自動重新整理邏輯
    let autoRefreshTimer: any = null;
    let autoRefreshPaused = false;

    const startAutoRefresh = () => {
        if (autoRefreshTimer) return;
        autoRefreshTimer = setInterval(() => {
            if (autoRefreshPaused) return;
            // 前置攔截：如果在懸停 inspector 面板、未選取節點或者目前分頁並非遊戲檢視場景，放棄請求
            if (globalState.isInspectorHovered) return;
            if (globalState.isInspectorFocused) return;
            if (!globalState.nodeDetail || !globalState.nodeDetail.id) return;
            if (activeTab && activeTab.value !== 0) return;

            onNodeSelect({ id: globalState.nodeDetail.id }, true);
        }, 500);
    };

    const stopAutoRefresh = () => {
        if (autoRefreshTimer) {
            clearInterval(autoRefreshTimer);
            autoRefreshTimer = null;
        }
    };

    startAutoRefresh();

    const _onPanelHide = () => { autoRefreshPaused = true; };
    const _onPanelShow = () => { autoRefreshPaused = false; };
    window.addEventListener('panel-hide', _onPanelHide);
    window.addEventListener('panel-show', _onPanelShow);

    onUnmounted(() => {
        stopAutoRefresh();
        window.removeEventListener('panel-hide', _onPanelHide);
        window.removeEventListener('panel-show', _onPanelShow);
    });

    const exportNodeAsPsd = async (uuid: string, nodeName: string) => {
        const wv: any = gameView.value;
        if (!isWebViewReady(wv)) {
            if (typeof Editor !== 'undefined') Editor.warn('[PSD Export] WebView 未就緒');
            return;
        }

        if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 1. 開始匯出節點: ${nodeName} (${uuid})`);

        // 強行注入最新編譯的 probe.js 確保熱更新
        try {
            const fs = require('fs');
            const path = require('path');
            const probePath = path.join(__dirname, '../../probe.js');
            if (fs.existsSync(probePath)) {
                const freshProbeCode = fs.readFileSync(probePath, 'utf-8');
                await wv.executeJavaScript(freshProbeCode);
            }
        } catch (injectErr) {}

        const code = `window.__mcpCrawler ? window.__mcpCrawler.exportNodeAsPsdData('${uuid}') : null`;
        try {
            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 2. 正在向 WebView 發送腳本抓取節點資料...`);
            const res = await wv.executeJavaScript(code);
            if (!res) {
                if (typeof Editor !== 'undefined') Editor.warn('[PSD Export] 取得節點柵格化資料失敗：WebView 回傳空資料');
                return;
            }
            
            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 3. 成功取得 WebView 資料, 位元組長度: ${res.length}`);
            const parsedData = JSON.parse(res);
            const { width, height, layers } = parsedData;
            if (!layers || layers.length === 0) {
                if (typeof Editor !== 'undefined') Editor.warn('[PSD Export] 沒有可以匯出的圖層（可能圖層沒有渲染元件或未啟用）');
                return;
            }

            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 4. 解析圖層結構成功: 設計解析度為 ${width}x${height}, 圖層數量: ${layers.length}`);

            // 1. 非同步載入所有圖層 Base64 圖片
            const loadImg = (base64Str: string, name: string): Promise<HTMLImageElement | null> => {
                return new Promise((resolve) => {
                    const img = new Image();
                    img.onload = () => {
                        if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] - 成功載入圖片資料: ${name} (尺寸: ${img.width}x${img.height})`);
                        resolve(img);
                    };
                    img.onerror = (e) => {
                        if (typeof Editor !== 'undefined') Editor.error(`[PSD Export] - 圖片資料載入失敗: ${name}`);
                        resolve(null);
                    };
                    img.src = base64Str;
                });
            };

            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 5. 正在非同步載入所有 Base64 圖片資源...`);
            const loadedLayers = await Promise.all(layers.map(async (layer: any, idx: number) => {
                if (layer.imageBase64) {
                    const img = await loadImg(layer.imageBase64, `${layer.name || 'Unnamed'}[${idx}]`);
                    return { ...layer, img };
                }
                return { ...layer, img: null };
            }));

            // 2. 引入 ag-psd 進行打包
            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 6. 正在建構 PSD 樹狀圖層結構...`);
            const { writePsd } = require('ag-psd');
            const psdChildren: any[] = [];
            const stack = [psdChildren];

            let imageCount = 0;
            let groupCount = 0;

            for (const item of loadedLayers) {
                if (item.type === 'group') {
                    groupCount++;
                    const groupNode = {
                        name: item.name,
                        opened: true,
                        children: [] as any[],
                        opacity: item.opacity / 255
                    };
                    stack[stack.length - 1].push(groupNode);
                    stack.push(groupNode.children);
                } else if (item.type === 'group_end') {
                    stack.pop();
                } else if (item.type === 'image') {
                    if (!item.img) {
                        if (typeof Editor !== 'undefined') Editor.warn(`[PSD Export] 忽略空影像圖層: ${item.name}`);
                        continue;
                    }
                    imageCount++;
                    const canvas = document.createElement('canvas');
                    canvas.width = item.width;
                    canvas.height = item.height;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(item.img, 0, 0, item.width, item.height);
                    }
                    
                    if (typeof Editor !== 'undefined') {
                        Editor.log(`[PSD Export] - 放置圖片圖層: ${item.name}, left: ${item.left}, top: ${item.top}, width: ${item.width}, height: ${item.height}`);
                    }
                    
                    stack[stack.length - 1].push({
                        name: item.name,
                        canvas: canvas,
                        left: item.left,
                        top: item.top,
                        opacity: item.opacity / 255
                    });
                }
            }

            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 7. 樹狀建構完成: 圖層群組(資料夾)數: ${groupCount}, 影像圖層數: ${imageCount}`);

            const psdConfig = {
                width: width,
                height: height,
                children: psdChildren
            };

            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 8. 正在透過 ag-psd 序列化為 PSD ArrayBuffer...`);
            const psdBuffer = writePsd(psdConfig);
            if (typeof Editor !== 'undefined') Editor.log(`[PSD Export] 9. 序列化成功, Buffer 大小: ${psdBuffer.byteLength} 位元組`);
            
            // 3. 將 Uint8Array/Buffer 發送給主行程完成系統對話框儲存
            if (typeof Editor !== 'undefined') {
                const arr = Array.from(new Uint8Array(psdBuffer));
                Editor.log(`[PSD Export] 10. 正在發送儲存指令到主行程...`);
                Editor.Ipc.sendToMain('mcp-inspector-bridge:psd-save-file', 
                    { defaultName: `${nodeName}.psd`, bufferArray: arr }, 
                    (err: any, reply: any) => {
                        if (err) {
                            Editor.error('[PSD Export] 儲存檔案時主行程報錯:', err.message || err);
                            return;
                        }
                        if (reply && reply.success) {
                            Editor.log(`[PSD Export] 11. PSD 成功儲存至: ${reply.filePath}`);
                        } else if (reply && reply.canceled) {
                            Editor.log(`[PSD Export] 使用者取消了儲存操作`);
                        }
                    }
                );
            }
        } catch (e: any) {
            if (typeof Editor !== 'undefined') Editor.error('[PSD Export] 匯出異常:', e.stack || e.message || e);
        }
    };

    return {
        onNodeSelect,
        onNodeHover,
        onUpdateNodeProp,
        toggleNodePicker,
        onRenderDebuggerToggle,
        onRenderDebuggerLocate,
        locateAndExpandNode,
        locateResource,
        onLocateNode,
        onLocateAsset,
        onPrintComp,
        onPrintNode,
        exportNodeAsPsd
    };
}
