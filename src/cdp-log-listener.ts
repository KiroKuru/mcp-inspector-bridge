/**
 * 執行時日誌監聽器 (Runtime Log Listener)
 *
 * 採用 Hybrid 三層策略：
 *   1. 主行程嘗試註冊 console-message 事件（對 BrowserView 類型有效）
 *   2. 對 <webview> 類型：優先 CDP debugger 附加監聽 Runtime.consoleAPICalled
 *      （零注入，完美保留 DevTools 來源歸屬）
 *   3. CDP 不可用時降級：透過 executeJavaScript 注入 Proxy 包裝腳本
 *
 * 為什麼需要 CDP 優先？
 *   Electron <webview> 的 console 輸出不觸發主行程 console-message 事件。
 *   之前唯一的方案是注入 Proxy 包裝腳本，但這會導致 DevTools 中所有日誌
 *   的來源歸屬顯示為注入腳本（mcp-log-capture.js），無法定位真實呼叫位置。
 *   CDP Runtime.consoleAPICalled 事件自帶正確的 stackTrace，無需任何注入。
 */
declare const Editor: any;

/** 單條日誌條目 */
export interface CdpLogEntry {
    type: string;          // "log" | "warn" | "error"
    timestamp: number;
    message: string;
    args: any[];
    url?: string;
    line?: number;
    column?: number;
}

const MAX_BUFFER = 500;
const MAX_MSG_LEN = 300;

let buffer: CdpLogEntry[] = [];
let targetWC: any = null;
let listening = false;
let _useInjection = false; // ★ 是否使用了注入模式（webview 場景）
let _useCdp = false;      // ★ 是否使用 CDP debugger 模式（webview 場景優先）
let _eventCount = 0;
const CDP_PROTOCOL_VERSION = '1.3';

/** 將日誌條目推入 RingBuffer（自動截斷到 MAX_BUFFER 上限） */
function push(e: CdpLogEntry): void {
    _eventCount++;
    buffer.push(e);
    if (buffer.length > MAX_BUFFER) buffer.shift();
}

/** 將 CDP Runtime.consoleAPICalled 事件的 args (RemoteObject[]) 解析為可讀字串 */
function parseCdpArgs(args: any[]): string {
    return args.map((a: any) => {
        if (a.type === 'string' && a.value !== undefined) return a.value;
        if (a.type === 'undefined') return 'undefined';
        if (a.type === 'null' || a.value === null) return 'null';
        if (a.type === 'number' || a.type === 'boolean') return String(a.value);
        if (a.type === 'object' && a.description) return a.description;
        if (a.type === 'function' && a.description) return a.description;
        if (a.value !== undefined) return String(a.value);
        return a.description || `[${a.type}]`;
    }).join(' ');
}

/** 處理 CDP Runtime.consoleAPICalled 事件，轉為 CdpLogEntry 並推入 buffer */
function handleCdpConsoleEvent(params: any): void {
    const rawType = params.type || 'log';
    const type = rawType === 'warning' ? 'warn' : rawType;
    const message = parseCdpArgs(params.args || []).slice(0, MAX_MSG_LEN);
    const firstFrame = params.stackTrace?.callFrames?.[0];

    push({
        type,
        timestamp: params.timestamp || Date.now(),
        message,
        args: [],
        url: firstFrame?.url,
        line: firstFrame?.lineNumber,
        column: firstFrame?.columnNumber,
    });
}

/**
 * 要注入到 webview 頁面內的 JS 程式碼（IIFE）
 *
 * 原理：包裝 console.log/warn/error，每次呼叫時將副本寫入 window.__mcpLogBuffer。
 * 原始行為完全不變（originalFn.apply(console, args)），零視覺影響。
 * 來源追蹤透過 Error.stack 解析取得（僅用於內部儲存，不注入輸出文字）。
 */
