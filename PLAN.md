# 任務排期與規約計畫 (PLAN.md)

本專案開發計畫分為以下 4 個階段，任務總耗時預計在 20 分鐘內。

---

## 階段 1：開發本地模擬驗證腳本
*   **任務描述**：在 `scratch/test-script-runner.ts` 中搭建本地沙箱，以模擬 Cocos Creator 編輯器面板側環境（Mock globalState、gameView、window 等）。
*   **子任務 1.1**：建立 [test-script-runner.ts](file:///c:/Users/Firekula/.CocosCreator/packages/mcp-inspector-bridge/scratch/test-script-runner.ts) 檔案。
*   **子任務 1.2**：撰寫三種類型的測試案例程式碼：
    - `OkScript`：帶有 `runInGame(() => { cc.log() })` 的合法腳本，預期成功載入。
    - `ErrorScript`：外層寫了 `cc.log(...)`，預期攔截報錯。
    - `ErrorScript2`：外層寫了 `window.cc.log(...)`，預期攔截報錯。
*   **預計耗時**：5 分鐘
*   **驗證指令**：
    ```powershell
    npx -y ts-node scratch/test-script-runner.ts
    ```
    *(註：此時由於還未修改程式碼，ErrorScript 和 ErrorScript2 會拋出原始的 `ReferenceError` 導致執行中斷。)*

---

## 階段 2：修改 useScriptSystem.ts 核心程式碼
*   **任務描述**：在腳本引擎核心中引入 `ccProxy` 攔截機制及 `//# sourceURL` 除錯來源路徑注入，並擷取完整呼叫堆疊。
*   **子任務 2.1**：在 [useScriptSystem.ts](file:///c:/Users/Firekula/.CocosCreator/packages/mcp-inspector-bridge/src/panel/composables/useScriptSystem.ts) 頂部實作全域對 `window.cc` 的定義與防禦（使用 `Object.defineProperty`）。
*   **子任務 2.2**：在 `loadScript` 內部實作 `ccProxy` 實例，並將 `new Function('mcp', 'cc', bodyCode)` 作為遮蔽，傳入 `ccProxy`。
*   **子任務 2.3**：在 `bodyCode` 拼接 `//# sourceURL=mcp-script:///${fileName}` 並傳入虛擬來源位址。
*   **子任務 2.4**：更新 `try-catch` 邏輯以將 `e.stack || e.message` 指派給 `entry.errorMsg`。
*   **預計耗時**：8 分鐘
*   **驗證指令**：
    ```powershell
    # 驗證 TypeScript 語法能夠正常通過編譯
    npx tsc --noEmit
    ```

---

## 階段 3：執行本地自動化回歸測試
*   **任務描述**：執行階段 1 撰寫的測試腳本，觀察三個測試案例的攔截結果與堆疊資訊是否完全符合預期。
*   **子任務 3.1**：執行測試指令並分析日誌，驗證友善提示資訊是否正確觸發。
*   **子任務 3.2**：驗證在主控台列印出的錯誤堆疊中是否能精確定位到 `mcp-script:///ErrorScript.js` 等虛擬檔案名稱與行號。
*   **預計耗時**：3 分鐘
*   **驗證指令**：
    ```powershell
    npx -y ts-node scratch/test-script-runner.ts
    ```
    *預期測試完美通過，不會非正常中斷，且主控台列印出格式化後的友善錯誤日誌。*

---

## 階段 4：編譯打包與使用者最終核實
*   **任務描述**：產生正式的生產程式碼並提交給使用者在 Cocos Creator 面板中手動驗證。
*   **子任務 4.1**：執行專案完整的建置指令，產生 `dist/` 下的面板程式碼。
*   **預計耗時**：4 分鐘
*   **驗證指令**：
    ```powershell
    npm run build
    ```
    *驗證 `dist/panel/composables/useScriptSystem.js` 被成功產生，且包含了我們的全部改動邏輯。*
