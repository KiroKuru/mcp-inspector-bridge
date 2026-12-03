# 架構與協定參考 (ARCHITECTURE.md)

> 本文件從歷史設計規範（原 `specs/` 與 `docs/superpowers/`）中抽離與專案維護密切相關的**架構決策、協定約定與關鍵常數**，作為後續開發的速查參考。
> 功能清單與使用者指南見 `README.md`；版本變更記錄見 `UPDATE_LOG.md`；MCP 腳本系統 cc 攔截設計見 `DESIGN.md`；使用者腳本使用指南見 `docs/user-script-guide.md`。

---

## 1. 行程與通訊拓撲

外掛採用「主行程 (Main) — 面板 (Vue Renderer) — 遊戲 Webview／探針」三層結構：

- **主行程**：MCP WebSocket 服務、CDP 日誌監聽、原生 Dialog、代理管理（`src/main.ts`、`src/ipc-router.ts`、`src/cdp-log-listener.ts`、`src/proxy-manager.ts`）。
- **面板**：Vue 3 雙分欄 UI，透過 `Editor.Ipc` 與主行程通訊，透過 `<webview>`/`BrowserView` 承載遊戲預覽（`src/panel/`）。
- **遊戲側探針**：由 `src/preload.ts` 無侵入注入 `window.__mcp*` 全域勾點（crawler / picker / render-debugger / profiler / memory / engine-helper），提供節點樹、屬性、拾取、渲染除錯等執行期能力。

**固定連接埠／服務約定**：

| 服務 | 位址 |
|---|---|
| MCP WebSocket (JSON-RPC) | `ws://localhost:4456`（多實例時動態遞增，見 §2） |
| Cocos 預覽伺服器 | `http://localhost:7456/`（Build 模式為 `http://localhost:7456/build/`） |

---

## 2. MCP 多實例動態連接埠協定

應對同時開啟多個 Cocos Creator 編輯器實例時的 `EADDRINUSE` 衝突：

- **動態分配**：預設從 `4456` 起，繫結遇到 `EADDRINUSE` 自動 `port++` 重試（無硬閾值，直至系統上限 65535）。
- **前端探測**：MCP 用戶端預設連線 `ws://localhost:4456`；當 `_activePort` 為 `null` 時，分片並行 ping 探測 **4456–4556**（100 連接埠）範圍內的存活節點。
- **白名單顯示**：面板狀態區顯示真實可用連接埠，推薦範圍 **4456–4466**（超過該範圍的實例不保證 UI 完整呈現）。
- **心跳中繼資料注入**：ping/pong 載荷除保活外夾帶專案特徵，供 AI 識別目標專案實例：
  ```json
  { "type": "pong", "port": 4458, "projectPath": "C:/games/demo", "projectName": "demo" }
  ```
  `projectPath` 來自 `Editor.Project.path`，取不到時用路徑末兩級目錄兜底。
- **AI 定址狀態機**：內部變數 `_activePort`；探測僅 1 個存活節點時自動繫結並透明轉發；探測到 >1 個節點時**阻斷工具執行**並拋出警告，要求 AI 先呼叫 `set_active_instance(port)` 指定目標連接埠。
- **MCP 工具**：`get_active_instances`（掃描活躍連接埠）、`set_active_instance`（繫結指定連接埠）、`refresh_preview`（重新整理遊戲預覽）。

---

## 3. 執行期日誌採集架構（CDP 主方案 + 注入降級）

Webview 預覽日誌擷取經歷過「注入 Proxy 包裝」→「CDP 被動監聽」的遷移，最終雙軌並存：

### 3.1 CDP 主方案（`src/cdp-log-listener.ts`）
- 對 `<webview>` 呼叫 `debugger.attach('1.3')` → `sendCommand('Runtime.enable')` → 監聽 `debugger.on('message')` 中的 **`Runtime.consoleAPICalled`** 事件，即時 push 到 buffer（無需輪詢）。
- 從 `params.stackTrace.callFrames[0]` 提取**真實原始檔** url / lineNumber / columnNumber，保留 DevTools 來源歸屬。
- 事件格式：
  ```json
  {
    "method": "Runtime.consoleAPICalled",
    "params": {
      "type": "log" | "warning" | "error" | "info" | "debug",
      "args": [{ "type": "string", "value": "hello" }, { "type": "object", "description": "{...}" }],
      "stackTrace": { "callFrames": [{ "url": "http://localhost:7456/scripting/game.js", "lineNumber": 42, "columnNumber": 15, "functionName": "update" }] },
      "timestamp": 1714000000000
    }
  }
  ```
- 參數序列化：`normalizeType` / `serializeArgs` 將 RemoteObject 轉為可讀字串。