const INJECTION_SCRIPT = `
//# sourceURL=mcp-log-capture.js
(function(){
    if (window.__mcpLogInjected) return;
    window.__mcpLogInjected = true;
    window.__mcpLogBuffer = [];
    var MAX = 1000;
    
    function parseCaller() {
        try { throw new Error('_'); } catch(e) {
            var lines = e.stack.split('\\n');
            // 呼叫堆疊: [0]=Error, [1]=parseCaller, [2]=capture, [3~N]=console包裝層/真實呼叫者
            for (var i = 3; i < Math.min(lines.length, 16); i++) {
                var m = lines[i].match(/\\((.+?):(\\d+):(\\d+)\\)/);
                if (!m) m = lines[i].match(/at\\s+(.+?):(\\d+):(\\d+)/);
                if (m && !m[1].includes('mcp-log-capture')) return { url: m[1], line: parseInt(m[2]), col: parseInt(m[3]) };
            }
        }
        return null;
    }
    
    function capture(type, args) {
        try {
            var caller = parseCaller();
            var msg = Array.prototype.slice.call(args).map(function(a) {
                if (typeof a === 'object') try { return JSON.stringify(a); } catch(e) {}
                return String(a);
            }).join(' ');
            if (msg.length > 2000) msg = msg.slice(0, 2000) + '...(截斷長日誌)';
            var entry = {
                t: type === 'warning' ? 'warn' : type,
                ts: Date.now(),
                m: msg,
                u: caller ? caller.url : undefined,
                l: caller ? caller.line : undefined,
                c: caller ? caller.col : undefined
            };
            window.__mcpLogBuffer.push(entry);
            if (window.__mcpLogBuffer.length > MAX) window.__mcpLogBuffer.shift();
        } catch(_) {}
    }

    function createProxy(orig, k) {
        return new Proxy(orig, {
            apply: function(target, thisArg, argumentsList) {
                if (window.__mcpLogRecursionGuard) {
                    return Reflect.apply(target, thisArg, argumentsList);
                }
                window.__mcpLogRecursionGuard = true;
                capture(k, argumentsList);
                var ret = Reflect.apply(target, thisArg, argumentsList);
                window.__mcpLogRecursionGuard = false;
                return ret;
            }
        });
    }
    
    var methods = ['log', 'warn', 'error', 'info', 'debug'];
    methods.forEach(function(k) {
        if (console[k]) {
            console[k] = createProxy(console[k], k);
        }
    });

    // 侵入式劫持 cc API，支援稍後載入的 cc
    var hijackCc = function() {
        if (window.cc && !window.__mcpCcHijacked) {
            window.__mcpCcHijacked = true;
            ['log', 'warn', 'error'].forEach(function(k) {
                if (window.cc[k]) {
                    window.cc[k] = createProxy(window.cc[k], k);
                }
            });
            console.log('[MCP] cc 物件引擎日誌通道劫持已完成');
        }
    };
    
    // 立即嘗試，未就緒時輪詢
    hijackCc();
    if (!window.__mcpCcHijacked) {
        var timer = setInterval(function() {
            hijackCc();
            if (window.__mcpCcHijacked) clearInterval(timer);
        }, 500);
        // 10秒後停止輪詢，防止非 cocos 環境無窮迴圈
        setTimeout(function() { clearInterval(timer); }, 10000);
    }
    
    console.log('[MCP] 日誌擷取已啟用');
})();
`;

/**
 * 初始化日誌監聽器（冪等 — 重複呼叫安全）
 */
