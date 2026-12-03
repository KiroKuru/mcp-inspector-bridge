declare const Editor: any;

const ALLOWED_GRANTS = ['input_simulation', 'cc_api', 'game_state', 'mcp_tool', 'persistent'];

interface ScriptMeta {
    name: string;
    version: string;
    description: string;
    author: string;
    grants: string[];
}

interface ScriptEntry {
    meta: ScriptMeta;
    status: 'running' | 'stopped' | 'error';
    errorMsg: string;
    installedAt: number;
    filePath: string;
    tools: string[];
    timers: number[];
}

function parseMeta(code: string): { meta: ScriptMeta | null; error?: string; bodyStart: number } {
    const headerMatch = code.match(/^\/\/\s*==McpScript==\s*\n([\s\S]*?)\/\/\s*==\/McpScript==\s*\n/);
    if (!headerMatch) {
        return { meta: null, error: '缺少 // ==McpScript== 中繼資料區塊', bodyStart: 0 };
    }

    const header = headerMatch[1];
    const meta: ScriptMeta = { name: '', version: '0.0.0', description: '', author: '', grants: [] };

    const lines = header.split('\n');
    for (const line of lines) {
        const m = line.match(/^\/\/\s*@(\w+)\s+(.+)/);
        if (!m) continue;
        const key = m[1];
        const value = m[2].trim();

        switch (key) {
            case 'name': meta.name = value; break;
            case 'version': meta.version = value; break;
            case 'description': meta.description = value; break;
            case 'author': meta.author = value; break;
            case 'grant':
                if (ALLOWED_GRANTS.includes(value)) {
                    meta.grants.push(value);
                }
                break;
        }
    }

    if (!meta.name) {
        return { meta: null, error: '@name 為必填欄位', bodyStart: 0 };
    }

    const bodyStart = (headerMatch.index || 0) + headerMatch[0].length;
    return { meta, bodyStart };
}

function hasGrant(entry: ScriptEntry, grant: string): boolean {
    return entry.meta.grants.includes(grant);
}

