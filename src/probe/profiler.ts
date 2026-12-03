// @ts-nocheck
import { getCcEngine } from './engine-helper';
import { installMaskDiagnostics, restoreMaskDiagnostics } from './mask-diag';

export function initProfiler() {
    // 盡可能早地安裝 getContext 擷取（探針先於引擎執行時，用它拿到引擎自己建立的上下文）
    installContextCapture();

    let lastFrames = 0;
    let lastTime = Date.now();
    let currentFps = 0;

    // 維護一個平滑視窗計算毫秒數
    let accumulatedLogicTime = 0;
    let accumulatedRenderTime = 0;
    let logicFrames = 0;
    let renderFrames = 0;

    // 新增指標累加器
    let accumulatedGpuTime = 0;
    let gpuFrames = 0;
    let gpuStart = 0;

    let accumulatedShaderSwitches = 0;
    let accumulatedTextureBinds = 0;
    let accumulatedVertices = 0;
    let accumulatedTriangles = 0;
    let accumulatedPhysicsTime = 0;
    let physicsFrames = 0;
    let physicsStart = 0;

    let logicStart = 0;
    let renderStart = 0;

    // 幀時間環形緩衝區（≈10 秒視窗 @60fps），用於百分位計算
    const FRAME_TIME_WINDOW = 600;
    const frameDeltas: number[] = [];
    let lastFrameTime = 0;

    let isEventsHooked = false;
    let isWebGLHooked = false;
    let isPhysicsHooked = false;

    // WebGL 統計計數器（每幀重置）
    let frameShaderSwitches = 0;
    let frameTextureBinds = 0;
    let frameVertices = 0;
    let frameTriangles = 0;
    let frameDrawCalls = 0;

    // 著色器切換詳情記錄（count 為累計值，frameCount 為目前統計區間內的次數）
    const shaderSwitchDetails: Map<any, { count: number, lastUsed: number, id: number, frameCount: number, perFrame: number, perSec: number }> = new Map();
    // 紋理綁定詳情記錄
    const textureBindDetails: Map<any, { count: number, lastUsed: number, size: string, id: number, frameCount: number, perFrame: number, perSec: number }> = new Map();
    // 自增 ID 計數器
    let shaderIdCounter = 0;
    let textureIdCounter = 0;
    // WebGL 上下文引用（用於查詢資訊）
    let cachedGL: any = null;

    // 速率統計（每 500ms 結算一次）
    let rateShaderPerFrame = 0;
    let rateShaderPerSec = 0;
    let rateTexturePerFrame = 0;
    let rateTexturePerSec = 0;

    // 資源關聯映射：WebGL 紋理物件 -> Cocos 資源資訊
    const textureToAssetMap: Map<any, { uuid: string, name: string, type: string }> = new Map();
    // 著色器關聯映射：WebGL Program -> Material/Effect 資訊
    const shaderToAssetMap: Map<any, { uuid: string, name: string, type: string }> = new Map();
    // 名稱映射：用於顯示
    const textureNameMap: Map<number, { name: string, uuid: string, type: string }> = new Map();
    const shaderNameMap: Map<number, { name: string, uuid: string, type: string }> = new Map();

    // 建構資源關聯映射 - 改進版本
    function buildAssetMapping() {
        const ccEng = getCcEngine();
        if (!ccEng || !ccEng.assetManager || !ccEng.assetManager.assets) return;

        try {
            // 遍歷所有紋理資源，嘗試多種方式取得底層 WebGL 紋理
            ccEng.assetManager.assets.forEach((asset: any, uuid: string) => {
                if (!asset) return;

                const isTexture = asset instanceof ccEng.Texture2D ||
                    (asset.constructor && asset.constructor.name === 'Texture2D');

                if (isTexture) {
                    const name = asset.name || 'Unnamed';

                    // 深度遍歷尋找 WebGL 紋理物件
                    const findWebGLTexture = (obj: any, depth: number = 0): any => {
                        if (!obj || depth > 3) return null;

                        // 檢查是否是 WebGL 紋理物件
                        if (obj.constructor && obj.constructor.name === 'WebGLTexture') {
                            return obj;
                        }

                        // 檢查常見屬性
                        const props = ['_texture', '_webglObj', '_glTexture', '_glID', 'texture', '_impl', 'impl'];
                        for (const prop of props) {
                            if (obj[prop]) {
                                const result = findWebGLTexture(obj[prop], depth + 1);
                                if (result) return result;
                            }
                        }

                        // 檢查 gfx 紋理物件的 _glTexture
                        if (obj._glTexture !== undefined) {
                            return obj._glTexture;
                        }

                        return null;
                    };

                    const webglTexture = findWebGLTexture(asset);
                    if (webglTexture) {
                        textureToAssetMap.set(webglTexture, {
                            uuid: uuid,
                            name: name,
                            type: 'Texture2D'
                        });
                    }

                    // 也記錄到名稱映射，用於除錯
                    if (asset._nativeAsset) {
                        // 有些紋理有原生資源引用
                        const nativeAsset = asset._nativeAsset;
                        if (nativeAsset && nativeAsset.__uuid) {
                            // 記錄 UUID 關聯
                        }
                    }
                }

                // 關聯 SpriteFrame 的紋理
                const isSpriteFrame = asset instanceof ccEng.SpriteFrame ||
                    (asset.constructor && asset.constructor.name === 'SpriteFrame');

                if (isSpriteFrame) {
                    const name = asset.name || 'Unnamed';
                    const tex = asset._texture || (asset.getTexture && asset.getTexture());
                    if (tex) {
                        const findWebGLTexture = (obj: any, depth: number = 0): any => {
                            if (!obj || depth > 3) return null;
                            if (obj.constructor && obj.constructor.name === 'WebGLTexture') {
                                return obj;
                            }
                            const props = ['_texture', '_webglObj', '_glTexture', '_glID', 'texture', '_impl', 'impl'];
                            for (const prop of props) {
                                if (obj[prop]) {
                                    const result = findWebGLTexture(obj[prop], depth + 1);
                                    if (result) return result;
                                }
                            }
                            return null;
                        };

                        const webglTexture = findWebGLTexture(tex);
                        if (webglTexture) {
                            textureToAssetMap.set(webglTexture, {
                                uuid: uuid,
                                name: name,
                                type: 'SpriteFrame'
                            });
                        }
                    }
                }

                // 關聯材質/Effect（著色器來源）
                const isMaterial = asset instanceof ccEng.Material ||
                    (asset.constructor && asset.constructor.name === 'Material');

                const isEffectAsset = asset instanceof ccEng.EffectAsset ||
                    (asset.constructor && asset.constructor.name === 'EffectAsset');

                if (isMaterial || isEffectAsset) {
                    const name = asset.name || 'Unnamed';
                    const type = isMaterial ? 'Material' : 'EffectAsset';
                    try {
                        // EffectAsset/Material 的結構：techniques -> passes -> program
                        const effect = isMaterial ? (asset._effect || asset.effect) : asset;
                        if (effect) {
                            const techniques = effect._techniques || effect.techniques;
                            if (techniques && Array.isArray(techniques)) {
                                for (const technique of techniques) {
                                    const passes = technique.passes || technique._passes;
                                    if (passes && Array.isArray(passes)) {
                                        for (const pass of passes) {
                                            // pass 有 _programKey 標識著色器程式
                                            const programKey = pass._programKey || pass.programKey;
                                            if (programKey !== undefined && programKey !== null) {
                                                shaderToAssetMap.set(programKey, {
                                                    uuid: uuid,
                                                    name: name,
                                                    type: type
                                                });
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    } catch (e) {
                        // 靜默失敗
                    }
                }
            });

            if (window.__MCP_DEBUG__) {
                console.log('[Profiler] Asset mapping built:', {
                    textures: textureToAssetMap.size,
                    shaders: shaderToAssetMap.size
                });
            }
        } catch (e) {
            if (window.__MCP_DEBUG__) {
                console.warn('[Profiler] buildAssetMapping error:', e);
            }
        }
    }

    // 每 5 秒更新一次資源映射
    setInterval(buildAssetMapping, 5000);
    // 立即建構一次
    setTimeout(buildAssetMapping, 1000);

    // ===== WebGL 上下文取得策略：只複用引擎已建立的上下文，絕不主動建立 =====
    // 背景：canvas.getContext 的上下文屬性只在「第一次建立」時生效。若探針搶在引擎之前
    // 用預設屬性呼叫 getContext('webgl')，預設 stencil 為 false，引擎隨後帶
    // { stencil: true } 拿到的仍是這份無模板緩衝的上下文（屬性被忽略），
    // 依賴模板測試的 cc.Mask 就會失效（子節點被整體裁掉 / 露出白色底）。
    let glHookTarget: any = null;
    let glHookBackup: any = null;
    let glHooksDisabled = false;
    let noContextWarned = false;
    const probeStartTime = Date.now();

    function installContextCapture() {
        if (window.__mcpContextCaptureHooked) return;
        window.__mcpContextCaptureHooked = true;
        try {
            const proto = HTMLCanvasElement.prototype;
            const originalGetContext = proto.getContext;
            proto.getContext = function (type: string, attrs: any) {
                const ctx = originalGetContext.apply(this, arguments as any);
                try {
                    if (ctx && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
                        const ccEng = getCcEngine();
                        const engineGL = ccEng && ccEng.game ? ccEng.game._renderContext : null;
                        const isGameCanvas = this.id === 'GameCanvas' ||
                            (ccEng && ccEng.game && ccEng.game.canvas === this);
                        // 只記錄落在遊戲畫布上的上下文，避免誤拿離屏/特效畫布的上下文
                        if (isGameCanvas || !window.__mcpGLContext) {
                            window.__mcpGLContext = ctx;
                            window.__mcpGLContextInfo = {
                                type: type,
                                attrs: attrs || null,
                                actual: typeof ctx.getContextAttributes === 'function' ? ctx.getContextAttributes() : null,
                                canvasId: this.id || '',
                                canvasSize: this.width + 'x' + this.height,
                                createdAt: Date.now(),
                                engineContextAssignedAtCapture: !!(engineGL && engineGL === ctx),
                                isGameCanvas: !!isGameCanvas,
                            };
                        }
                        if (typeof window.__mcpOnGLContextReady === 'function') {
                            try { window.__mcpOnGLContextReady(ctx); } catch (e) { }
                        }
                    }
                } catch (e) { }
                return ctx;
            };
        } catch (e) { }
    }

    function resolveExistingGL() {
        // 1) Cocos 2.4 引擎自己快取的上下文（最可靠：屬性一定是引擎申請的那一份）
        try {
            const ccEng = getCcEngine();
            if (ccEng && ccEng.game && ccEng.game._renderContext) {
                return { gl: ccEng.game._renderContext, source: 'cc.game._renderContext' };
            }
        } catch (e) { }
        // 2) 引擎呼叫 getContext 時被擷取的上下文（探針先於引擎執行的場景）
        if (window.__mcpGLContext) {
            return { gl: window.__mcpGLContext, source: 'getContext-capture' };
        }
        // 3) 絕不 fallback 到 canvas.getContext()：寧可暫不統計，也不能搶跑建立上下文
        return null;
    }

    function installGLHooks(gl: any) {
        const backup: any = {};

        // Hook useProgram - Shader 切換
        backup.useProgram = gl.useProgram;
        const originalUseProgram = gl.useProgram.bind(gl);
        gl.useProgram = function (program: any) {
            frameShaderSwitches++;
            if (program) {
                let info = shaderSwitchDetails.get(program);
                if (!info) {
                    info = { count: 0, lastUsed: 0, id: ++shaderIdCounter, frameCount: 0, perFrame: 0, perSec: 0 };
                    shaderSwitchDetails.set(program, info);

                    // 嘗試從 Cocos 渲染管線取得目前材質資訊
                    try {
                        const ccEng = getCcEngine();
                        if (ccEng && ccEng.renderer) {
                            // Cocos 2.4 renderer 可能有 _currentMaterial 或類似屬性
                            const mat = ccEng.renderer._material ||
                                       ccEng.renderer._currentMaterial ||
                                       (ccEng.director && ccEng.director._scene);
                            if (mat && mat._effect) {
                                // 嘗試關聯
                            }
                        }
                    } catch (e) { }
                }
                info.count++;
                info.frameCount++;
                info.lastUsed = Date.now();
            }
            return originalUseProgram(program);
        };

        // Hook createTexture - 追蹤紋理建立
        backup.createTexture = gl.createTexture;
        const originalCreateTexture = gl.createTexture.bind(gl);
        gl.createTexture = function () {
            const texture = originalCreateTexture();
            if (texture) {
                // 記錄建立的紋理，用於後續關聯
                if (!texture.__mcpId) {
                    texture.__mcpId = ++textureIdCounter;
                }
            }
            return texture;
        };

        // Hook texImage2D - 紋理上傳時建立資源關聯
        backup.texImage2D = gl.texImage2D;
        const originalTexImage2D = gl.texImage2D.bind(gl);
        gl.texImage2D = function (...args: any[]) {
            // 目前綁定的紋理
            const currentTexture = gl.getParameter(gl.TEXTURE_BINDING_2D);
            if (currentTexture && !textureToAssetMap.has(currentTexture)) {
                // 嘗試從呼叫堆疊或參數推斷資源來源
                // 對於 Cocos，紋理資料通常來自 Image/Canvas/Video 元素
                const source = args[5] || args[6]; // pixels 參數
                if (source) {
                    // 記錄來源資訊
                    const sourceInfo = {
                        uuid: '',
                        name: source.__assetName || source.src || 'Unknown',
                        type: source.constructor ? source.constructor.name : 'Unknown'
                    };
                    // 嘗試關聯到最近建立的資源
                    // 這裡可以新增更精確的關聯邏輯
                }
            }
            return originalTexImage2D.apply(gl, args);
        };

        // Hook bindTexture - 紋理綁定
        backup.bindTexture = gl.bindTexture;
        const originalBindTexture = gl.bindTexture.bind(gl);
        gl.bindTexture = function (target: number, texture: any) {
            if (texture) {
                frameTextureBinds++;
                // 確保紋理有 ID
                if (!texture.__mcpId) {
                    texture.__mcpId = ++textureIdCounter;
                }

                let info = textureBindDetails.get(texture);
                if (!info) {
                    info = { count: 0, lastUsed: 0, size: '', id: texture.__mcpId, frameCount: 0, perFrame: 0, perSec: 0 };
                    textureBindDetails.set(texture, info);
                    // 除錯：記錄新紋理物件
                    if (window.__MCP_DEBUG__) {
                        const isMapped = textureToAssetMap.has(texture);
                        console.log(`[Profiler] New texture bound: #${info.id}, mapped=${isMapped}`);
                    }
                }
                info.count++;
                info.frameCount++;
                info.lastUsed = Date.now();
                // 嘗試取得紋理尺寸（WebGL1 沒有 getTexLevelParameter，會直接拋錯並被忽略）
                try {
                    const level = 0;
                    const width = gl.getTexLevelParameter(target, level, gl.TEXTURE_WIDTH);
                    const height = gl.getTexLevelParameter(target, level, gl.TEXTURE_HEIGHT);
                    if (width && height) info.size = `${width}x${height}`;
                } catch (e) { }
            }
            return originalBindTexture(target, texture);
        };

        // Hook drawArrays - 統計頂點和三角形
        backup.drawArrays = gl.drawArrays;
        const originalDrawArrays = gl.drawArrays.bind(gl);
        gl.drawArrays = function (mode: number, first: number, count: number) {
            frameDrawCalls++;
            frameVertices += count;
            if (mode === gl.TRIANGLES) frameTriangles += count / 3;
            else if (mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN) frameTriangles += Math.max(0, count - 2);
            return originalDrawArrays(mode, first, count);
        };

        // Hook drawElements - 統計頂點和三角形
        backup.drawElements = gl.drawElements;
        const originalDrawElements = gl.drawElements.bind(gl);
        gl.drawElements = function (mode: number, count: number, type: number, offset: number) {
            frameDrawCalls++;
            frameVertices += count;
            if (mode === gl.TRIANGLES) frameTriangles += count / 3;
            else if (mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN) frameTriangles += Math.max(0, count - 2);
            return originalDrawElements(mode, count, type, offset);
        };

        glHookBackup = backup;
        glHookTarget = gl;
    }

    function tryHookWebGL() {
        if (isWebGLHooked || glHooksDisabled) return;

        const resolved = resolveExistingGL();
        if (!resolved) {
            if (!noContextWarned && Date.now() - probeStartTime > 5000) {
                noContextWarned = true;
                if (window.__MCP_DEBUG__) {
                    console.log('[Profiler] 暫未取得到引擎 WebGL 上下文，效能統計等待引擎初始化（探針不會主動建立上下文，以免破壞 cc.Mask 的模板緩衝）');
                }
            }
            return;
        }

        isWebGLHooked = true;
        cachedGL = resolved.gl;
        window.__mcpGLContextSource = resolved.source;
        installGLHooks(resolved.gl);
        // 遮罩診斷：唯讀旁路記錄 stencil 呼叫，用於定位 Mask 異常
        try { installMaskDiagnostics(resolved.gl); } catch (e) { }

        const ctxAttrs = (() => {
            try { return resolved.gl.getContextAttributes ? resolved.gl.getContextAttributes() : null; } catch (e) { return null; }
        })();
        if (window.__MCP_DEBUG__) {
            console.log(`[Profiler] WebGL Hook 已掛載 | 上下文來源: ${resolved.source} | stencil=${ctxAttrs ? ctxAttrs.stencil : '?'} | alpha=${ctxAttrs ? ctxAttrs.alpha : '?'} | premultipliedAlpha=${ctxAttrs ? ctxAttrs.premultipliedAlpha : '?'}`);
        }

        window.__mcpGLHookStatus = function () {
            return {
                hooked: !!glHookTarget && !glHooksDisabled,
                disabledByUser: glHooksDisabled,
                contextSource: resolved.source,
                contextIsEngineContext: (() => {
                    try {
                        const cc = getCcEngine();
                        return !!(cc && cc.game && cc.game._renderContext === resolved.gl);
                    } catch (e) { return false; }
                })(),
                contextInfo: window.__mcpGLContextInfo || null,
                contextAttributes: ctxAttrs,
                stencilBits: (() => { try { return resolved.gl.getParameter(resolved.gl.STENCIL_BITS); } catch (e) { return null; } })(),
            };
        };

        // A/B 排查開關：還原全部 WebGL Hook，用於確認遮罩問題是否由本插件的 GL 包裝引起
        window.__mcpDisableGLHooks = function () {
            if (!glHookTarget || !glHookBackup) {
                console.warn('[Profiler] 目前沒有可還原的 WebGL Hook');
                return false;
            }
            Object.keys(glHookBackup).forEach((name) => {
                try { glHookTarget[name] = glHookBackup[name]; } catch (e) { }
            });
            try { restoreMaskDiagnostics(); } catch (e) { }
            glHooksDisabled = true;
            isWebGLHooked = true; // 阻止 500ms 輪詢重新掛載
            console.warn('[Profiler] 已還原全部 WebGL Hook（A/B 排查模式）。若此時遮罩立即恢復，說明問題出在 WebGL 包裝層；重新整理頁面即可恢復效能統計。');
            return true;
        };
    }

    function tryHookDirectorEvents() {
        if (isEventsHooked) return;
        const ccEng = getCcEngine();
        if (!ccEng || !ccEng.director) return;
        isEventsHooked = true;

        lastFrames = ccEng.director.getTotalFrames ? ccEng.director.getTotalFrames() : 0;

        // 即時邏輯消耗竊聽器
        ccEng.director.on(ccEng.Director.EVENT_BEFORE_UPDATE, () => {
            logicStart = performance.now();
            // 記錄幀間間隔
            if (lastFrameTime > 0) {
                const delta = logicStart - lastFrameTime;
                frameDeltas.push(delta);
                if (frameDeltas.length > FRAME_TIME_WINDOW) frameDeltas.shift();
            }
            lastFrameTime = logicStart;
        });
        ccEng.director.on(ccEng.Director.EVENT_AFTER_UPDATE, () => {
            accumulatedLogicTime += (performance.now() - logicStart);
            logicFrames++;
        });

        // 即時渲染消耗竊聽器
        ccEng.director.on(ccEng.Director.EVENT_BEFORE_DRAW, () => {
            renderStart = performance.now();
            // 每幀開始時重置 WebGL 統計
            frameShaderSwitches = 0;
            frameTextureBinds = 0;
            frameVertices = 0;
            frameTriangles = 0;
            frameDrawCalls = 0;
        });
        ccEng.director.on(ccEng.Director.EVENT_AFTER_DRAW, () => {
            accumulatedRenderTime += (performance.now() - renderStart);
            renderFrames++;
            // 累加 WebGL 統計
            accumulatedShaderSwitches += frameShaderSwitches;
            accumulatedTextureBinds += frameTextureBinds;
            accumulatedVertices += frameVertices;
            accumulatedTriangles += frameTriangles;
        });

        // 物理步進耗時竊聽器
        if (ccEng.PhysicsManager && ccEng.PhysicsManager.instance) {
            const pm = ccEng.PhysicsManager.instance;
            const originalStep = pm.step;
            pm.step = function (dt: number) {
                physicsStart = performance.now();
                const result = originalStep.apply(this, arguments);
                accumulatedPhysicsTime += (performance.now() - physicsStart);
                physicsFrames++;
                return result;
            };
            isPhysicsHooked = true;
        }
    }

    tryHookDirectorEvents();
    tryHookWebGL();

    // 快取給主行程輪詢拿的變數
    let displayLogicTime = 0;
    let displayRenderTime = 0;
    let displayGpuTime = 0;
    let displayShaderSwitches = 0;
    let displayTextureBinds = 0;
    let displayVertices = 0;
    let displayTriangles = 0;
    let displayPhysicsTime = 0;
    let displayJsHeapUsed = 0;
    let displayJsHeapTotal = 0;

    setInterval(() => {
        tryHookDirectorEvents();
        tryHookWebGL();
        const ccEng = getCcEngine();
        if (!ccEng || !ccEng.director) return;

        const now = Date.now();
        const frames = ccEng.director.getTotalFrames ? ccEng.director.getTotalFrames() : 0;
        const dt = (now - lastTime) / 1000;
        if (dt > 0) {
            currentFps = Math.max(0, Math.round((frames - lastFrames) / dt));
        }
        lastTime = now;
        lastFrames = frames;

        // 平滑計算平均耗時，保留 2 位小數
        displayLogicTime = logicFrames > 0 ? Number((accumulatedLogicTime / logicFrames).toFixed(2)) : 0;
        displayRenderTime = renderFrames > 0 ? Number((accumulatedRenderTime / renderFrames).toFixed(2)) : 0;
        displayGpuTime = gpuFrames > 0 ? Number((accumulatedGpuTime / gpuFrames).toFixed(2)) : 0;
        displayVertices = Math.round(accumulatedVertices / Math.max(renderFrames, 1));
        displayTriangles = Math.round(accumulatedTriangles / Math.max(renderFrames, 1));
        displayPhysicsTime = physicsFrames > 0 ? Number((accumulatedPhysicsTime / physicsFrames).toFixed(2)) : 0;

        // 結算著色器/紋理速率（每幀 + 每秒），並清零區間計數
        const framesInWindow = Math.max(renderFrames, 1);
        const elapsedSec = dt > 0 ? dt : 0.5;
        rateShaderPerFrame = Number((accumulatedShaderSwitches / framesInWindow).toFixed(1));
        rateShaderPerSec = Math.round(accumulatedShaderSwitches / elapsedSec);
        rateTexturePerFrame = Number((accumulatedTextureBinds / framesInWindow).toFixed(1));
        rateTexturePerSec = Math.round(accumulatedTextureBinds / elapsedSec);

        // 疊加框也展示每幀次數，與詳情面板口徑一致
        displayShaderSwitches = rateShaderPerFrame;
        displayTextureBinds = rateTexturePerFrame;

        shaderSwitchDetails.forEach((info) => {
            info.perFrame = Number((info.frameCount / framesInWindow).toFixed(2));
            info.perSec = Math.round(info.frameCount / elapsedSec);
            info.frameCount = 0;
        });
        textureBindDetails.forEach((info) => {
            info.perFrame = Number((info.frameCount / framesInWindow).toFixed(2));
            info.perSec = Math.round(info.frameCount / elapsedSec);
            info.frameCount = 0;
        });

        // JS Heap 記憶體 - 嘗試多種方式
        if (typeof performance !== 'undefined') {
            // 方式1: performance.memory (Chrome/Electron)
            if ((performance as any).memory) {
                displayJsHeapUsed = Math.round((performance as any).memory.usedJSHeapSize / 1024 / 1024 * 100) / 100;
                displayJsHeapTotal = Math.round((performance as any).memory.totalJSHeapSize / 1024 / 1024 * 100) / 100;
            }
            // 方式2: performance.measureUserAgentSpecificMemory (需要 await，非同步)
            // 方式3: process.memoryUsage (Node.js/Electron renderer)
            else if (typeof process !== 'undefined' && process.memoryUsage) {
                try {
                    const mem = process.memoryUsage();
                    displayJsHeapUsed = Math.round(mem.heapUsed / 1024 / 1024 * 100) / 100;
                    displayJsHeapTotal = Math.round(mem.heapTotal / 1024 / 1024 * 100) / 100;
                } catch (e) { }
            }
        }

        // 重置累加器
        accumulatedLogicTime = 0;
        logicFrames = 0;
        accumulatedRenderTime = 0;
        renderFrames = 0;
        accumulatedGpuTime = 0;
        gpuFrames = 0;
        accumulatedShaderSwitches = 0;
        accumulatedTextureBinds = 0;
        accumulatedVertices = 0;
        accumulatedTriangles = 0;
        accumulatedPhysicsTime = 0;
        physicsFrames = 0;

    }, 500); // 也是 500ms，和 FPS 一起重新整理平滑

    window.__mcpProfilerTick = function () {
        // 讀取 DrawCall: 優先從 WebGL hook 取得，回退到 renderer
        let drawCall = frameDrawCalls;
        const ccEng = getCcEngine();

        try {
            if (drawCall === 0 && ccEng && ccEng.renderer && typeof ccEng.renderer.drawCalls !== 'undefined') {
                drawCall = ccEng.renderer.drawCalls;
            }
        } catch (e) { }

        // 計算幀率分位統計
        let avgFps = 0, fps1pLow = 0, fps01pLow = 0;
        if (frameDeltas.length > 30) {
            const sorted = [...frameDeltas].sort((a, b) => a - b);
            const avg = sorted.reduce((s, v) => s + v, 0) / sorted.length;
            avgFps = Math.round(1000 / avg * 10) / 10;
            const idx99 = Math.min(Math.ceil(sorted.length * 0.99) - 1, sorted.length - 1);
            const idx999 = Math.min(Math.ceil(sorted.length * 0.999) - 1, sorted.length - 1);
            fps1pLow = Math.round(1000 / Math.max(sorted[idx99], 0.1));
            fps01pLow = Math.round(1000 / Math.max(sorted[idx999], 0.1));
        }

        return {
            fps: currentFps,
            avgFps: avgFps,
            fps1pLow: fps1pLow,
            fps01pLow: fps01pLow,
            drawCall: drawCall,
            logicTime: displayLogicTime,
            renderTime: displayRenderTime,
            gpuTime: displayGpuTime,
            shaderSwitches: displayShaderSwitches,
            textureBinds: displayTextureBinds,
            vertices: displayVertices,
            triangles: displayTriangles,
            physicsTime: displayPhysicsTime,
            jsHeapUsed: displayJsHeapUsed,
            jsHeapTotal: displayJsHeapTotal
        };
    };

    window.__mcpCountNodes = function () {
        const ccEng = getCcEngine();
        const scene = ccEng ? ccEng.director.getScene() : null;
        if (!scene) return 0;
        function count(node: any): number {
            let n = 1;
            if (node.children) {
                for (let i = 0; i < node.children.length; i++) {
                    n += count(node.children[i]);
                }
            }
            return n;
        }
        return count(scene);
    };

    // 著色器與紋理綁定詳情介面
    window.__mcpGetShaderTextureDetails = function () {
        // 統計符合情況
        let matchedCount = 0;
        let totalCount = 0;

        // 轉換 Map 為陣列，按呼叫次數排序
        const shaders = Array.from(shaderSwitchDetails.entries())
            .map(([program, info]) => {
                totalCount++;
                // 取得關聯的資源資訊
                const assetInfo = shaderToAssetMap.get(program);
                let name = `Shader #${info.id}`;
                let assetUuid = '';
                let assetName = '';
                let assetType = '';

                if (assetInfo) {
                    matchedCount++;
                    assetUuid = assetInfo.uuid;
                    assetName = assetInfo.name;
                    assetType = assetInfo.type;
                    name = `${assetInfo.name}`;
                } else {
                    // 嘗試從著色器原始碼中提取名稱標識
                    try {
                        if (cachedGL && program) {
                            const attachedShaders = cachedGL.getAttachedShaders(program);
                            if (attachedShaders && attachedShaders.length > 0) {
                                const source = cachedGL.getShaderSource(attachedShaders[0]);
                                if (source) {
                                    // 嘗試提取 #define NAME 或註解中的名稱
                                    let shaderName = '';

                                    // 尋找 #define 定義（如 #define USE_TEXTURE）
                                    const defineMatch = source.match(/#define\s+(\w+)/);
                                    if (defineMatch) {
                                        shaderName = defineMatch[1];
                                    }

                                    // 尋找頂點/片元標識
                                    if (!shaderName) {
                                        if (source.indexOf('gl_Position') !== -1) {
                                            shaderName = 'Vertex';
                                        } else if (source.indexOf('gl_FragColor') !== -1 || source.indexOf('gl_FragData') !== -1) {
                                            shaderName = 'Fragment';
                                        }
                                    }

                                    // 尋找 precision 聲明判斷類型
                                    if (!shaderName) {
                                        if (source.indexOf('attribute') !== -1) {
                                            shaderName = 'Vertex';
                                        } else if (source.indexOf('varying') !== -1 && source.indexOf('uniform') !== -1) {
                                            shaderName = 'Fragment';
                                        }
                                    }

                                    // 最終顯示
                                    if (shaderName) {
                                        name = `${shaderName} Shader #${info.id}`;
                                    } else {
                                        name = `Shader #${info.id}`;
                                    }
                                }
                            }
                        }
                    } catch (e) { }
                }

                return {
                    id: name,
                    rawId: info.id,
                    count: info.count,
                    perFrame: info.perFrame,
                    perSec: info.perSec,
                    lastUsed: info.lastUsed,
                    assetUuid: assetUuid,
                    assetName: assetName,
                    assetType: assetType
                };
            })
            .sort((a, b) => (b.perSec - a.perSec) || (b.count - a.count))
            .slice(0, 50);

        const textures = Array.from(textureBindDetails.entries())
            .map(([texture, info]) => {
                totalCount++;
                // 取得關聯的資源資訊
                const assetInfo = textureToAssetMap.get(texture);
                let name = `Texture #${info.id}`;
                let assetUuid = '';
                let assetName = '';
                let assetType = '';

                if (assetInfo) {
                    matchedCount++;
                    assetUuid = assetInfo.uuid;
                    assetName = assetInfo.name;
                    assetType = assetInfo.type;
                    name = assetInfo.name;
                }

                return {
                    id: name,
                    rawId: info.id,
                    count: info.count,
                    perFrame: info.perFrame,
                    perSec: info.perSec,
                    size: info.size,
                    lastUsed: info.lastUsed,
                    assetUuid: assetUuid,
                    assetName: assetName,
                    assetType: assetType
                };
            })
            .sort((a, b) => (b.perSec - a.perSec) || (b.count - a.count))
            .slice(0, 50);

        // 除錯輸出符合統計
        if (window.__MCP_DEBUG__) {
            console.log(`[Profiler] ShaderTextureDetails: matched=${matchedCount}/${totalCount}, textureMap=${textureToAssetMap.size}, shaderMap=${shaderToAssetMap.size}`);
        }

        return {
            shaderCount: shaderSwitchDetails.size,
            textureCount: textureBindDetails.size,
            shaders,
            textures,
            summary: {
                // 即時速率（每幀 / 每秒）
                shaderPerFrame: rateShaderPerFrame,
                shaderPerSec: rateShaderPerSec,
                texturePerFrame: rateTexturePerFrame,
                texturePerSec: rateTexturePerSec
            }
        };
    };

    // 清空詳情記錄
    window.__mcpClearShaderTextureDetails = function () {
        shaderSwitchDetails.clear();
        textureBindDetails.clear();
        return { success: true };
    };

    // 幀時間歷史資料介面：用於繪製幀時間波形圖
    window.__mcpGetFrameTimeline = function () {
        // 回傳最近的幀時間陣列（ms）以及對應的統計資訊
        return {
            frameTimes: [...frameDeltas],
            capacity: FRAME_TIME_WINDOW
        };
    };

    // ============ 記憶體時間軸與洩漏偵測 ============

    // 記憶體歷史環形緩衝區（≈5 分鐘 @2s 取樣一次 = 150 樣本）
    const MEMORY_HISTORY_CAPACITY = 150;
    const memoryHistory: Array<{ time: number; jsHeapUsed: number; jsHeapTotal: number; totalMemory: number; nodeCount: number }> = [];

    // 洩漏偵測基線：連續取樣對比
    let leakDetectionBaseline: any = null;
    let leakDetectionSamples: Array<{ time: number; jsHeapUsed: number; totalMemory: number }> = [];
    const LEAK_DETECTION_WINDOW = 30; // 30 個樣本用於趨勢分析

    // 取樣記憶體資料
    function sampleMemory() {
        const now = Date.now();
        let jsHeapUsed = 0;
        let jsHeapTotal = 0;

        if (typeof performance !== 'undefined' && (performance as any).memory) {
            jsHeapUsed = (performance as any).memory.usedJSHeapSize;
            jsHeapTotal = (performance as any).memory.totalJSHeapSize;
        } else if (typeof process !== 'undefined' && process.memoryUsage) {
            try {
                const mem = process.memoryUsage();
                jsHeapUsed = mem.heapUsed;
                jsHeapTotal = mem.heapTotal;
            } catch (e) { }
        }

        // 取得資源記憶體總量
        let totalMemory = 0;
        try {
            const ccEng = getCcEngine();
            // 優先複用記憶體排行的完整統計（與「資源記憶體排行」面板同源，避免口徑不一致）
            if (typeof window.__mcpGetMemoryRanking === 'function') {
                const ranking = window.__mcpGetMemoryRanking();
                if (ranking && typeof ranking.totalMemory === 'number') {
                    totalMemory = ranking.totalMemory;
                }
            }
            // 兜底：粗略累加原生資源位元組數
            if (totalMemory === 0 && ccEng && ccEng.assetManager && ccEng.assetManager.assets) {
                ccEng.assetManager.assets.forEach((asset: any, uuid: string) => {
                    if (!asset) return;
                    if (asset._nativeAsset && asset._nativeAsset.byteLength) {
                        totalMemory += asset._nativeAsset.byteLength;
                    }
                });
            }
        } catch (e) { }

        const sample = {
            time: now,
            jsHeapUsed: jsHeapUsed,
            jsHeapTotal: jsHeapTotal,
            totalMemory: totalMemory,
            nodeCount: 0
        };

        memoryHistory.push(sample);
        if (memoryHistory.length > MEMORY_HISTORY_CAPACITY) {
            memoryHistory.shift();
        }

        // 洩漏偵測取樣
        leakDetectionSamples.push({ time: now, jsHeapUsed: jsHeapUsed, totalMemory: totalMemory });
        if (leakDetectionSamples.length > LEAK_DETECTION_WINDOW) {
            leakDetectionSamples.shift();
        }

        return sample;
    }

    // 記憶體歷史資料介面
    window.__mcpGetMemoryTimeline = function () {
        return {
            history: [...memoryHistory],
            capacity: MEMORY_HISTORY_CAPACITY
        };
    };

    // 洩漏偵測介面：基於線性迴歸趨勢分析
    window.__mcpDetectMemoryLeak = function () {
        if (leakDetectionSamples.length < 10) {
            return { leakDetected: false, confidence: 0, trend: 'insufficient_data', details: '取樣資料不足，至少需要 10 個樣本' };
        }

        // 線性迴歸分析 jsHeapUsed 趨勢
        const n = leakDetectionSamples.length;
        const xs = leakDetectionSamples.map((_, i) => i);
        const ys = leakDetectionSamples.map(s => s.jsHeapUsed);

        const sumX = xs.reduce((s, v) => s + v, 0);
        const sumY = ys.reduce((s, v) => s + v, 0);
        const sumXY = xs.reduce((s, x, i) => s + x * ys[i], 0);
        const sumX2 = xs.reduce((s, v) => s + v * v, 0);

        const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
        const intercept = (sumY - slope * sumX) / n;

        // 計算 R² 決定係數（擬合度）
        const meanY = sumY / n;
        const ssTotal = ys.reduce((s, v) => s + (v - meanY) * (v - meanY), 0);
        const ssResidual = ys.reduce((s, y, i) => {
            const predicted = slope * xs[i] + intercept;
            return s + (y - predicted) * (y - predicted);
        }, 0);
        const rSquared = 1 - (ssResidual / ssTotal);

        // 判斷是否存在洩漏
        // 條件：斜率持續為正（記憶體持續成長）且擬合度高
        const slopeKB = slope / 1024; // 轉換為 KB/樣本
        const isLeakDetected = slope > 1024 && rSquared > 0.7; // 斜率 > 1KB/樣本 且 R² > 0.7

        // 趨勢分類
        let trend = 'stable';
        if (Math.abs(slopeKB) > 10) {
            trend = slopeKB > 0 ? 'increasing' : 'decreasing';
        }

        // 預測未來記憶體使用
        const futurePredictedMB = (slope * n * 30 + intercept) / 1024 / 1024; // 30 個樣本後

        return {
            leakDetected: isLeakDetected,
            confidence: Math.min(Math.max(rSquared, 0), 1),
            trend: trend,
            slopeKBPerSample: Math.round(slopeKB * 100) / 100,
            rSquared: Math.round(rSquared * 1000) / 1000,
            futurePredictedMB: Math.round(futurePredictedMB * 100) / 100,
            sampleCount: n,
            details: isLeakDetected
                ? `偵測到潛在記憶體洩漏：每取樣週期成長 ${slopeKB.toFixed(2)} KB，趨勢擬合度 ${(rSquared * 100).toFixed(1)}%`
                : `記憶體趨勢穩定，成長率 ${slopeKB.toFixed(2)} KB/樣本`
        };
    };

    // 手動設定洩漏偵測基線
    window.__mcpSetLeakBaseline = function () {
        leakDetectionBaseline = sampleMemory();
        leakDetectionSamples = []; // 重置取樣視窗
        return { success: true, baseline: leakDetectionBaseline };
    };

    // 定時取樣記憶體資料（每 2 秒）
    setInterval(() => {
        sampleMemory();
    }, 2000);

    // 立即取樣一次
    sampleMemory();
}