export async function initCdpLogListener(silent = false): Promise<boolean> {
    if (listening && targetWC && !targetWC.isDestroyed()) return true;
    if (listening && (!targetWC || targetWC.isDestroyed?.())) {
        listening = false;
        targetWC = null;
        _useInjection = false;
    }

    try {
        const { webContents } = require('electron');
        const all = webContents.getAllWebContents();

        const urls = all.map((w: any) => ({
            url: w.getURL(),
            id: w.id,
            type: w.getType?.(),
            destroyed: w.isDestroyed?.(),
        }));
        if (!silent) Editor.log(`[CDP Log] 掃描到 ${all.length} 個 WebContents: ${JSON.stringify(urls)}`);

        // 尋找預覽遊戲頁面
        const game = all.find((w: any) => {
            const u = w.getURL();
            if (!u || w.isDestroyed?.()) return false;
            if (u.includes('inspector') || u.startsWith('chrome-extension') || u === 'about:blank') return false;
            return /https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(u);
        });

        if (!game) {
            if (!silent) Editor.log('[CDP Log] 未找到符合的預覽頁面 WebContents');
            return false;
        }

        if (!silent) Editor.log(`[CDP Log] ✓ 找到目標: id=${game.id} type=${game.getType?.()} url=${game.getURL().slice(0, 120)}`);
        targetWC = game;

        const wcType = game.getType?.() || 'unknown';

        if (wcType === 'webview') {
            // ★ Webview 模式: CDP debugger 優先 + 注入降級
            try {
                // 嘗試透過 CDP debugger 附加（零侵入，無來源歸屬問題）
                if (!silent) Editor.log('[CDP Log] 嘗試 CDP debugger 附加到 webview...');

                (game as any).debugger.attach(CDP_PROTOCOL_VERSION);
                await (game as any).debugger.sendCommand('Runtime.enable');

                // 註冊 CDP 事件監聽
                (game as any).debugger.on('message', (_ev: any, method: string, params: any) => {
                    if (method === 'Runtime.consoleAPICalled') {
                        handleCdpConsoleEvent(params);
                    }
                });

                // 監聽 debugger 被外部 detach（如使用者開啟 DevTools）
                (game as any).debugger.on('detach', (_ev: any, reason: string) => {
                    if (!silent) Editor.log(`[CDP Log] Debugger 被外部 detach (${reason})，降級到注入方案`);
                    _useCdp = false;
                    _useInjection = true;
                    // 嘗試注入作為補救
                    game.executeJavaScript(INJECTION_SCRIPT).catch(() => {});
                });

                _useCdp = true;
                _useInjection = false;
                if (!silent) Editor.log('[CDP Log] ✓ CDP debugger 附加成功，使用 Runtime.consoleAPICalled 監聽日誌');
            } catch (e: any) {
                // CDP 附加失敗（如 DevTools 已佔用），降級到注入方案
                if (!silent) Editor.log(`[CDP Log] Debugger 附加失敗 (${e.message})，降級到注入方案`);

                try {
                    await game.executeJavaScript(INJECTION_SCRIPT);
                    _useCdp = false;
                    _useInjection = true;

                    // 驗證注入是否生效
                    await new Promise<void>((resolve) => setTimeout(resolve, 200));
                    const testResult: any = await game.executeJavaScript(`
                        JSON.stringify({
                            injected: !!window.__mcpLogInjected,
                            bufferSize: window.__mcpLogBuffer ? window.__mcpLogBuffer.length : -1
                        })
                    `);
                    if (!silent) Editor.log(`[CDP Log] 注入降級驗證結果: ${testResult}`);
                } catch (injErr: any) {
                    if (!silent) Editor.error('[CDP Log] 注入降級也失敗了:', injErr.message);
                }
            }
        } else {
            // ★ 非 Webview 模式：使用原生 console-message 事件
            _useInjection = false;
            game.on('console-message', (_ev: any, level: number, message: string, line: number, sourceId: string) => {
                push({
                    type: level === 1 ? 'warn' : (level >= 2 ? 'error' : 'log'),
                    timestamp: Date.now(),
                    message: message.slice(0, MAX_MSG_LEN),
                    args: [],
                    url: sourceId || undefined,
                    line: line || undefined,
                    column: undefined,
                });
            });
        }

        game.once('destroyed', () => {
            if (!silent) Editor.log('[CDP Log] 目標 WebContents 已銷毀');
            listening = false;
            targetWC = null;
            _useInjection = false;
            _useCdp = false;
        });

        listening = true;
        if (!silent) Editor.log(`[CDP Log] ✓ 初始化完成 (mode=${_useCdp ? 'cdp-debugger' : (_useInjection ? 'injection' : 'native-event')})`);
        return true;
    } catch (e: any) {
        listening = false;
        targetWC = null;
        _useInjection = false;
        _useCdp = false;
        if (!silent) Editor.error('[CDP Log] initCdpLogListener 失敗:', e.message || e);
        return false;
    }
}

/**
 * 取得快取日誌（支援 tail 截斷和 level 過濾）
 * 
 * @param tail - 最多回傳的條目數（預設 50，上限 100）
 * @param level - 過濾級別: "all" | "warn" | "error"
 */
export async function getCdpLogs(tail = 50, level = 'all'): Promise<CdpLogEntry[]> {
    // 如果是注入模式，先從 webview 輪詢最新資料
    if (_useInjection && !_useCdp && targetWC && !targetWC.isDestroyed?.()) {
        try {
            const raw: any = await targetWC.executeJavaScript(`
                (function() {
                    if (!window.__mcpLogBuffer) return [];
                    var data = window.__mcpLogBuffer.slice();
                    window.__mcpLogBuffer = [];
                    return data;
                })()
            `);
            if (Array.isArray(raw)) {
                for (const entry of raw) {
                    push({
                        type: entry.t || 'log',
                        timestamp: entry.ts || Date.now(),
                        message: entry.m || '',
                        args: [],
                        url: entry.u,
                        line: entry.l,
                        column: entry.c,
                    });
                }
            }
        } catch (_) {
            // 輪詢失敗時回傳已有快取
        }
    }

    let r = buffer;

    if (level === 'error') {
        r = r.filter(e => e.type === 'error');
    } else if (level === 'warn') {
        r = r.filter(e => e.type === 'warn' || e.type === 'error');
    }

    return r.slice(-Math.min(tail, 100));
}

/** 取得目前連線狀態和緩衝區大小 */
export function getCdpStatus(): { attached: boolean; size: number; method: string; eventCount: number; injection: boolean; cdp: boolean } {
    let method = 'native-event';
    if (_useCdp) method = 'cdp-debugger';
    else if (_useInjection) method = 'webview-injection';

    return {
        attached: listening,
        size: buffer.length,
        method,
        eventCount: _eventCount,
        injection: _useInjection,
        cdp: _useCdp,
    };
}

/** 中斷連線並清空 */
export function detachCdpListener(): void {
    if (_useCdp && targetWC && !targetWC.isDestroyed?.()) {
        try {
            (targetWC as any).debugger.detach();
        } catch (_) {
            // debugger 可能已被外部 detach，忽略錯誤
        }
    }
    targetWC = null;
    listening = false;
    _useInjection = false;
    _useCdp = false;
    buffer = [];
}
