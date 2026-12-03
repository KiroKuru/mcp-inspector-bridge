// @ts-nocheck
import { Logger } from './logger';
// import { initConsoleHijacker } from './console-hijacker'; // 已廢棄：日誌由主行程 CDP listener 接管
import { initCrawler, syncNodeTree } from './crawler';
import { initHighlighter, startHighlighterHook } from './highlighter';
import { initProfiler } from './profiler';
import { initMemory } from './memory';
import { initRenderDebugger } from './render-debugger';
import { initPicker } from './picker';
import { initMaskDiagnostics } from './mask-diag';

import { getCcEngine } from './engine-helper';

(function () {
    // 冪等性防護：防止 webview 重新整理後探針被重複注入導致定時器累積
    if (window.__mcpProbeInitialized) {
        return;
    }

    // 初始化全域模組暴露區
    // initConsoleHijacker(); // 已廢棄：日誌由主行程 CDP listener 接管
    initCrawler();
    initHighlighter();
    initProfiler();
    initMemory();
    initRenderDebugger();
    initPicker();
    initMaskDiagnostics();

    const DEBUG_INTERVAL = 1000;

    function initProbe() {
        try {
            const ccEng = getCcEngine();
            if (!ccEng || !ccEng.director || !ccEng.director.getScene()) {
                setTimeout(initProbe, 500);
                return;
            }
            const cc = ccEng;

            window.__mcpGetEnvInfo = function () {
                const info: any = {
                    version: cc.ENGINE_VERSION,
                    isNative: cc.sys.isNative,
                    isMobile: cc.sys.isMobile,
                    language: cc.sys.language,
                    designResolution: { width: 0, height: 0 },
                };
                try {
                    if (cc.view && typeof cc.view.getDesignResolutionSize === 'function') {
                        var dr = cc.view.getDesignResolutionSize();
                        info.designResolution = { width: dr.width || 0, height: dr.height || 0 };
                    }
                } catch (e) {}
                try {
                    if (cc.assetManager && cc.assetManager.downloader) {
                        info.downloader = { ...cc.assetManager.downloader };
                    }
                } catch (e) {}
          
                try {
                    if (cc.dynamicAtlasManager) {
                        info.dynamicAtlas = {
                            enabled: cc.dynamicAtlasManager.enabled,
                            maxFrameSize: cc.dynamicAtlasManager.maxFrameSize,
                            textureSize: cc.dynamicAtlasManager.textureSize,
                            maxAtlasCount: cc.dynamicAtlasManager.maxAtlasCount,
                            atlasCount: cc.dynamicAtlasManager.atlasCount,
                            textureBleeding: cc.dynamicAtlasManager.textureBleeding
                        };
                    }
                } catch (e) {}
          
                try {
                    if (cc.director.getPhysicsManager) {
                        const phys = cc.director.getPhysicsManager();
                        let drawFlags = {
                            aabb: false, pair: false, centerOfMass: false, joint: false, shape: false, raw: phys.debugDrawFlags || 0
                        };
                        try {
                            if (cc.PhysicsManager && cc.PhysicsManager.DrawBits && phys.debugDrawFlags) {
                                const bits = cc.PhysicsManager.DrawBits;
                                const f = phys.debugDrawFlags;
                                drawFlags.aabb = !!(f & bits.e_aabbBit);
                                drawFlags.pair = !!(f & bits.e_pairBit);
                                drawFlags.centerOfMass = !!(f & bits.e_centerOfMassBit);
                                drawFlags.joint = !!(f & bits.e_jointBit);
                                drawFlags.shape = !!(f & bits.e_shapeBit);
                            }
                        } catch(e) {}
                        
                        info.physics = {
                            enabled: phys.enabled,
                            allowSleep: phys.allowSleep,
                            maxSubSteps: phys.maxSubSteps,
                            fixedTimeStep: phys.fixedTimeStep,
                            gravity: phys.gravity ? `${phys.gravity.x}, ${phys.gravity.y}` : 'N/A',
                            drawFlags: drawFlags
                        };
                    }
                } catch (e) {}
          
                try {
                    if (cc.director.getCollisionManager) {
                        const col = cc.director.getCollisionManager();
                        info.collision = {
                            enabled: col.enabled,
                            drawBoundingBox: col.enabledDrawBoundingBox,
                            debugDraw: col.enabledDebugDraw
                        };
                    }
                } catch (e) {}
                
                return info;
            };

            // 通知中控面板握手完成
            if (window.__mcpInspector && window.__mcpInspector.sendHandshake) {
                try {
                    window.__mcpInspector.sendHandshake(JSON.stringify(window.__mcpGetEnvInfo()));
                } catch(e) {}
            }
            
            window.__mcpSyncNodeTree = syncNodeTree;

            // 設立每 3 秒的環境變數同步
            setInterval(() => {
                if (window.__mcpActiveTab !== undefined && window.__mcpActiveTab !== 2) return;
                if (window.__mcpInspector && window.__mcpInspector.updateEnv) {
                    try {
                        window.__mcpInspector.updateEnv(JSON.stringify(window.__mcpGetEnvInfo()));
                    } catch(e) {}
                }
            }, 3000);

            // 第一次立刻拉取節點資料並回傳，消除等待延遲
            syncNodeTree();
            
            // 定期提取節點樹 (可最佳化為髒偵測機制，此處暫以 interval 替代)
            setInterval(() => {
                if (window.__mcpActiveTab !== undefined && window.__mcpActiveTab !== 0) return;
                syncNodeTree();
            }, DEBUG_INTERVAL);

            // 標記探針已初始化完成，防止重複注入
            window.__mcpProbeInitialized = true;

            // 啟動高亮懸停偵聽生命週期
            startHighlighterHook();

        } catch (err) {
            console.error('[Probe] 初始化探針發生致命異常:', err);
            const envData = {
                url: window.location.href,
                hasCC: typeof cc !== 'undefined',
                error: err.message || err.toString(),
                stack: err.stack
            };
            if (window.__mcpInspector && window.__mcpInspector.sendLog) {
                window.__mcpInspector.sendLog('[Probe Crash] ' + JSON.stringify(envData));
            }
        }
    }

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        initProbe();
    } else {
        window.addEventListener('DOMContentLoaded', initProbe);
    }
})();
