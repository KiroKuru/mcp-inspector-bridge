// Mock 全域 window 物件，以防止 useScriptSystem 載入時報錯
const mockWindow: any = {
    setInterval: global.setInterval,
    clearInterval: global.clearInterval,
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
};
(global as any).window = mockWindow;

import { useScriptSystem } from '../src/panel/composables/useScriptSystem';

// 模擬面板所需的 globalState 與 gameView 實例
const globalState = { scriptList: [] as any[] };
const gameView = {
    value: {
        executeJavaScript(code: string) {
            console.log(`\x1b[36m[WebView Mock] 執行程式碼 (runInGame 投遞):\x1b[0m\n${code}\n`);
            return Promise.resolve(JSON.stringify({ ok: true, val: "WebView 執行成功" }));
        }
    }
};

const registerMcpTool = (tool: any) => {
    console.log(`[MCP Tool Mock] 註冊工具: ${tool.name}`);
};

const unregisterMcpTool = (name: string) => {
    console.log(`[MCP Tool Mock] 反註冊工具: ${name}`);
};

// 初始化腳本系統
const { loadScript, _scripts } = useScriptSystem(
    globalState,
    gameView,
    registerMcpTool,
    unregisterMcpTool
);

// ----------------------------------------------------
// 測試案例 1: 合法腳本，在 runInGame 閉包中呼叫 cc.log
// ----------------------------------------------------
const okScript = `// ==McpScript==
// @name OkScript
// @grant cc_api
// ==/McpScript==
mcp.log("腳本載入中...");
mcp.runInGame(() => {
    cc.log("這應當被序列化並在 WebView 側執行");
});`;

console.log("\n\x1b[32m=== [測試案例 1] 執行合法腳本 ===\x1b[0m");
const res1 = loadScript("OkScript.js", okScript);
console.log("案例 1 結果:", res1);

// ----------------------------------------------------
// 測試案例 2: 錯誤腳本，腳本外層（同步段）直接呼叫 cc.log
// ----------------------------------------------------
const errorScript = `// ==McpScript==
// @name ErrorScript
// @grant cc_api
// ==/McpScript==
mcp.log("錯誤腳本 1 載入中...");
cc.log("外層直接呼叫 cc.log，預期觸發攔截！");`;

console.log("\n\x1b[31m=== [測試案例 2] 執行外層誤用 cc 腳本 ===\x1b[0m");
const res2 = loadScript("ErrorScript.js", errorScript);
console.log("案例 2 結果:", res2);
const scriptEntry2 = _scripts.get("ErrorScript.js");
if (scriptEntry2) {
    console.log("\x1b[33m[驗證] ErrorScript 狀態:\x1b[0m", scriptEntry2.status);
    console.log("\x1b[33m[驗證] 擷取到的錯誤資訊:\x1b[0m\n", scriptEntry2.errorMsg);
}

// ----------------------------------------------------
// 測試案例 3: 錯誤腳本，腳本外層（同步段）呼叫 window.cc.log
// ----------------------------------------------------
const errorScript2 = `// ==McpScript==
// @name ErrorScript2
// @grant cc_api
// ==/McpScript==
mcp.log("錯誤腳本 2 載入中...");
window.cc.log("外層呼叫 window.cc.log，預期觸發攔截！");`;

console.log("\n\x1b[31m=== [測試案例 3] 執行外層誤用 window.cc 腳本 ===\x1b[0m");
const res3 = loadScript("ErrorScript2.js", errorScript2);
console.log("案例 3 結果:", res3);
const scriptEntry3 = _scripts.get("ErrorScript2.js");
if (scriptEntry3) {
    console.log("\x1b[33m[驗證] ErrorScript2 狀態:\x1b[0m", scriptEntry3.status);
    console.log("\x1b[33m[驗證] 擷取到的錯誤資訊:\x1b[0m\n", scriptEntry3.errorMsg);
}