### 3.2 注入降級方案
- CDP 附加失敗（如使用者已開啟 DevTools 佔用 debugger）時自動降級：`executeJavaScript(INJECTION_SCRIPT)` 用 Proxy 包裝 `console.*` / `cc.*`，日誌寫入 `window.__mcpLogBuffer`，`getCdpLogs()` 輪詢讀取。
- 同時監聽 `debugger.on('detach')`：debugger 被 DevTools 搶佔時自動切回注入方案。
- 注入腳本以 `//# sourceURL=mcp-log-capture.js` 命名；buffer 上限 **500 條**防爆，單條訊息截斷 `MAX_MSG_LEN=300`。

### 3.3 已知環境結論（歷史驗證）
- 在此外掛環境中，「零侵入」方案均不可用：`<webview>` 的 `debugger.attach → Runtime.enable` 事件**不派發**、`webContents.on('console-message')` **不觸發** → 唯一可靠方式是頁面內注入（BrowserView 場景則用原生 `console-message` 事件）。
- 對外介面：`initCdpLogListener(silent)` / `getCdpLogs(tail, level)` / `getCdpStatus()`（CDP 模式下 `method="cdp-debugger"`）/ `detachCdpListener()`。
- IPC 通道：`query-cdp-logs`（`main.ts` handler，`ipc-router.ts` 有快捷路徑）。
- **日誌來源追蹤**：`parseCallerSource` 從 `Error.stack` 提取呼叫方 file / line / column，用於 MCP 日誌面板顯示來源歸屬。

---

## 4. Webview 獨立網路代理

- **Session 隔離**：`<webview>` 掛載 `partition="persist:game-preview"`，主行程經 `session.fromPartition('persist:game-preview')` 取得獨立 session，代理設定僅作用於遊戲預覽流量，不污染編輯器本體。
- **代理模式**：`system`（跟隨系統）／ `direct`（強制直連）／ `custom`（自訂，如 `http://127.0.0.1:7890`、`socks5://127.0.0.1:1080`）。
- **Localhost 避讓**：`custom` 模式下 `proxyBypassRules` 預設 `localhost;127.0.0.1;<loopback>`，保證本地預覽 HTML 直連。
- **設定結構**：
  ```typescript
  interface WebviewProxyConfig {
    mode: 'system' | 'direct' | 'custom';
    server?: string;          // 代理伺服器位址
    bypassLocalhost: boolean; // 是否直連本地迴圈位址（預設 true）
  }
  ```
- **IPC 通道**：`mcp-set-webview-proxy`（套用設定）／ `mcp-get-webview-proxy`（查詢目前設定）；模組為 `src/proxy-manager.ts` 的 `applyWebviewProxy(config)`。面板側 LocalStorage 持久化。

---

## 5. 執行模式與預覽載入

- **`globalState.runMode` 三態**：
  - `'preview'`：`http://localhost:${previewPort}`，場景未啟用時重新整理被攔截（`isEditorSceneActive` 校驗）。
  - `'build'`：`http://localhost:${previewPort}/build/`，載入前用 HTTP 探針偵測 `/build/` Web 服務路由是否已啟用（識別 `GameCanvas` / `cocos2d-js` 等簽名，排除 Express 404 與預覽回退頁偽 200）。
  - `'custom'`：直接載入 `customUrl`。
- **切換防抖**：300ms 防抖重設 + `isSwitchingMode` 完成保護（500ms）+ 切換前 `wv.stop()`。
- **歷史 bug 根因（已驗證）**：
  1. 靜態 inline `position: relative` 與動態 `gameContainerStyle` 的 `position: absolute` CSS 碰撞，導致遊戲容器被 `overflow: hidden` 裁剪隱藏 —— 需保持兩處 position 語意一致。
  2. webview 首次 `loadURL` 必須等 `dom-ready`（`isWebviewDomReady`）後再觸發，否則載入失敗。

---

## 6. 節點 PSD 匯出座標轉換

雙端協同：遊戲側（探針）DFS 走訪節點樹 + Canvas 柵格化 Sprite/Label → 面板側 `ag-psd` 打包 → 主行程原生 Dialog 儲存。

- **座標系差異**：Cocos 左下角原點、Y 軸向上、有 Anchor 錨點；PSD 左上角原點、Y 軸向下、圖層僅矩形邊界（left/top/width/height）。
- **轉換公式**（以選取根節點 Canvas 尺寸 `(rootWidth, rootHeight)` 與錨點 `(rootAnchorX, rootAnchorY)` 為基準面）：
  ```
  x_psd = x_local_to_root + rootAnchorX * rootWidth
  y_psd = rootHeight - (y_local_to_root + rootAnchorY * rootHeight)
  ```
- 取子節點世界包圍盒 4 頂點映射後的 min/max 確定圖層 AABB：`left = min(x)`、`top = min(y)`、寬高取差值。
- 主行程 IPC 儲存 PSD 檔案（`psd-save-file` 相關通道），`NodeInspector` 提供 📂 匯出按鈕，`useNodeSystem.exportNodeAsPsd` 編排全流程。

