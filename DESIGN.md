# 設計規約：MCP 腳本系統載入與除錯體驗最佳化 (DESIGN.md)

本設計文件旨在解決使用者在撰寫 MCP 腳本時，誤於面板側（外層作用域）使用 `cc` 全域變數而導致的 `ReferenceError: cc is not defined` 錯誤，並提升腳本執行出錯時的除錯定位體驗。

---

## 1. 根本問題與最佳化目標

### 根本問題
1. **雙端上下文混淆**：Cocos Creator 外掛有「面板側」（主／渲染行程）與「遊戲側」（網頁端 WebView 行程）之分。MCP 腳本外層在面板側執行，而真正的 `cc` 引擎執行時只在遊戲側。外層直接呼叫 `cc` 必然報錯。
2. **錯誤提示不友善**：當直接呼叫 `cc` 時，拋出的 `ReferenceError: cc is not defined` 會讓不熟悉多端架構的開發者感到困惑。同時，錯誤堆疊中的 `eval at loadScript` 無法定位腳本的具體行號。

### 最佳化目標
1. **攔截與友善報錯**：在腳本外層試圖存取 `cc` 時進行精準攔截，並提示正確的用法（引導使用 `mcp.runInGame`）。
2. **精確定位行號**：使腳本錯誤堆疊能夠準確對應到腳本檔案名稱與具體出錯行號。

---

## 2. 技術設計方案

### 方案 A：面板側 cc 攔截代理 (Proxy Interceptor)
在執行 `loadScript` 時，不引入繁重的 AST 解析函式庫，而是採用「形參遮蔽 + 代理攔截」的輕量化方案。

1. **定義攔截代理 `ccProxy`**：
   ```typescript
   const ccProxy = new Proxy({}, {
       get(target, prop) {
           throw new Error(`[McpScript] 無法在面板側（腳本外層作用域）直接使用 cc。如需呼叫 Cocos Creator 引擎 API，請在 mcp.runInGame(...) 閉包中呼叫。`);
       },
       set(target, prop, value) {
           throw new Error(`[McpScript] 無法在面板側（腳本外層作用域）直接使用 cc。如需呼叫 Cocos Creator 引擎 API，請在 mcp.runInGame(...) 閉包中呼叫。`);
       }
   });
   ```

2. **形參遮蔽執行**：
   將 `new Function` 的宣告改造為接收 `'mcp'` 和 `'cc'` 兩個參數：
   ```diff
   - const fn = new Function('mcp', bodyCode);
   - fn(mcp);
   + const fn = new Function('mcp', 'cc', bodyCode);
   + fn(mcp, ccProxy);
   ```
   *   **外層執行**：外層所有直接存取 `cc` 的程式碼都會存取到我們傳入的區域變數 `cc`（即 `ccProxy`），進而觸發攔截並拋出友善錯誤。
   *   **遊戲側執行**：由於 `mcp.runInGame(fn)` 採用的是 `fn.toString()` 序列化字串並傳送至 WebView 側重新解析執行，在 WebView 側該閉包於全域作用域下執行，會自動繫結至 WebView 內真正的全域 `cc` 物件，不受面板側區域形參的約束。

### 方案 B：除錯原始碼映射最佳化 (Source URL Injection)
透過在執行的腳本程式碼尾部追加 `//# sourceURL` 註解，賦予動態腳本一個清晰的虛擬檔案路徑。

1. **注入虛擬路徑**：
   ```typescript
   const bodyCode = code.slice(bodyStart) + `\n//# sourceURL=mcp-script:///${fileName}`;
   ```
2. **效果**：
   當腳本發生執行期錯誤時，主控台堆疊將由：
   `at eval (eval at loadScript (useScriptSystem.js:200:24), <anonymous>:6:21)`
   轉變為：
   `at mcp-script:///my_script.js:6:21`
   不僅清晰美觀，還支援直接在 DevTools 的 Sources 面板中檢視、設定中斷點。

---

## 3. 待確認的實施方案與驗證

### 自動測試與手動驗證方案
1. **測試案例 1：外層誤用 cc 攔截測試**
   *   **腳本程式碼**：
       ```javascript
       // ==McpScript==
       // @name ErrorScript
       // @grant cc_api
       // ==/McpScript==
       cc.log("外層直接呼叫");
       ```
   *   **預期結果**：腳本載入失敗，報錯面板提示：`[McpScript] 無法在面板側（腳本外層作用域）直接使用 cc...`。

2. **測試案例 2：runInGame 內使用 cc 正常執行測試**
   *   **腳本程式碼**：
       ```javascript
       // ==McpScript==
       // @name OkScript
       // @grant cc_api
       // ==/McpScript==
       mcp.runInGame(() => {
           cc.log("遊戲內呼叫成功");
       });
       ```
   *   **預期結果**：腳本成功載入並執行，主控台正確輸出遊戲內的日誌。

3. **測試案例 3：報錯行號定位測試**
   *   **腳本程式碼**：
       ```javascript
       // ==McpScript==
       // @name LineErrorScript
       // ==/McpScript==
       mcp.log("行 1");
       throw new Error("測試拋出錯誤"); // 行 6
       ```
   *   **預期結果**：錯誤堆疊包含 `at mcp-script:///LineErrorScript:6`，能夠精確定位到第 6 行。
