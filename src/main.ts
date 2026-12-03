'use strict';
import * as WebSocket from 'ws';
// Removed Node path import; using custom getBaseName function
import { startMcpRouter } from './ipc-router';
import { applyWebviewProxy, getWebviewProxyConfig, WebviewProxyConfig } from './proxy-manager';
declare const Editor: any;

let _isSceneActive = false;

/**
 * 跨平台路徑 Basename 提取工具（不依賴 Node.js path 模組）
 * 用於在編輯器不同環境（Main/Render）下安全取得專案目錄名稱
 * @param p 待處理的完整路徑字串
 * @returns 路徑的最後一個片段（專案資料夾名稱）
 */
function getBaseName(p: string): string {
  if (!p) return '';
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

let _wss: WebSocket.Server | null = null;
let _mcpStatus = { active: false, port: 4456, error: 'Initializing...' };
let _logHeartbeatTimer: any = null;

/**
 * 驗證並解析腳本檔名，防止路徑遍歷攻擊（禁止逃離 extensions 目錄）
 */
function resolveSafeScriptPath(extDir: string, fileName: string): string | null {
    if (typeof fileName !== 'string' || !fileName.trim()) return null;
    const path = require('path');
    if (fileName !== path.basename(fileName) || fileName.includes('..') || /[\\/]/.test(fileName)) {
        return null;
    }
    const baseDir = path.resolve(extDir);
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    return resolved;
}

/**
 * 相容 Electron 5（同步回傳 string | undefined）與 Electron 6+（回傳 Promise<{ canceled, filePath }>）
 */
function showSaveDialogCompat(dialog: any, options: any): Promise<{ canceled: boolean; filePath?: string }> {
    const res = dialog.showSaveDialog(options);
    if (res && typeof res.then === 'function') return res;
    return Promise.resolve({ canceled: !res, filePath: res || undefined });
}

/**
 * 相容 Electron 5（同步回傳 string[] | undefined）與 Electron 6+（回傳 Promise<{ canceled, filePaths }>）
 */
function showOpenDialogCompat(dialog: any, options: any): Promise<{ canceled: boolean; filePaths: string[] }> {
    const res = dialog.showOpenDialog(options);
    if (res && typeof res.then === 'function') return res;
    const filePaths = Array.isArray(res) ? res : [];
    return Promise.resolve({ canceled: filePaths.length === 0, filePaths });
}

/**
 * mcp-inspector-bridge: 主行程入口
 */
module.exports = {
    load() {
        // [Backend] 啟動時假定場景還未完全就緒，等待 scene:ready
        _isSceneActive = false;
        try {
            const router = startMcpRouter((status: any) => {
                _mcpStatus = { ...status, projectName: getBaseName(Editor.Project.path || ''), projectPath: Editor.Project.path || '' };
                Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-status-changed', _mcpStatus);
                if (status.active) {
                    Editor.log(`[MCP] Bridge started on ws://localhost:${status.port}`);
                } else if (status.error) {
                    Editor.error(`[MCP] WebSocket server error on port ${status.port}:`, status.error);
                }
            });
            (_wss as any) = router;
        } catch(err: any) {
            _mcpStatus = { active: false, port: 4456, error: err.message || 'Unknown error' };
            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-status-changed', _mcpStatus);
            Editor.error('[MCP] Failed to start WebSocket server:', err);
        }


        // 立即進入積極的全天候日誌監聽器自動注入探測（用於徹底擷取極早期的報錯）
        _logHeartbeatTimer = setInterval(async () => {
            try {
                const { initCdpLogListener, getCdpStatus } = require('./cdp-log-listener');
                const status = getCdpStatus();
                if (!status.attached) {
                    await initCdpLogListener(true);
                }
            } catch (e) {}
        }, 1000);
    },

    unload() {
        if (_wss) {
            _wss.close();
            _wss = null;
        }
        if (_logHeartbeatTimer) {
            clearInterval(_logHeartbeatTimer);
            _logHeartbeatTimer = null;
        }
    },

    // 註冊跨行程 IPC 訊息偵聽器
    messages: {
        'scene:ready'() {
            _isSceneActive = true;
            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'scene-status-changed', { active: true });
        },
        'scene:reloading'() {
            _isSceneActive = false;
            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'scene-status-changed', { active: false });
        },
        'scene:closed'() {
            _isSceneActive = false;
            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'scene-status-changed', { active: false });
        },
        'open'() {
            // 收到選單指令，開啟主面板
            Editor.Panel.open('mcp-inspector-bridge');
        },
        'query-scene-active'(event: any) {
            if (event.reply) {
                // 也可透過向 scene 面板發信檢查雙保險
                const active = _isSceneActive !== false;
                event.reply(null, active);
            }
        },
        'query-mcp-status'(event: any) {
            if (event.reply) {
                event.reply(null, _mcpStatus);
            }
        },
        'query-node-tree'(event: any) {
            // 目前已經透過 probe/crawler 腳本使用了 setInterval 自動輪詢並透過
            // __mcpInspector.updateTree 自動推送。
            // 這裡保留該介面為下階段「按需主動拉取」做能力支援，當面板明確通知主行程強制重新整理時，從此處處理。
            // 由於目前插件直接使用 <webview> 或前端控制的 BrowserView，主行程暫只作轉發標記即可。
            // 後續如有明確需求，此處可直接取得對應 webContents ID 執行 JS.
            if (event.reply) {
                event.reply(null, { status: "polling_active", msg: "已經由注入的爬蟲自動同步資料" });
            }
        },
        'query-resolution'(event: any) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            const res = profile.get('last-resolution') || 'FIT';
            if (event.reply) {
                event.reply(null, res);
            }
        },
        'save-resolution'(event: any, value: string) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            profile.set('last-resolution', value);
            profile.save();
        },
        'query-fps'(event: any) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            const res = profile.get('show-fps');
            if (event.reply) {
                event.reply(null, res === undefined ? false : res);
            }
        },
        'save-fps'(event: any, value: boolean) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            profile.set('show-fps', value);
            profile.save();
        },
        'query-audio-mute'(event: any) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            const res = profile.get('audio-mute');
            if (event.reply) {
                event.reply(null, res === undefined ? false : res);
            }
        },
        'save-audio-mute'(event: any, value: boolean) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            profile.set('audio-mute', value);
            profile.save();
        },
        'query-panel-width'(event: any) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            const res = profile.get('panel-width');
            if (event.reply) {
                event.reply(null, res === undefined ? 400 : res);
            }
        },
        'save-panel-width'(event: any, value: number) {
            const profile = Editor.Profile.load('profile://project/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            profile.set('panel-width', value);
            profile.save();
        },
        'query-custom-resolutions'(event: any) {
            const profile = Editor.Profile.load('profile://global/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            const res = profile.get('custom-resolutions') || [];
            if (event.reply) {
                event.reply(null, res);
            }
        },
        'save-custom-resolutions'(event: any, value: any[]) {
            const profile = Editor.Profile.load('profile://global/mcp-inspector-bridge.json', 'mcp-inspector-bridge');
            profile.set('custom-resolutions', value);
            profile.save();
        },
        'query-preview-port'(event: any) {
            let port = 7456;

            try {
                if (typeof Editor !== 'undefined' && Editor.PreviewServer) {
                    if ((Editor.PreviewServer as any)._previewPort) {
                        port = (Editor.PreviewServer as any)._previewPort;
                    }
                }
            } catch(e) {}
            
            // 策略 2: profile 取值備用
            if (port === 7456) {
                try {
                    const profile = Editor.Profile.load('profile://global/settings.json');
                    if (profile && profile.data && profile.data['preview-port']) {
                        port = profile.data['preview-port'];
                    }
                } catch (e) {}
            }

            if (event.reply) {
                event.reply(null, port);
            }
        },
        'mcp-scan-clients'(event: any) {
            try {
                const { scanMcpClients } = require('./mcp-client/configurator');
                const list = scanMcpClients();
                if (event.reply) event.reply(null, list);
            } catch(e: any) {
                if (event.reply) event.reply(new Error("scan 出錯: " + e.message));
            }
        },
        'mcp-get-payload'(event: any) {
            try {
                const { getPayload } = require('./mcp-client/configurator');
                const pl = getPayload();
                if (event.reply) event.reply(null, pl);
            } catch(e: any) {
                if (event.reply) event.reply(new Error("payload 出錯: " + e.message));
            }
        },
        'mcp-inject-client'(event: any, clientId: number) {
            try {
                const { injectMcpConfig } = require('./mcp-client/configurator');
                const log = injectMcpConfig(clientId === -1 ? undefined : clientId);
                if (event.reply) event.reply(null, log);
            } catch (e: any) {
                if (event.reply) event.reply(null, "設定寫入報錯: " + e.message);
            }
        },
        // --- 使用者腳本系統: 檔案 I/O handlers ---
        'script-save-file'(event: any, args: { fileName: string; content: string }) {
            const fs = require('fs');
            const path = require('path');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            const filePath = resolveSafeScriptPath(extDir, args?.fileName);
            if (!filePath) {
                if (event.reply) event.reply(null, { success: false, error: '非法的腳本檔名' });
                return;
            }
            if (!fs.existsSync(extDir)) fs.mkdirSync(extDir, { recursive: true });
            fs.writeFileSync(filePath, args.content, 'utf-8');

            const profile = Editor.Profile.load('profile://project/mcp-scripts.json', 'mcp-inspector-bridge');
            const scripts = profile.get('scripts') || {};
            const key = args.fileName.replace(/\.user\.js$/i, '');
            scripts[key] = { enabled: true, installedAt: Date.now() };
            profile.set('scripts', scripts);
            profile.save();

            if (event.reply) event.reply(null, { success: true });
        },
        'script-set-enabled'(event: any, args: { fileName: string; enabled: boolean }) {
            const profile = Editor.Profile.load('profile://project/mcp-scripts.json', 'mcp-inspector-bridge');
            const scripts = profile.get('scripts') || {};
            const key = args.fileName.replace(/\.user\.js$/i, '');
            if (scripts[key]) {
                scripts[key].enabled = args.enabled;
            } else {
                scripts[key] = { enabled: args.enabled, installedAt: Date.now() };
            }
            try {
                profile.set('scripts', scripts);
                profile.save();
            } catch (e: any) {
                Editor.warn(`[Script] profile 寫入失敗: ${e.message}`);
            }
            if (event.reply) event.reply(null, { success: true });
        },
        'script-delete-file'(event: any, args: { fileName: string }) {
            const fs = require('fs');
            const path = require('path');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            const filePath = resolveSafeScriptPath(extDir, args?.fileName);
            if (!filePath) {
                if (event.reply) event.reply(null, { success: false, error: '非法的腳本檔名' });
                return;
            }
            try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (e) {}

            const profile = Editor.Profile.load('profile://project/mcp-scripts.json', 'mcp-inspector-bridge');
            const scripts = profile.get('scripts') || {};
            const key = args.fileName.replace(/\.user\.js$/i, '');
            delete scripts[key];
            profile.set('scripts', scripts);
            profile.save();

            if (event.reply) event.reply(null, { success: true });
        },
        'script-list-files'(event: any) {
            const fs = require('fs');
            const path = require('path');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            if (!fs.existsSync(extDir)) { if (event.reply) event.reply(null, []); return; }
            const profile = Editor.Profile.load('profile://project/mcp-scripts.json', 'mcp-inspector-bridge');
            const scripts = profile.get('scripts') || {};
            const files = fs.readdirSync(extDir).filter((f: string) => f.endsWith('.user.js'));
            const result = files.map((f: string) => {
                const key = f.replace(/\.user\.js$/i, '');
                return { name: f, enabled: scripts[key]?.enabled !== false };
            });
            if (event.reply) event.reply(null, result);
        },
        'script-read-file'(event: any, args: { fileName: string }) {
            const fs = require('fs');
            const path = require('path');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            const filePath = resolveSafeScriptPath(extDir, args?.fileName);
            if (!filePath) {
                if (event.reply) event.reply(null, { error: '非法的腳本檔名' });
                return;
            }
            try {
                const content = fs.readFileSync(filePath, 'utf-8');
                if (event.reply) event.reply(null, { content });
            } catch (e: any) {
                if (event.reply) event.reply(null, { error: e.message });
            }
        },
        'script-import-dialog'(event: any) {
            const { dialog } = require('electron');
            const path = require('path');
            const fs = require('fs');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            if (!fs.existsSync(extDir)) fs.mkdirSync(extDir, { recursive: true });

            showOpenDialogCompat(dialog, {
                title: '匯入使用者腳本',
                filters: [{ name: 'UserScript', extensions: ['js'] }],
                properties: ['openFile'],
            }).then((result: any) => {
                if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
                    if (event.reply) event.reply(null, { canceled: true });
                    return;
                }
                const srcPath = result.filePaths[0];
                const fileName = path.basename(srcPath).replace(/\.js$/i, '.user.js');
                const destPath = path.join(extDir, fileName);
                fs.copyFileSync(srcPath, destPath);
                const content = fs.readFileSync(destPath, 'utf-8');
                if (event.reply) event.reply(null, { fileName, content });
            }).catch((e: any) => {
                if (event.reply) event.reply(null, { error: e.message });
            });
        },
        'script-export-file'(event: any, args: { fileName: string }) {
            const { dialog } = require('electron');
            const path = require('path');
            const fs = require('fs');
            const extDir = path.join(Editor.Project.path || __dirname, 'extensions');
            const srcPath = resolveSafeScriptPath(extDir, args?.fileName);
            if (!srcPath) return;

            showSaveDialogCompat(dialog, {
                title: '匯出使用者腳本',
                defaultPath: args.fileName,
                filters: [{ name: 'UserScript', extensions: ['js'] }],
            }).then((result: any) => {
                if (result.canceled || !result.filePath) return;
                try { fs.copyFileSync(srcPath, result.filePath); } catch (_) {}
            }).catch(() => {});
        },
        'script-register-tool'(event: any, toolDef: any) {
            // 動態 MCP 工具註冊預留（面板→主行程）
            if (event.reply) event.reply(null, { success: true });
        },
        'script-unregister-tool'(event: any, name: string) {
            if (event.reply) event.reply(null, { success: true });
        },

        'query-cdp-logs'(event: any, args: any) {
            // 懶啟動 CDP 監聽器（首次查詢時自動 attach）
            async function handle() {
                try {
                    const { initCdpLogListener, getCdpLogs, getCdpStatus } = require('./cdp-log-listener');

                    const status = getCdpStatus();
                    if (!status.attached) {
                        const ok = await initCdpLogListener();
                        if (!ok) {
                            Editor.log('[CDP Log] 懶啟動未找到預覽頁面 WebContents');
                        }
                    }

                    if (event.reply) {
                        const logs = await getCdpLogs(args?.tail || 50, args?.level || 'all');
                        // ★ 回傳診斷資訊：CDP 連線狀態 + 日誌資料
                        event.reply(null, {
                            _debug: { ...getCdpStatus(), ts: Date.now() },
                            result: logs,
                        });
                    }
                } catch (e: any) {
                    if (event.reply) {
                        event.reply(null, { error: e.message, _debug: { attached: false, size: 0 } });
                    }
                }
            }
            handle();
        },

        // --- 截圖功能 handlers ---
        'screenshot-capture'(event: any, args: { designResolution: { width: number, height: number } }) {
            try {
                const { webContents, clipboard, nativeImage } = require('electron');
                const { dialog } = require('electron');
                const fs = require('fs');
                const path = require('path');

                const allWc = webContents.getAllWebContents();
                const targetWc = allWc.find((wc: any) => {
                    const url = wc.getURL();
                    return url && url.includes('localhost:') && !url.includes('inspector');
                });

                if (!targetWc) {
                    Editor.warn('[Screenshot] 未找到活躍的遊戲預覽 WebContents');
                    if (event.reply) event.reply(null, { success: false, error: '未找到遊戲預覽畫面' });
                    return;
                }

                const handleImage = (img: any) => {
                    if (!img || img.isEmpty()) {
                        Editor.warn('[Screenshot] capturePage 回傳空影像');
                        return;
                    }

                    // 1. 寫入剪貼簿
                    clipboard.writeImage(img);
                    Editor.log('[Screenshot] 已複製到剪貼簿');

                    // 2. 彈出儲存對話框
                    const now = new Date();
                    const pad = (n: number) => n.toString().padStart(2, '0');
                    const ts = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
                    const defaultName = `screenshot-${ts}.png`;

                    showSaveDialogCompat(dialog, {
                        title: '儲存遊戲截圖',
                        defaultPath: defaultName,
                        filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
                    }).then((result: any) => {
                        if (result.canceled || !result.filePath) return;
                        const pngBuffer = img.toPNG();
                        fs.writeFileSync(result.filePath, pngBuffer);
                        Editor.log('[Screenshot] 已儲存到:', result.filePath);
                    }).catch((e: any) => {
                        Editor.warn('[Screenshot] 儲存對話框失敗:', e.message);
                    });
                };

                const result = targetWc.capturePage();
                if (result && typeof result.then === 'function') {
                    result.then(handleImage).catch((e: any) => {
                        Editor.warn('[Screenshot] capturePage 失敗:', e.message);
                    });
                } else if (result) {
                    handleImage(result);
                }
            } catch (e: any) {
                Editor.warn('[Screenshot] handler 異常:', e.message);
                if (event.reply) event.reply(null, { success: false, error: e.message });
            }
        },
        'show-save-video-dialog'(event: any, args: any) {
            try {
                const { dialog } = require('electron');
                const now = new Date();
                const pad = (n: number) => n.toString().padStart(2, '0');
                const ts = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
                
                const ext = (args && typeof args.ext === 'string') ? args.ext : 'webm';
                const defaultName = `video-${ts}.${ext}`;
                const filterName = ext === 'mp4' ? 'MP4 影片' : 'WebM 影片';

                showSaveDialogCompat(dialog, {
                    title: '儲存遊戲錄影',
                    defaultPath: defaultName,
                    filters: [{ name: filterName, extensions: [ext] }],
                }).then((result: any) => {
                    if (event.reply) event.reply(null, result);
                }).catch((e: any) => {
                    if (event.reply) event.reply(e);
                });
            } catch (e: any) {
                if (event.reply) event.reply(e);
            }
        },
        'psd-save-file'(event: any, args: { defaultName: string; bufferArray: number[] }) {
            const { dialog } = require('electron');
            const fs = require('fs');
            showSaveDialogCompat(dialog, {
                title: '匯出 PSD 版面檔案',
                defaultPath: args.defaultName,
                filters: [{ name: 'Photoshop PSD', extensions: ['psd'] }],
            }).then((result: any) => {
                if (result.canceled || !result.filePath) {
                    if (event.reply) event.reply(null, { canceled: true });
                    return;
                }
                const buf = Buffer.from(args.bufferArray);
                fs.writeFileSync(result.filePath, buf);
                if (event.reply) event.reply(null, { success: true, filePath: result.filePath });
            }).catch((e: any) => {
                if (event.reply) event.reply(e);
            });
        },
        /**
         * 設定 Webview 代理設定
         * @param event IPC 事件物件
         * @param config 代理設定資料
         */
        'set-webview-proxy'(event: any, config: WebviewProxyConfig) {
            applyWebviewProxy(config).then(() => {
                if (event.reply) event.reply(null, { success: true });
            }).catch((e: any) => {
                if (event.reply) event.reply(e);
            });
        },
        /**
         * 取得 Webview 代理設定
         * @param event IPC 事件物件
         */
        'get-webview-proxy'(event: any) {
            const config = getWebviewProxyConfig();
            if (event.reply) event.reply(null, config);
        }
    },
};