---

## 7. 錄影資料流

- 面板點擊 📹 → `webview.send('record-command', { action: 'start', fps, scale })`；再次點擊 → `webview.send('record-command', 'stop')`。
- 探針側：檢查 GameCanvas → 建立 **OffscreenCanvas 雙緩衝縮放**（按 scale 拉伸影格）→ `MediaRecorder` 錄製串流。
- 停止後：`mediaRecorder.stop()` → FileReader 讀取為 `ArrayBuffer` → `ipcRenderer.sendToHost('record-complete', arrayBuffer)`。
- 面板側：`Editor.Ipc.sendToMain('show-save-video-dialog')` → 主行程 `dialog.showSaveDialog`（預設 `video-<timestamp>.webm`）→ 回傳 filePath → 面板 `fs.writeFileSync(filePath, Buffer.from(arrayBuffer))`。
- 錄製狀態機與影格率／解析度縮放設定由 `useGameView.ts` 與 `index.html` 錄製按鈕區管理。

---

## 8. 使用者腳本系統協定

- **中繼資料區塊**：腳本以 `// ==McpScript==` / `// ==/McpScript==` 包裹標頭宣告：

  | 欄位 | 必填 | 說明 |
  |---|---|---|
  | `@name` | 是 | 腳本顯示名稱 |
  | `@version` | 是 | 語意化版本號 |
  | `@description` | 否 | 功能簡述 |
  | `@author` | 否 | 作者 |
  | `@grant` | 否 | 所需權限，可多個；無 grant 的腳本僅能使用 `mcp.log / warn / error` |

- **grant 權限範例**：`input_simulation`（輸入模擬）、`cc_api`（引擎 API）、`persistent`（持久化儲存）。
- **執行 API**：`mcp.*`（log / warn / error / runInGame 等）；遊戲側執行透過 `fn.toString()` 序列化後注入 Webview 重新解析，自動繫結全域 `cc`。
- **cc 安全攔截**：面板側外層作用域將 `cc` 形參繫結為攔截 Proxy，直接呼叫即拋出友善報錯（詳見 `DESIGN.md`）。
- **檔案與持久化**：腳本檔案 `extensions/<name>.user.js`（外掛目錄內）；狀態持久化 `profile://project/mcp-scripts.json`。
- **除錯定位**：執行尾部注入 `//# sourceURL=mcp-script:///<fileName>`，支援 DevTools 原始碼映射與中斷點。
- 相關 IPC：`mcp-inspector-bridge:script-register-tool` / `script-unregister-tool` / `script-save-file` / `script-import-dialog` / `script-export-file` / `script-delete-file`。

---

## 9. 關鍵常數與全域勾點速查

| 類別 | 名稱／值 | 說明 |
|---|---|---|
| 連接埠 | `4456` | MCP WebSocket 起始連接埠 |
| 連接埠 | `4456–4556` | 前端探測範圍（100 連接埠） |
| 連接埠 | `4456–4466` | 面板白名單顯示範圍 |
| 連接埠 | `7456` | Cocos 預覽伺服器 |
| 日誌 | `window.__mcpLogBuffer` | 注入降級方案的緩衝全域陣列 |
| 日誌 | `MAX_BUFFER = 500` | 日誌緩衝上限（防爆） |
| 日誌 | `MAX_MSG_LEN = 300` | 單條日誌截斷長度 |
| 日誌 | `mcp-log-capture.js` | 注入腳本 sourceURL 命名 |
| 效能 | `FRAME_TIME_WINDOW = 600` | 效能疊加框影格時間環形緩衝區 |
| 效能 | `__mcpCountNodes` | 場景節點計數全域勾點 |
| 拾取 | `__mcpNodePicker` | 節點拾取器開關勾點（`enable`/`disable`） |
| 渲染除錯 | `__mcpRenderDebuggerHook` | 渲染除錯器 AOP 勾點（`injectHooks`/`restoreHooks`） |
| 模擬點擊 | `pointer-events: none; z-index: 2147483647` | 視覺動效層樣式（不攔截互動、置頂） |
| MCP 日誌 | `mcp-inspector-bridge:mcp-log` | 面板 MCP 操作日誌 IPC |
| 重新整理預覽 | `mcp-refresh-preview` | `refresh_preview` 工具對應的 IPC 路由（`TOOL_IPC_MAP` 機制） |
| 代理 | `mcp-set-webview-proxy` / `mcp-get-webview-proxy` | 代理設定 IPC |
| 代理 | `persist:game-preview` | Webview 獨立 Session Partition |
| 錄影 | `record-command` / `record-complete` | 錄影控制／完成 IPC channel |
| 錄影 | `show-save-video-dialog` | 主行程儲存對話框 IPC |