export function useScriptSystem(
    globalState: any,
    gameView: any,
    registerMcpTool: (tool: any) => void,
    unregisterMcpTool: (name: string) => void
) {
    // 全域注入攔截 window.cc 屬性存取，防禦外層透過 window.cc 誤用引擎 API
    if (typeof window !== 'undefined' && !('cc' in window)) {
        try {
            Object.defineProperty(window, 'cc', {
                get() {
                    throw new Error(`[McpScript] 無法在面板側（腳本外層作用域）直接使用 window.cc。如需呼叫 Cocos Creator 引擎 API，請在 mcp.runInGame(...) 閉包中呼叫。`);
                },
                configurable: true
            });
        } catch (e) {
            // 忽略由於環境限制可能產生的報錯
        }
    }

    const _scripts: Map<string, ScriptEntry> = new Map();

    function buildMcpApi(entry: ScriptEntry): any {
        const api: any = {
            log(...args: any[]) {
                if (typeof Editor !== 'undefined') Editor.log(`[Script:${entry.meta.name}]`, ...args);
                else console.log(`[Script:${entry.meta.name}]`, ...args);
            },
            warn(...args: any[]) {
                if (typeof Editor !== 'undefined') Editor.warn(`[Script:${entry.meta.name}]`, ...args);
                else console.warn(`[Script:${entry.meta.name}]`, ...args);
            },
            error(...args: any[]) {
                if (typeof Editor !== 'undefined') Editor.error(`[Script:${entry.meta.name}]`, ...args);
                else console.error(`[Script:${entry.meta.name}]`, ...args);
            },
        };

        if (hasGrant(entry, 'input_simulation')) {
            const wv = gameView?.value;
            api.input = {
                click(x: number, y: number) {
                    if (!wv) return;
                    const payload = JSON.stringify({ inputType: 'click', x: Number(x), y: Number(y) });
                    const code = `(function(){if(window.__mcpCrawler)window.__mcpCrawler.simulateInput(${payload});})();`;
                    wv.executeJavaScript(code).catch(() => {});
                },
                doubleClick(x: number, y: number) {
                    if (!wv) return;
                    const payload = JSON.stringify({ inputType: 'click', x: Number(x), y: Number(y) });
                    const code = `(function(){if(window.__mcpCrawler){window.__mcpCrawler.simulateInput(${payload});setTimeout(function(){window.__mcpCrawler.simulateInput(${payload});},100);}})();`;
                    wv.executeJavaScript(code).catch(() => {});
                },
                longPress(x: number, y: number, duration: number = 500) {
                    if (!wv) return;
                    const payload = JSON.stringify({ inputType: 'long_press', x: Number(x), y: Number(y), duration: Number(duration) });
                    const code = `(function(){if(window.__mcpCrawler)window.__mcpCrawler.simulateInput(${payload});})();`;
                    wv.executeJavaScript(code).catch(() => {});
                },
                swipe(x1: number, y1: number, x2: number, y2: number) {
                    if (!wv) return;
                    const dx = Number(x2) - Number(x1);
                    const dy = Number(y2) - Number(y1);
                    const payload = JSON.stringify({ inputType: 'swipe', x: Number(x1), y: Number(y1), swipeDeltaX: dx, swipeDeltaY: dy });
                    const code = `(function(){if(window.__mcpCrawler)window.__mcpCrawler.simulateInput(${payload});})();`;
                    wv.executeJavaScript(code).catch(() => {});
                },
                clickNode(uuid: string) {
                    if (!wv) return;
                    const payload = JSON.stringify({ inputType: 'click', uuid: String(uuid) });
                    const code = `(function(){if(window.__mcpCrawler)window.__mcpCrawler.simulateInput(${payload});})();`;
                    wv.executeJavaScript(code).catch(() => {});
                },
            };
        }

        if (hasGrant(entry, 'cc_api')) {
            api.runInGame = function(fn: Function): Promise<any> {
                return new Promise((resolve) => {
                    const wv = gameView?.value;
                    if (!wv) { resolve({ error: 'Game view not available' }); return; }
                    const fnStr = fn.toString();
                    const code = `(function(){try{var __r=(${fnStr})();return JSON.stringify({ok:true,val:__r});}catch(e){return JSON.stringify({ok:false,error:e.message});}})();`;
                    const timer = setTimeout(() => resolve({ error: 'runInGame timeout (5s)' }), 5000);
                    wv.executeJavaScript(code).then((raw: string) => {
                        clearTimeout(timer);
                        try { const parsed = JSON.parse(raw); resolve(parsed.ok ? parsed.val : { error: parsed.error }); }
                        catch (_) { resolve(raw); }
                    }).catch((e: any) => {
                        clearTimeout(timer);
                        resolve({ error: e.message });
                    });
                });
            };
        }

        if (hasGrant(entry, 'persistent')) {
            api.setInterval = function(fn: Function, ms: number): number {
                const clamped = Math.max(100, ms);
                const id = window.setInterval(() => {
                    try { fn(); } catch (e) { api.error('Interval error:', (e as any).message); }
                }, clamped);
                entry.timers.push(id);
                return id;
            };
            api.clearInterval = function(id: number) {
                window.clearInterval(id);
                entry.timers = entry.timers.filter(t => t !== id);
            };
            api.setTimeout = function(fn: Function, ms: number): number {
                const id = window.setTimeout(() => {
                    entry.timers = entry.timers.filter(t => t !== id);
                    try { fn(); } catch (e) { api.error('Timeout error:', (e as any).message); }
                }, ms);
                entry.timers.push(id);
                return id;
            };
        }

        if (hasGrant(entry, 'mcp_tool')) {
            api.registerTool = function(toolDef: any) {
                if (entry.tools.includes(toolDef.name)) {
                    api.warn(`MCP 工具 "${toolDef.name}" 已註冊，將覆蓋`);
                    unregisterMcpTool(toolDef.name);
                }
                entry.tools.push(toolDef.name);
                registerMcpTool(toolDef);
            };
        }

        return api;
    }

    function loadScript(fileName: string, code: string): { success: boolean; error?: string } {
        if (_scripts.has(fileName)) {
            stopScript(fileName);
        }

        const { meta, error, bodyStart } = parseMeta(code);
        if (!meta) {
            return { success: false, error: `中繼資料解析失敗: ${error}` };
        }

        const entry: ScriptEntry = {
            meta,
            status: 'running',
            errorMsg: '',
            installedAt: Date.now(),
            filePath: fileName,
            tools: [],
            timers: [],
        };

        _scripts.set(fileName, entry);

        const mcp = buildMcpApi(entry);

        // 區域變數 cc 攔截代理
        const ccProxy = new Proxy({}, {
            get(target, prop) {
                throw new Error(`[McpScript] 無法在面板側（腳本外層作用域）直接使用 cc。如需呼叫 Cocos Creator 引擎 API，請在 mcp.runInGame(...) 閉包中呼叫。`);
            },
            set(target, prop, value) {
                throw new Error(`[McpScript] 無法在面板側（腳本外層作用域）直接使用 cc。如需呼叫 Cocos Creator 引擎 API，請在 mcp.runInGame(...) 閉包中呼叫。`);
            }
        });

        // 拼接虛擬源映射檔名，方便主控台報錯時精確定位錯誤位置
        const bodyCode = code.slice(bodyStart) + `\n//# sourceURL=mcp-script:///${fileName}`;
        try {
            // 透過 'cc' 形參遮蔽了全域的 cc，傳入 ccProxy 進行攔截
            const fn = new Function('mcp', 'cc', bodyCode);
            fn(mcp, ccProxy);
        } catch (e: any) {
            entry.status = 'error';
            // 保留完整的堆疊呼叫資訊，利於使用者除錯
            entry.errorMsg = e.stack || e.message;
            syncToState();
            return { success: false, error: entry.errorMsg };
        }

        syncToState();
        return { success: true };
    }

    function stopScript(fileName: string) {
        const entry = _scripts.get(fileName);
        if (!entry) return;

        for (const timerId of entry.timers) {
            window.clearInterval(timerId);
            window.clearTimeout(timerId);
        }
        entry.timers = [];

        for (const toolName of entry.tools) {
            unregisterMcpTool(toolName);
        }
        entry.tools = [];

        entry.status = 'stopped';
        syncToState();
    }

    function enableScript(fileName: string, code: string) {
        return loadScript(fileName, code);
    }

    function disableScript(fileName: string) {
        stopScript(fileName);
    }

    function removeScript(fileName: string) {
        stopScript(fileName);
        _scripts.delete(fileName);
        syncToState();
    }

    function syncToState() {
        globalState.scriptList = Array.from(_scripts.entries()).map(([name, entry]) => ({
            name: entry.meta.name,
            version: entry.meta.version,
            description: entry.meta.description,
            author: entry.meta.author,
            grants: entry.meta.grants,
            status: entry.status,
            errorMsg: entry.errorMsg,
            toolCount: entry.tools.length,
            installedAt: entry.installedAt,
            fileName: name,
        }));
    }

    return {
        loadScript,
        stopScript,
        enableScript,
        disableScript,
        removeScript,
        syncToState,
        _scripts,
    };
}
