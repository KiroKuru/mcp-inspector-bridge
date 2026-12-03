# 更新日誌 (Update Log)

## [Unreleased] - 2026-11-02

### 🔧 除錯日誌收斂

- **遮罩診斷改為按需觸發 (Silence Mask Diagnostics by Default)**：測試驗證通過後，移除探針啟動時的自動上報與全部 `[McpMaskDiag]` 自動日誌，恢復「主控台零噪音」約定。診斷能力保留，僅在手動執行 `__mcpMaskDiag()` / `__mcpMaskDiagHelp()` 時輸出；`__mcpGLHookStatus()`、`__mcpDisableGLHooks()` 仍可用於 A/B 排查。
- **WebGL Hook 上下文日誌納入除錯開關**：`[Profiler] WebGL Hook 已掛載` 與上下文取得提示改為僅在 `window.__MCP_DEBUG__ = true` 時輸出，不再出現在預設主控台。
- **相依套件恢復與重新建置**：補齊缺失的 `typescript` / `esbuild` 開發相依套件後重新建置探針，驗證預設啟動主控台輸出為 0 條。

---

## [Unreleased] - 2026-10-30

### 🐛 缺陷修復

- **修復部分專案 cc.Mask 遮罩子節點整體消失／露出白底 (Fix Mask Broken by Early WebGL Context Creation)**
  **問題**：探針在 `DOMContentLoaded` 階段執行效能統計初始化時，會直接呼叫 `canvas.getContext('webgl')`。WebGL 上下文屬性只在「首次建立」時生效，此時預設 `stencil: false`；引擎隨後在 `window.onload` 中帶 `{ stencil: true }` 呼叫 `getContext` 只能取回這份已存在的上下文，屬性被忽略。`cc.Mask` 完全依賴模板測試，模板緩衝缺失後遮罩寫入失效、子節點被整體裁掉，露出父級白色底（普通瀏覽器預覽沒有探針注入，因此正常）。
  **方案**：探針不再主動建立 WebGL 上下文，改為只複用引擎已建立的上下文（`cc.game._renderContext`），或在探針早於引擎執行時透過 `HTMLCanvasElement.prototype.getContext` 旁路擷取引擎自己建立的那一份上下文；等待超過 5 秒仍無上下文時僅以除錯日誌提示，不降級建立。順帶補充了上下文屬性（stencil/alpha/premultipliedAlpha）與來源日誌。

### 🔍 診斷能力

- **新增遮罩診斷模組 (Mask Diagnostics)**：對 `cc.Mask` 的模板緩衝鏈路做唯讀旁路觀測，不修改任何渲染狀態。
  - 按需輸出診斷報告（預設靜默）：上下文真實屬性、`STENCIL_BITS`、上下文來源、每影格 stencil 呼叫次數、場景內全部 Mask 的類型（RECT/ELLIPSE/IMAGE_STENCIL）、inverted、alphaThreshold、巢狀層數、材質完整性、IMAGE_STENCIL 貼圖與材質是否一致、Mask 是否與渲染元件同節點、相機分組可見性等。
  - 報告內建告警判定：上下文 `stencil=false` / `STENCIL_BITS=0` / 非 WebGL 渲染模式 / 有 Mask 但整影格無 stencil 呼叫 / 疑似寫入位元與測試位元不匹配 / Mask 材質缺失（Error 9000 類）/ IMAGE_STENCIL 無貼圖或貼圖未載入。
  - 遊戲 DevTools 主控台可執行 `__mcpMaskDiag()` 取完整報告，`__mcpGLHookStatus()` 檢視 Hook 狀態，`__mcpDisableGLHooks()` 一鍵還原全部 WebGL Hook 用於 A/B 排查（若還原後遮罩立即恢復，即可確認問題出在 WebGL 包裝層）。

---

## [Unreleased] - 2026-10-29

### ✨ 新特性與改進

- **效能分析體系全面升級 (Performance Analysis Suite)**：
  - **FPS 疊加框指標擴充**：新增著色器切換、紋理繫結、頂點數、三角面數、物理耗時、JS 堆積記憶體等指標。渲染管線指標透過 Hook `gl.useProgram` / `gl.bindTexture` / `gl.drawArrays` / `gl.drawElements` 精確統計，繞開 Cocos 2.4 引擎未暴露 renderer 統計欄位的限制。
  - **全指標顏色分級**：影格率、繪製呼叫、邏輯／渲染／物理耗時、著色器切換、紋理繫結、頂點／三角面、JS 堆積佔用率均按各自閾值獨立著色（綠／橙／紅）；未啟用物理系統時物理耗時以灰色「未啟用」佔位。
  - **影格時間波形圖**：新增 Canvas 2D 影格時間曲線（600 影格滑動視窗），含 60fps/30fps 參考線、卡頓影格高亮，並即時輸出平均／最快／最慢／95 分位／99 分位／卡頓影格統計。
  - **記憶體時間軸與洩漏偵測**：JS 堆積已用／總量與資源記憶體三線趨勢圖（150 樣本環形緩衝），內建線性迴歸洩漏偵測（增長斜率 + R² 擬合度雙閾值告警）。
  - **著色器與紋理繫結詳情**：列出高頻著色器切換與紋理繫結明細（次數、尺寸、最近使用時間）與橫向佔比長條圖；紋理自動關聯 Cocos 資源（Texture2D / SpriteFrame）並支援 🎯 一鍵跳轉資源管理員；著色器名稱從原始碼解析（`#define` 標識、Vertex/Fragment 類型）。
  - **面板版面配置修復**：效能分析分頁支援垂直捲動，內容不再被容器裁切。

- **MCP 效能診斷工具鏈 (MCP Performance Diagnostics)**：
  - 新增工具 `analyze_performance`（四維效能彙總 + 瓶頸歸因 + 最佳化建議）、`get_frame_timeline`、`get_memory_timeline`、`get_memory_leak_report`、`reset_performance_baseline`。
  - 新增提示詞 `analyze_performance`、`diagnose_frame_drop`、`memory_leak_analysis`、`optimization_suggestions`，為 LLM 提供標準化效能診斷流程，支援自然語言效能問診與最佳化建議產生。

---

## [Unreleased] - 2026-10-13

### 🐛 缺陷修復

- **修復節點拾取器捲動定位從未生效 (Fix Node Picker Locate Scroll)**
  **問題**：面板執行於 Shadow DOM，`expandToNode` 經 `document.querySelector` 尋找目標列永遠落空，捲動置中從未執行。
  **方案**：改用元件內容器查詢 + `nextTick` 精確等待渲染；搜尋過濾隱藏目標列時自動清空搜尋。

- **修復動態節點拾取定位靜默失敗 (Fix Node Picker Locate Retry)**
  **問題**：節點樹快取未命中時僅屬性兜底並請求重同步，同步資料到達後從不重試展開，動態節點定位必然失敗。
  **方案**：未命中掛起定位請求，監聽 `lastTreeUpdate` 於新樹渲染完成後自動重試（上限 3 次）；預覽重新整理歸零不消耗重試預算，失敗輸出可見警告。

- **修復垂直版面配置樹面板拖曳上限失準 (Fix Tree Panel Drag Height Cap)**
  **問題**：上限計算引用模板中不存在的元素並疊加面板沙箱查詢失效，實際按編輯器整窗高度放開，樹面板可被拖出可視區。
  **方案**：改用面板版面配置容器的實際高度約束拖曳上限，垂直版面配置拖曳不再越界。

---

## [Unreleased] - 2026-08-05

### ✨ 新特性與改進

- **節點拾取器自動切換節點樹 Tab 並定位 (Node Picker Auto Switch Tab)**：
  - **跨 Tab 自動定位**：使用 🎯 節點拾取器在場景中選取節點時，若面板目前不在「節點樹」Tab，自動切換至節點樹 Tab，並展開所有長輩節點、高亮選取並平滑置中捲動顯示目標節點。
  - **統一跨檢視定位方法 `locateAndExpandNode`**：在 `useNodeSystem` 中新增並匯出統一定位方法（自動切 Tab + `nextTick` DOM 渲染感知 + `expandToNode` 展開高亮），渲染除錯器的跨檢視定位邏輯重構為複用同一方法。
  - **兜底同步機制**：節點樹快取未命中時自動觸發屬性兜底同步並請求場景端重同步節點樹（`__mcpSyncNodeTree`）；點擊空白區域僅退出拾取狀態，不誤切 Tab。

---

## [Unreleased] - 2026-07-31

### ✨ 新特性與改進

- **Webview 獨立網路代理接管支援 (Webview Session Proxy Management)**：
  - **Electron Partition 隔離**：給底層遊戲 Webview 分配獨立的 Session 分區 (`persist:game-preview`)，使代理設定僅針對遊戲預覽流量生效，隔離並徹底杜絕污染 Cocos Creator 編輯器本體及其他擴充功能的網路環境。
  - **多模式代理控制**：支援 `跟隨系統 (system)`、`強制直連 (direct)` 以及 `自訂代理伺服器 (custom)` 三種代理模式，完美相容 HTTP 與 SOCKS5 代理協定。
  - **Localhost 避讓保護**：自訂代理模式下預設開啟 `localhost;127.0.0.1;<loopback>` 本地迴圈避讓直連規則，確保本地遊戲預覽 HTML (`http://localhost:7456`) 不會被代理阻塞。
  - **偏好設定 Tab 整合與全持久化**：
    - 在面板右側「⚙️ 偏好設定 (Tab 6)」分頁中內建 `🌐 遊戲 Webview 網路代理設定` 獨立卡片。
    - 代理設定透過 `LocalStorage` 全程持久化記錄，儲存後自動同步至主行程並觸發 Webview 熱重載生效。
    - 頂部工具列新增 🌐 快捷控制圖示，點擊可直達偏好設定代理設定區域。

---

## [Unreleased] - 2026-07-29

### ✨ 新特性與改進

- **非侵入式 Webview 日誌監聽重構 (Non-Intrusive IPC Log Listener)**：
  - **解耦 CDP Debugger 與 Proxy 代理**：徹底移除背景自動掛載的 `webContents.debugger` 與主控台 Proxy 攔截邏輯，消除了背景除錯器與原生 Chrome DevTools 的 Debugger 獨佔衝突。
  - **原生 DOM `console-message` + IPC 轉發**：透過在擴充面板層監聽 `<webview>` 的原生 `console-message` 事件，將擷取到的主控台日誌無感轉發至主行程日誌緩衝區。
  - **完美保留除錯上下文與原始碼映射**：零侵入、零污染，確保遊戲在預覽模式下的 TypeScript SourceMap 映射與開發者工具的 Console 主控台原始碼歸屬 100% 正確。

---

## [Unreleased] - 2026-07-24

### ✨ 新特性與改進

- **Build 模式與自訂 URL 執行支援 (Build Mode & Custom URL Support)**：
  - **多執行模式整合**：面板頂部工具列新增模式選擇下拉選單（預覽模式 / Build 模式 / 自訂頁面），支援在擴充 Webview 中執行 Web 平台建置產物或直接載入指定的外部 Custom URL。
  - **動態 Web 服務路由探針偵測 (`checkBuildPackageAvailable`)**：
    - 精準探測 Cocos Creator 本地 Preview 伺服器 (`http://localhost:${previewPort}/build/index.html`) 的 `/build/` Web 服務路由啟用狀態。
    - 結合 HTML 頁面簽名解析（識別 `GameCanvas` / `cocos2d-js` 等標誌），自動排查 Express 404 及預覽模式回退頁面的偽 200 誤判。
  - **Web 服務未啟動引導卡片 (`.build-empty-card`)**：
    - 當選擇 Build 模式且編輯器重啟後未在目前會話啟用 Build Web 服務時，自動在 Webview 容器上層（`#game-mount-wrap`）渲染深色毛玻璃卡片，提供明確的生命週期提示與一鍵 `[ 🔄 重新偵測 Web 服務 ]` 按鈕，並在各種解析度手機選擇下保持良好的容器置中適配。
  - **多層引擎尋找與安全存取器 (`engine-helper.ts`)**：
    - 實作了 `getCcEngine()` 與 `safeGetCcEngine()`，全面相容 Preview 模式（`window.cc`）、Build 模式（`iframe#GameDiv`）及子框架 (`window.frames`) 引擎實例檢索。
    - 掛載至 `window.safeGetCcEngine` 全域作用域，徹底消除在 Build 模式下節點選取、拾取與高亮繪製時引發的 `ReferenceError: getCcEngine is not defined` 崩潰。
  - **通用全框架探針注入器 (`preload.ts`)**：
    - 建立 `injectProbeIntoTarget` 與 500ms 動態 `iframe` 輪詢掃描機制，確保頂級 Window 與任意子框架 `iframe` 都能自動掛載 `__mcpInspector` 通訊網橋與探針。

- **節點匯出 PSD 高保真還原最佳化 (PSD Export High-Fidelity Rendering)**：
  - **圖示與 Sprite 等比例縮放渲染**：移除了 `rasterizeSprite` 中的 `originalSize` 尺寸強制覆寫，並在 PSD 繪製層中改用原生 Canvas 比例渲染，徹底解決了小食物圖示等子節點匯出後畫面被 1:1 裁切或拉伸失真的問題。
  - **Spine 骨骼動畫包圍盒與場景獨立相機**：引入 Spine Slot 頂點矩陣 AABB 計算，並在場景根節點掛載獨立離屏相機，消除父節點 scale / anchor 偏移的影響，提升骨骼動畫圖層渲染品質。
  - **9 宮格 Trim 邊距偏移修正**：在 `drawNineSlice` 九宮格渲染中扣除圖集裁切產生的透明 Trim 偏移，保證 Sampling 取樣區位於純淨背景填滿色，修復氣泡框中間透明漏洞與邊界拉伸縫隙。
  - **探針程式碼熱載入同步**：在匯出 PSD 前透過 `wv.executeJavaScript` 動態讀取並強制同步 `dist/probe.js` 最新執行期，無需重新建置擴充即可使探針程式碼生效。

- **面板 UI 與體驗細節最佳化 (Panel UI & Stability Optimizations)**：
  - **彈出視窗防報錯與安全卸載**：在 `src/panel/index.ts` 中增加視窗彈出與嵌入切換時的 DOM 安全銷毀與狀態清理邏輯，徹底修復面板彈窗後關閉報錯的問題。
  - **Cocos 資訊面板適配與捲軸收斂**：修正了 Cocos 資訊面板右側與底部的 Padding 擠壓問題，將節點樹詳情面板的多層捲軸合併歸一為單層捲軸。
  - **屬性元件版面配置修正**：最佳化了元件屬性列表中 Array 陣列座標資料的樣式與 Flex 彈性容器寬度，消除資料重疊擠壓現象。
  - **日誌清理**：清理了橋接版面配置相關多餘的除錯 Console 輸出，保持主控台整潔。

---

## [Unreleased] - 2026-07-20

### ✨ 新特性

- **選取節點一鍵匯出為 PSD (Export Selected Node Tree as PSD)**：執行期選取節點樹後，一鍵高保真匯出目前節點及所有子圖層為標準 PSD 版面配置檔案。
  - **座標系統自動轉換**：自動計算節點在 Cocos 座標系（左下角原點，Y 軸向上，Anchor 對齊）下的世界包圍盒，對應到 PSD 座標系（左上角原點，Y 軸向下）。
  - **Sprite/Label 自動柵格化**：遊戲端（WebView）自動抓取 Sprite 紋理（包含九宮格、Plist 合圖旋轉裁剪、ScaleX/ScaleY 鏡像及顏色節點混合染色）和 Label 文字渲染參數，使用 2D Canvas 柵格化為 Base64。
  - **ag-psd 打包裝包**：面板端動態載入 `ag-psd`，非同步等待圖像資產解析，並在記憶體中建構還原 PSD 圖層組（資料夾）和圖層混合，輸出 ArrayBuffer。
  - **主行程儲存檔案**：註冊 `psd-save-file` IPC，透過 Electron `dialog.showSaveDialog` 供使用者選取磁碟路徑進行寫入。
- **MCP 腳本系統 cc 變數安全攔截 (MCP Script cc Interception)**：針對面板側（編輯器行程）執行腳本時誤用 Cocos Creator 執行期 API 的問題，引入雙重攔截防禦機制：
  - **區域形參遮蔽**：在載入腳本時，將 `new Function` 改為接收 `'cc'` 形參並繫結至 `ccProxy` 代理物件，對外層任何直接使用 `cc` 的行為進行安全攔截。
  - **全域屬性監聽**：在面板側全域 `window` 上設定唯讀的 `cc` 攔截屬性，防禦在腳本外層直接呼叫 `window.cc.xxx`。
  - **友善中文報錯**：攔截後會拋出詳細的指導性錯誤（如提示「無法在面板側直接使用 cc，請在 mcp.runInGame 閉包中呼叫」），且面板側展示完整錯誤堆疊。
- **除錯定位最佳化 (Source Map Mapping)**：在執行的使用者腳本尾部自動注入 `//# sourceURL=mcp-script:///${fileName}`，使主控台錯誤堆疊能夠直接定位至具體的腳本檔案名稱和錯誤行號，並支援 Chrome DevTools 設定中斷點除錯。

### 🐛 缺陷修復 & 最佳化

- **PSD 匯出多項視覺還原與格式修復**：
  - **動態圖集與已回收 DOM Image 過濾**：解決部分 UI 切圖（按鈕背景、圖示）被引擎回收像素資料導致匯出的圖層變成全透明的問題。增加 `naturalWidth !== 0` 強校驗，一旦發現 DOM 圖片失效，自動退回並繫結 GPU FBO WebGL `readPixels` 讀取真實物理像素，完全解決了圖片圖層遺失的問題。
  - **九宮格 (Nine-Slice) 無畸變拉伸**：針對啟用 SLICED 的大背景板拉伸形變問題，實作並整合了 Canvas 版 `drawNineSlice` 九宮格渲染器，提取 `spriteFrame.inset` 四向拉伸保護邊距，保護圓角和邊框比例。
  - **多行 Label 自動折行排版**：針對 Canvas 原生 `fillText` 不支援多行導致長文字換行被裁切為單行的問題，透過 `ctx.measureText` 動態計算字元寬度將長文字切分成多行，並透過 `lineHeight` 進行逐行 Y 軸偏移渲染。
  - **對齊與邊界錨點修正**：根據 Label 的 `horizontalAlign` 和 `verticalAlign` 屬性，精確反算文字相對於 Canvas Bounding Box 邊界的 `textX` 和 `textY` 座標（如左對齊對應 `-ax * width`），杜絕任何文字裁剪。
  - **自訂 TTF 字型樣式映射**：自動偵測 `cc.Label` 身上的非系統字型關聯，提取 `@font-face` 註冊的 CSS `fontFamily` 名稱供 Canvas 繪製，確保藝術字型在 PSD 裡的樣式與遊戲完全一致。
  - **關閉按鈕邊緣裁剪與拉伸形變修復**：修正了 `rotated` 旋轉貼圖在大圖集（Atlas）裁剪時的寬高參數錯誤，並重構了 `getRelativeTransform`。對於 TRIMMED 和 RAW 模式的 Sprite 節點，直接使用圖片原始尺寸計算 Canvas 尺寸和相對縮放，徹底解決了關閉按鈕邊緣缺口被裁剪和拉伸變形的 Bug。
  - **WebGL 回讀方向校正**：移除了普通 Texture2D（含動態圖集）在 GPU 離屏像素讀取後不必要的垂直翻轉，保留 RenderTexture（Spine 骨骼相機截圖）的翻轉，解決了背景圖顛倒的問題。

### 🧹 測試與整理

- **本地模擬測試套件**：新增 `scratch/test-script-runner.ts` 模擬測試沙箱，覆蓋對合法腳本、外層誤用 `cc`、外層誤用 `window.cc` 三大場景的自動化攔截測試。

---

## [Unreleased] - 2026-07-09

### ✨ 新特性

- **遊戲錄影功能 (Video Recording)**: 在遊戲預覽區右上角新增半透明錄影按鈕（📹），支援一鍵錄影並彈出儲存檔案視窗。
  - **錄製機制**: 基於 HTML5 `MediaRecorder` API 與 WebGL 渲染緩衝擷取（`canvas.captureStream`）。
  - **離屏雙緩衝縮放 (Offscreen Canvas)**: 支援在偏好設定中自訂解析度倍率（0.5x、1.0x、1.5x、2.0x）。透過建立背景離屏 Canvas 進行 GPU 雙緩衝畫面縮放，避免渲染超限並實現高畫質影片匯出。
  - **偏好設定整合**: 在 ⚙️ 設定面板底部新增 `🎥 錄影設定` 設定，支援對錄製影格率（15、24、30、60 FPS）、解析度倍率以及影片儲存格式（WebM / MP4）的設定，並在本地自動持久化儲存。
  - **播放器進度條與尋道自動修復 (EBML Duration Fix)**: 自主實作了對 MediaRecorder 產生的原始 WebM 影片位元組流的 EBML 重寫演算法，在 1ms 內自動計算並注入正確的 Duration 屬性，徹底解決了 WebM 影片在主流播放器中「進度條顯示異常、實際進度不符、無法拖曳尋道」的頑疾。
  - **MP4 相容性無痛轉檔與降級機制 (FFmpeg Remux/Transcode)**: 當偏好設定為儲存為 MP4 時，在宿主渲染行程中自動偵測本地系統是否安裝了 `ffmpeg` 工具。
    - **若存在 FFmpeg**: 自動以高效能 H.264 編碼方式重打包轉檔輸出標準的 `.mp4` 檔案，完美相容 QuickTime / Premiere 等全套工具。
    - **若缺失 FFmpeg**: 自動提示警告並安全回退至已修復進度條尋道的 `.webm` 格式，規避舊版 Electron（Cocos Creator 2.x）由於無 WebCodecs 或原生編解碼支援帶來的崩潰和卡死風險。
  - **狀態閃爍指示器**: 錄製時按鈕變更為 ⏹，且伴有紅色呼吸漸層（`blink-record`）閃爍提示，提升互動感知。
  - **涉及檔案**: `src/preload.ts`, `src/panel/composables/useGameView.ts`, `src/panel/index.ts`, `src/panel/index.html`, `src/main.ts`

- **元件屬性完整提取與列印安全增強 (Complete Component Properties & Serialization Security)**
  - 修復元件類別名稱提取方法以拉取 `@property` 的 `__attrs__` 註冊表，恢復 `sp.Skeleton` 與 `dragonBones.ArmatureDisplay` 元件的骨骼資源及其動畫、皮膚、骨架的下拉選擇功能。
  - 過濾隱藏 `AnimList` 等非標準的冗餘屬性；並在元件列印序列化中安全攔截 `cc.Component` 引用類型、DOM 元素及全域物件，用 try-catch 防禦。
- **遊戲截圖按鈕 (Screenshot Button)**: 在遊戲預覽區右上角新增半透明截圖按鈕（📷），點擊後並行執行剪貼簿複製和檔案儲存。
  - **截圖機制**: 基於 Electron `webContents.capturePage()` 的 Chromium 合成器級截圖，完全規避 WebGL `canvas.toDataURL()` 的 `preserveDrawingBuffer` 黑屏問題。
  - **輸出方式**: 自動複製到系統剪貼簿 + 彈出儲存對話框（PNG 格式，預設檔案名稱 `screenshot-YYYYMMDD-HHmmss.png`），兩個操作互不阻塞。
  - **設計解析度採集**: 執行期探針自動採集 `cc.view.getDesignResolutionSize()`，為後續精確縮放預留介面。
  - **按鈕風格**: 半透明深色背景 + 📷 emoji，與 FPS 疊加框視覺一致；游標懸浮顯示 "擷取遊戲畫面（原始解析度）" tooltip。
  - **Vue Proxy 序列化修復**: IPC 傳遞 `designResolution` 時顯式提取 `Number()` 原始值，解決 Vue `reactive` Proxy 物件無法透過 Electron 結構化複製的問題。
  - **涉及檔案**: `src/probe/index.ts`, `src/panel/composables/useGameView.ts`, `src/panel/index.html`, `src/main.ts`

- **自訂預覽解析度 (Custom Preview Resolutions)**: 在偏好設定面板（⚙️ 設定分頁）新增自訂解析度管理功能，允許使用者建立、編輯、刪除全域預覽解析度預設。
  - **管理介面**: 設定面板新增 `📐 自訂預覽解析度` 卡片區域，支援新增（名稱選填 + 寬×高）、列內編輯、刪除操作。
  - **下拉選單整合**: 解析度 `<select>` 由靜態 HTML 重構為基於 `resolutionOptions` computed 的動態渲染，內建 5 大分組常數化，自訂解析度以獨立「自訂」optgroup 附加在末尾。
  - **顯示規則**: 有名稱時顯示 `名稱（W×H）`，無名稱時顯示 `自訂解析度（W×H）`。
  - **全域持久化**: 基於 `Editor.Profile` `profile://global/mcp-inspector-bridge.json` 全域儲存，一次設定多專案共享。
  - **安全回退**: 刪除正在使用的自訂解析度時，自動回退為「自動填滿 (Fit Window)」。
  - **涉及檔案**: `src/main.ts`, `src/panel/composables/useLayout.ts`, `src/panel/index.html`

### 🐛 缺陷修復

- **修復截圖按鈕 IPC 序列化崩潰**: Vue `reactive()` 包裹的 `globalState.cocosInfo` 為 Proxy 物件，直接透過 `Editor.Ipc.sendToMain` 傳遞觸發 `Error: An object could not be cloned.`。修復方式為顯式建構普通 JS 物件 `{ width: Number(...), height: Number(...) }` 深拷貝傳遞。

---

## [0.1.6] - 2026-05-14

### ✨ 新特性

- **屬性編輯器 string 屬性支援換行編輯 (Multiline string property editing)**
    - `NodeInspector` 中 string 類型屬性由 `<input>` 替換為 `<textarea>`，支援 Enter 鍵插入換行
    - 覆蓋元件屬性列和陣列內 string 項兩處渲染位置
    - 新增 `prop-string-textarea` CSS 類別，保持與原有 input 一致的外觀

### 🐛 缺陷修復

- **修復 Label/RichText 元件 string 屬性無法換行編輯**
    - **問題**：屬性編輯器使用 `<input type="text">` 渲染 string 屬性，Enter 鍵無法插入換行符 `\n`
    - **方案**：將 `<input>` 替換為 `<textarea rows="1">`，複用現有 `@change` 事件機制，無需修改資料流邏輯

- **修復屬性編輯器自動重新整理覆蓋使用者編輯內容**
    - **問題**：500ms 自動重新整理計時器在使用者編輯屬性時持續覆蓋 `globalState.nodeDetail`，導致 textarea 輸入被重新整理資料沖掉
    - **方案**：新增 `isInspectorFocused` 全域狀態，利用 `focusin`/`focusout` DOM 冒泡事件追蹤屬性編輯器焦點，焦點在內時暫停自動重新整理

- **修復含換行符的 string 屬性更新拋出 SyntaxError**
    - **問題**：`onUpdateNodeProp` 中僅跳脫雙引號，未處理 `\n`、`\r` 等特殊字元，導致 `executeJavaScript` 注入的程式碼字串跨行
    - **方案**：統一使用 `JSON.stringify(value)` 替代手動 `replace(/"/g, '\\"')`，原生處理所有特殊字元跳脫

---

## [Unreleased] - 2026-05-07

### ✨ 新特性

- **MCP `refresh_preview` 工具**: 新增 MCP 工具供 AI 主動重新整理遊戲預覽視窗，解決使用者關閉預覽面板或腳本修改後熱更新未生效時 AI 無法自主重新整理的痛點。
  - **工具名稱**: `refresh_preview`，無參數，回傳 `{ success: boolean, message: string }`。
  - **守衛機制**: 複用 `refreshGame()` 的場景啟用檢查、防黑屏掛起、狀態重設等全部守衛邏輯。場景未啟用時回傳友善提示而非報錯。
  - **實作方式**: 遵循現有 MCP 三層架構（tools.ts → ipc-router.ts → panel/index.ts），僅 ~30 行增量，不改動 WebSocket/IPC/探針等核心通道。

- **預覽區域效能資料疊加框 (Preview Performance Overlay)**: 在遊戲預覽區左上角新增半透明 Vue 渲染的效能資料疊加框，徹底取代引擎內建 `cc.debug.setDisplayStats()` 在高解析度下無法辨認的痛點。
  - **顯示內容**: 瞬時 FPS、平均影格率 (Avg)、1% Low FPS、0.1% Low FPS、DrawCall、Logic/Render 耗時、記憶體佔用 (Mem)、場景節點總數 (Nodes)。
  - **影格率分位統計**: 基於 600 影格環形緩衝區逐影格記錄影格間隔，即時計算 P99/P99.9 百分位影格率，精準反映卡頓體驗。
  - **自適應速率輪詢**: 效能資料 200ms、記憶體 1s、節點計數 2s 三檔獨立重新整理率，節點走訪 O(n) 開銷可控。
  - **FPS 按鈕重新導向**: 頂部工具列 FPS 按鈕改為控制外掛疊加框顯隱，引擎內建 stats 在每次 webview 載入時強制停用。
  - **顏色自適應**: FPS/Avg/1%Low/0.1%Low 根據預設閾值獨立著色（綠／橙／紅），低影格閾值逐級放寬。

### 🐛 缺陷修復

- **修復 webview 未就緒時呼叫 `executeJavaScript` 同步拋例外**: 在 `startTickPolling` 的 interval 回呼中加入 `isConnected` + `getWebContentsId()` + `try-catch` 三層防線，杜絕 "WebView must be attached to the DOM" 報錯。
- **修復 `setDisplayStats` 引擎初始化競態崩潰**: 引擎 `cc.debug` 物件存在但內部 `_infos` 未初始化時呼叫 `setDisplayStats(false)` 導致 `Cannot set property 'showFPS' of null`，改為 `try-catch` + `typeof === 'function'` 防禦性呼叫。
- **修復持久化 `isShowFPS` 恢復時 webview 未就緒導致輪詢靜默失敗**: 在 `dom-ready` 和 `handshake` 事件處理中加入補救重試邏輯，若疊加框已開啟則補啟動輪詢。

---

## [Unreleased] - 2026-04-28

### 🐛 缺陷修復

- **Webview 日誌擷取遷移至 CDP 協定 — 根治 DevTools 來源歸屬錯亂**: 徹底解決了 webview 模式下所有主控台日誌在 DevTools 中均顯示來源為 `mcp-log-capture.js` 而無法定位真實呼叫位置的問題。
  - **根因**: 之前對 webview 採用 `executeJavaScript` 注入 Proxy 包裝 `console.*` 的方案，所有 `console.log` 實際呼叫發生在注入腳本的 Proxy `apply` 陷阱內部，Chromium 將此作為日誌來源歸因。
  - **方案**: 改為優先使用 `webContents.debugger.attach()` + CDP `Runtime.consoleAPICalled` 事件被動監聽。CDP 事件自帶正確的 `stackTrace.callFrames`，日誌來源 URL／行號／列號指向遊戲程式碼真實位置，無需任何頁面內注入。
  - **降級保護**: CDP debugger 附加失敗時（如使用者已開啟 DevTools 除錯遊戲），自動降級到原有注入方案，確保日誌採集不中斷。
  - **零破壞性**: 僅修改 `src/cdp-log-listener.ts` 一個檔案，外部介面 `getCdpLogs()` / `getCdpStatus()` / `detachCdpListener()` 簽名與行為完全不變。
  - MCP `get_runtime_logs` 工具回傳的 `url`/`line`/`column` 欄位現指向真實遊戲原始檔，日誌溯源能力顯著提升。

- **修復使用者腳本系統編輯／啟用按鈕無反應 (UserScript Edit/Enable Button Unresponsive Fix)**: 解決新建腳本後點擊「編輯」無反應、停用後無法再次啟用的問題。
  - **問題**: `@edit-script` 和 `@enable-script` 使用模板內聯 `Editor.Ipc.sendToMain` 回呼，Vue 模板編譯後箭頭函式邊界偵測失敗導致回呼未註冊；`disableScript`/`enableScript` 僅修改記憶體狀態，未同步 `mcp-scripts.json` profile，面板重載後狀態回退。
  - **方案**: 將 IPC 回呼邏輯提升為 `setup()` 內命名方法 `handleScriptEdit` / `handleScriptEnable`；新增 `script-set-enabled` IPC handler 同步 profile 持久化狀態；修復 `saveScriptEditor` 中 `.js` 副檔名雙重追加問題；`@name` 缺失時阻止儲存並提示使用者。

### 🧹 程式碼整理

- **移除 DevTools 頂部 Ignore List 提示橫幅 (Remove DevTools Ignore List Tip Banner)**: CDP 協定遷移已徹底解決日誌來源歸屬問題，該橫幅指引已失去實際作用，刪除以釋放縱向空間。

---


## [Unreleased] - 2026-04-20

### ✨ 新特性

- **支援複合類型屬性展示與互動最佳化 (Complex ValueType Properties Enhancement)**: 擴充了底層探針序列化能力與前端 Vue 渲染模板，現已全面支援在元件屬性列表（包括單體與陣列項）中原生展示並直接編輯 `cc.Vec2`、`cc.Vec3`、`cc.Size`、`cc.Rect` 以及 `cc.Color` 等繼承自 `ValueType` 的複合物件。同時針對元件引用（`cc.Component`）增加了跳轉到對應節點的快捷互動能力，徹底消除了此類屬性顯示為 `[不支援的類型]` 的資料盲區。
- **自訂元件腳本定位 (Custom Component Script Locator)**: 新增在屬性編輯器中直接點擊定位自訂元件繫結的 TS/JS 腳本檔案的能力，並自動過濾引擎內建元件的干擾。
- **節點完整資料直接列印 (Print Node Full Data)**: 在屬性編輯器的節點基礎屬性區域標頭，新增針對整個底層節點物件（Node）進行資料主控台直刷列印的專門功能，拋棄了容易報循環引用錯誤的序列化轉換，直接移交 DevTools 進行原生審查，徹底補全了部分自訂元件成員無法走訪顯示時的斷層。

### 🐛 缺陷修復

- **修復橫直螢幕狀態遺失導致重載恢復直螢幕的問題 (Landscape State Persistence Fix)**: 修復了編輯器重啟或面板重載後橫直螢幕 (`isLandscape`) 狀態遺失而恢復為預設直螢幕的問題，現已實作本地自動持久化歸檔。
- **修復節點樹深層級展開橫向捲動時選取狀態背景色截斷問題**: 修改了節點樹捲動容器的 CSS `overflow` 屬性，並在內部增加了一個 `min-width: 100%; width: max-content;` 的包裹層，確保無論是超長節點名稱還是由於極深巢狀導致的寬度溢出，其選取（藍條）與懸浮高亮背景色都能向右延展並完美覆蓋完整的橫向捲動區域。
- **修復節點選取器選取未同步節點觸發全域重載的問題**: 修復了由於使用者透過拾取器點中了剛剛動態實例化的節點，而在前端 Vue 樹結構快取中 `expandToNode` 未命中時，錯誤地觸發 `refreshGame()` 導致整個 WebView 遊戲檢視黑屏重啟的問題。改為平滑降級（直接透過底層探針抓取資料同步右側屬性面板）。

---

## [0.1.5] - 2026-04-09

### ✨ 新特性

- **MCP 操作除錯日誌模組 (MCP Operation Debug Logs)**: 在偏好設定面板新增了專門的 MCP 執行除錯日誌監控模組。該模組在後端基於 IPC 資料匯流排隱式攔截抓取來自 AI 用戶端的 JSON-RPC 請求與回傳，同時在前端配合採用了防卡頓的字串限長截斷和防崩潰容量流控策略（陣列雙峰限制），並提供了一鍵日誌複製功能。使得使用者能夠透過視覺化的面板直接即時洞察並除錯大語言模型在針對 Cocos 引擎通訊時是否產生了錯誤或幻覺呼叫。
- **MCP 多實例支援及動態連接埠定址 (Multi-Instance Support & Dynamic Port Allocation)**: 為解決同時執行多個 Cocos Creator 專案時發生的連接埠衝突 (`EADDRINUSE`) 這一阻礙痛點，重構了底層中控閘道，為 AI 開啟了能夠掌控多開平行宇宙的鑰匙。
  - **動態連接埠遞推注入**: 徹底解放硬編碼連接埠（預設 4456），當連接埠被佔用時實作無限自動累加探測直至鎖定可用連接埠。
  - **基於專案身分的交握協定 (Project Identity Handshake)**: 攔截並擴充底層探測的 Ping/Pong 心跳回執，向心跳回包中注入包括 `projectName` 與 `projectPath` 在內的專案特徵中繼資料，確保連接埠與對應編輯器實例 1v1 繫結。
  - **AI 動態路由系統與掃描截獲 (AI Dynamic Routing & Scanning)**: 當 AI 未明確目標時自動攔截並要求指定具體通訊連接埠；新增廣域連接埠掃描能力，同時實裝兩個重要的 MCP 路由工具：
    - `get_active_instances`: 主動探測並回傳目前執行中所有的 Cocos Creator 實例及其對應連接埠和名稱等身分資訊。
    - `set_active_instance`: 允許 AI 鎖定目標實例的通訊連接埠，保障 RPC 通令的定向送達。

### 🧹 程式碼整理

- **重構與清理 (Refactor & Cleanup)**
  - 刪除多實例驗證用測試死程式碼 `test-multi-instance.js`，保持程式碼庫整潔。
  - 為 `main.ts` 中的 `getBaseName` 補充標準的 JSDoc 註解。
  - 更新 README 特性說明和專案結構，補全多實例機制文件。

---

## [0.1.4] - 2026-04-08

### ✨ 新特性

- **最佳化 (Optimization)**: 重構了 WebView 環境下的執行期日誌底層攔截架構，使用 `Proxy` 特性降低直接重寫 `console` API 帶來的堆疊指標偏移問題。輔助 DevTools 黑盒 (Ignore List) 設定，實現完美的原生日誌溯源體驗。
- **日誌採集架構重構 — 遷移至 CDP 被動監聽與主動注入防禦 (Active CDP Log Listener)**: 徹底廢棄 console-hijacker 的 Monkey-Patching 方案，採用雙軌制混合模式零侵入式擷取引擎全量日誌。
  - 新增 `cdp-log-listener.ts` 主行程模組，針對原生預覽器開啟 CDP Native 監聽；對於特殊渲染建置的基於 Webview 架構，運用隱式 `Proxy` 和自底向上非同步策略擷取物件通道。
  - **全天候主動注入 (Eager Injection)**: 主行程守護常駐 1000ms 心跳掃描，不依賴 AI 互動被動喚醒，一旦偵測到遊戲視窗初始化，首影格啟動前即刻植入勾點，徹底終結早期的生命週期遺失錯誤。
  - 提升了佇列緩衝容災上限至 `1000` 條記錄，拓印超長錯誤邊界放寬到 `2000` 字元軟截斷保護。
  - 遊戲程式碼的 console.log/warn/error 和 cc.log/warn/error 不再被任何中間層破壞堆疊，DevTools 顯示真實檔案名稱和行號（不再顯示 VM497）。
  - `console-hijacker.ts` 保留為空殼 @deprecated 佔位函式。

---

## [0.1.3] - 2026-04-08

### ✨ 新特性

- **執行期日誌來源追蹤增強 (Runtime Log Source Tracking)**: 解決了預覽環境開發者工具主控台日誌均顯示為 VMxxx:N 虛擬路徑而無法定位原始呼叫位置的問題。透過在 console-hijacker 劫持層引入 Error.stack 堆疊擷取與影格解析機制，自動提取呼叫者的真實檔案名稱與行號，並注入到日誌訊息前綴及內部 RingBuffer 儲存的 source/rawStack 擴充欄位中。
  - 新增 `parseCallerSource()` 工具函式，支援 V8 引擎兩種標準堆疊影格格式解析
  - 日誌訊息自動注入 `[file:line]` 來源前綴，DevTools 中可直接辨識
  - MCP `get_runtime_logs` 工具回傳值擴充 `source`（結構化位置）和 `rawStack`（截斷堆疊）可選欄位
  - 向後相容，舊 schema 消費方不受影響

---

## [0.1.2] - 2026-04-08

### ✨ 新特性

- **MCP 增強：模擬物理互動視覺動效注入 (Simulate Input Visual Feedback)**: 為了解決大語言模型在使用 `simulate_input` 觸發場景點擊／長按／滑動互動時缺乏直覺視覺除錯回饋的痛點，創新性地運用透明掛載機制將基於 CSS3 原生 `animation` 驅動的動效容器注入到了遊戲渲染畫布之上層。現在，所有的跨越時空的模擬行為（單次的漣漪點擊、帶時效的圓環渲染、跟隨軌跡的漂移發光點）都會自動渲染呈現，並且能夠在完全不污染遊戲本身層疊上下文 (Stacking Context) 下實現「閱後即焚」的安全銷毀。

---

## [0.1.1] - 2026-04-05

### ✨ 新特性

- **實現屬性編輯器自動同步及防輸入衝突保護 (Inspector Auto-Refresh with Hover Guard)**: 為節點屬性面板引入 0.5 秒頻率的靜默增量同步重載策略。當節點在場景中隨遊戲主迴圈變化（如動畫、位移或剛體模擬）時，面板數值會精準追平即時狀態；且透過滑鼠懸空 `Hover` 偵測在使用者處於編輯互動意圖時掛起重新整理動作，徹底杜絕了資料重新整理對游標及未落庫輸入值的暴力覆蓋或打斷。
- **現代化元件屬性面板設計重構 (Modern Component Inspector UI)**: 將元件渲染的內嵌臨時樣式全面替換為遵循 `.inspector-card` 設計範式的 CSS Variable 體態體系，包含懸浮發光互動、漸層深色背景的 `asset-link`、以及更為緊湊整潔的層級表現，視覺更加統一和舒適。
- **現代化陣列專屬排版渲染 (Modern Array Layout UI)**: 設計分岔 DOM 約束，針對 `array` 類型的欄位啟用分離的換層下潛彈性版面配置結構（附帶斜體表頭及元素計數資訊），徹底解決原生單一橫軸排列對於多陣列成員產生的局促推擠和換行截斷亂象。
- **節點基礎屬性區風格統一 (Node Basics UI Modernization)**: 徹底消除了頂部節點基礎資料區（Position, Scale, Color）與元件屬性區之間的風格割裂，將基礎區完全接入 `.inspector-card` 和 `.component-header`，並使用全域通用 CSS 變數格式化輸入框。
- **屬性編輯器支援拉取核心元件原生列舉級聯下拉 (Enum Dropdown Support in Inspector)**: 完全重構並相容渲染繼承自 `cc.Component` 的列舉類型，將編輯器原有的單純數字化表單升級為基於 Web `<select>` 標籤建構的可讀性選項。並成功向下植入了超 40 種如 `Sprite.type`, `Label.horizontalAlign` 的下拉中繼資料。
- **節點屬性名稱實際欄位關聯一致化 (Align Node Properties)**: 徹底標準化了 Node Basics 面板屬性顯示的視覺元素名稱，將歷史以大寫首字母簡寫的佔位符如 Pos/Rot/Size 等全面替換為符合真實載體的 position/contentSize/width/height 小寫原生屬性命名規範；並且針對旋轉軸屬性特別植入了針對探針底層的特性嗅探邏輯，能夠在 `rotation` 與 `angle` 名稱間自適應切換，向使用者傳達最精準的環境繫結感知。
- **Global Info Categorization**: Enhanced the 'Cocos Environment' tab to support dynamically categorized global metrics with `<details>` accordions. Captures exhaustive context including Downloader settings, Dynamic Atlas parameters, 2D Physics metrics, and Collision system configurations.
- **Preview Resolution Options**: Added 32+ new comprehensive device resolution presets encompassing iOS/iPadOS flagships, standard Android phones, multi-form foldables, and tablets to support thorough UI boundary tests。

### 🐛 缺陷修復

- **動態圖集高效能檢視器升維重構 (High Performance Dynamic Atlas Viewer)**: 攻關由於巨幅緩衝紋理在 Electron 縮放時引發的重排（Reflow）效能瓶頸與原生 `zoom` 導致容器 Flex Box 越界捲軸塌陷問題。將傳統 DOM 自適應流改造為受控的二維中心拖曳視口結構 (2D Viewport) — 以 CSS transform 為軸驅動無限畫布的矩陣平移與無極滾輪縮放，並剝除外網格幽靈拖曳打斷，從而支援像平底鍋一樣順滑地拖著成千上萬像素的視訊記憶體級原始圖集檢視。
- **廢棄圖集屬性報錯清除及檢視增強 (Dynamic Atlas Fix & Debug UI)**: 徹底移除了因為 `minFrameSize` 在引擎升級後引起的日誌刷屏異常；在面板中對該廢棄欄位同步進行了降級補償提示。同時補全拓展了圖集相關的全域統計指標，並在工具列新增一鍵注入開啟／關閉動態圖集網格視覺化的除錯選項 (`showDebug`)，方便效能排查。
- **修復元件資料日誌匯出失效 (Print Component Data Fix)**: 修復了在未開啟全域日誌除錯變數 `__MCP_DEBUG__` 期間，點擊屬性面板中元件頭部的 🖨️（匯出／列印）按鈕無法向主控台輸送資訊的問題。已針對使用者顯式觸發的功能指令還原高優先級獨立列印邏輯。
- **修復預製體資源跳轉按鈕在靜態場景下失效的問題 (Static Prefab Asset Locator Fix)**
  - **問題**：在 v0.0.8 引入的 🎯 按鈕，遇到了巨大的執行期剝離阻礙：編輯器直接放置在場景內的靜態預製體實例，在預覽執行期間，其內部真正的 `uuid` 與 `_prefab.asset` 引用均被引擎為了記憶體考慮壓縮剔除了，導致底層探針無法取得。
  - **方案**：在面板前端通訊層引進「橋接回退提取機制 (Editor Fallback)」：一旦查明 WebView 無法提供合法預製體 uuid，即刻向編輯器傳送 `scene:query-node` 讀取未閹割的編輯態 JSON Dump 結構資料。並內建了一套高防禦性的遞迴解析器解開所有序列化包裹屏障，精準提取深埋在 `v.prefab` 內原始的 uuid，讓跳轉功能重煥生機並且覆蓋 100% 全場景樹實例。

- **模板閉合缺失修復 (Template Tag Fix)**: 修復了重構期間由於替換失誤導致的 HTML 標籤未閉合產生的 Vue 編譯器警告。
- **修復面板陣列列表寬度溢出 (Array List Overflow Fix)**: 修復了屬性檢查器中，陣列型屬性（如 Sprite 的 materials 列表）因為缺失盒模型導致整體向外撐開，使得名稱長文字資源被截斷失效並且遮蓋壓扁外部靠右定位按鈕或顯示異常的問題。

## [0.1.0] - 2026-04-04

### ✨ 新特性

- **增加多渠道 MCP 自動設定支援 (Multi-channel MCP configuration support)**
  - 面板新增支援一鍵識別並設定 Claude Desktop、Windsurf、Zed、VS Code (Cline / Roo Code)、Trae / Trae CN、Cherry Studio 等主流代理宿主環境。

- **MCP 基礎資源與效能分析加強**
  - 接入 `@modelcontextprotocol/sdk` 中的 `resources` 介面，暴露出 `scene://hierarchy` 的資料來源。
  - 引入 `prompts` 支援，定義了 `cocos-api-24x` 防幻覺提示詞。
  - 新增工具 `get_runtime_stats` 以配合效能面板監測目前遊戲的影格率、渲染耗時和並行的 DrawCall。

### 🐛 缺陷修復

- **修復高階版 Electron 引起的 IPC 複製崩潰與探針初始化掛起假死 (IPC Structured Clone Exception Fix)**
  - **問題**：新版 Electron 的 IPC `sendToHost` 強制基於安全物件結構化複製 (`structuredClone`)，在收到探針上傳的不純潔物件（包含函式閉包或原生引用，如 `cc.assetManager.downloader` 等全域屬性）時，在執行期間直接引發例外被阻斷。致使初始化後續輪詢邏輯完全腰斬，只有在逾時告警後 `Fallback` 退化機制登場才能拉取到場景樹。
  - **方案**：改由 Webview 直接透過安全的 `JSON.stringify` 在沙箱內側字串化抹掉函式，主行程接收後按需 `JSON.parse` 還原。

- **修復部分魔改高版本 Electron 下 `remote` 未定義導致的白屏崩潰 (Electron 14+ remote polyfill/fallback)**
  - **問題**：在部分已經將引擎內建 Electron 升級到 v14 以上（如 16.5.0 原生去除了 remote 模組）的環境下，對 `electron.remote` 的解構直接導致 DevTools 初始化異常阻塞甚至面板渲染致命白屏崩潰。
  - **方案**：採用 `try-catch` 包裹下沉的安全取得邏輯，自動判斷並回落至 `@electron/remote`，同時增加內部深層級方法如提取 `BrowserView` 階段的安全非空攔截。

---

## [0.0.9] - 2026-04-02

### ✨ 新特性

- **暴露節點樹走訪能力 (Expose Node Tree API)**
- **原生螢幕座標系互動劫持 (simulate_input 強化)**：廢棄了之前強繫結具體元件發號施令的落後行為（盲人摸象），完全重構了 `simulateInput` 模組，透過 Web 相機的逆向投影擷取，以真正的全域 DOM 級 `MouseEvent` 對 GameCanvas 發起多態互動（相容任意 X/Y 點擊、長時間按壓、滑動擦除等複雜使用者實體行為），使 AI 模型獲得更接近常人的遊戲遊玩體感。
- **取得遊戲執行期日誌 (get_runtime_logs)**：為 AI 大模型增加探測遊戲執行期間所拋出的錯誤日誌和業務日誌的功能 (`capture engine cc.error and window.console`)。為預防記憶體溢出及上下文長度爆炸，探針攔截底層採用 RingBuffer 限流（最高快取 500 條），且 IPC 透傳層強控制單次提取上限不得超過 100 條。
- **取得節點樹 (get_node_tree)**：新增 MCP 工具，允許 AI Agent 主動下發取得全域節點樹指令，透過 `depth` 入參實行伺服器端剪裁，安全暴露巨集場景結構而不撐爆大語言模型上下文。

- **MCP 架構化與巨無霸模組重構 (MCP Architectural Refactoring)**
  - 棄用臃腫的 `main.ts` 與 `if-else` 分支，拆解並引入 `TOOL_IPC_MAP` 字典路由系統 (`ipc-router.ts`)。
  - 為底層向外掛面板的分發引入了原子化的延時熔斷機制（Promise 帶 3s 逾時拋出），一舉根治 WebView 無回應導致的 AI 用戶端死結當機。
  - 將 460 餘行的 `crawler.ts` 前端探針檔案重構解耦，抽離探針與序列化模組。

- **AI 節點全週期操控閉環 (AI Advanced Control Capabilities)**
  - **原子預檢沙箱**：在 WebView JavaScript 執行層面包裹由 `findNodeByUuid` 建構的有效性安全預檢，阻攔懸空指標。
  - 新增深度觀測功能：探測節點包圍盒座標 (`worldPolygon`) 及互動性 (`interactable`)。
  - 暴露節點操控工具：`get_node_detail`, `update_node_property`, `get_memory_ranking`, `simulate_input`，實現了從讀取、診斷、修改到互動模擬的全圖景能力。

- **MCP 接入第三階段 (MCP Integration Stage 3)**
  - **AI 視覺檢查支援**：在主行程級橫向拓展 MCP 截圖能力的支援，讓 AI 能夠獲得遊戲介面的視覺截圖供排版核對與版面配置驗證。
  - 主行程靜默定址 WebContents 進行網路通訊並處理圖像 Base64 編碼，無需任何面板層的 UI 大動干戈。

- **MCP 接入第二階段 (MCP Integration Stage 2)**
  - **JSON-RPC 唯讀探針**：增加基於 JSON-RPC 規範的節點讀取操作，為 AI 開啟唯讀探針視鏡並防幻覺泛化。
  - 最佳化底層探針序列化管線，部署專為大語言模型打造的精簡字典提煉介面。

- **MCP 接入第一階段 (MCP Integration Stage 1)**
  - 架構更新：增加了依賴建立於 `4456` 連接埠連線的 MCP-Inspector WebSocket 通訊橋。
  - 新增 `mcp-client` 作為純 Node 探針用戶端，負責和中控建立雙向驗證閉環。

- **MCP 接入標準升級與自動化掛載 (MCP Protocol & Auto Config)**
  - 引進原生 `@modelcontextprotocol/sdk`，對 `mcp-client` 進行標準 Stdio Server 化重構。
  - 在偏好設定介面新增【AI 伴侶整合】欄位，實現了進階的視覺化用戶端管理設定系統，摒棄了一鍵盲注黑盒。
  - 支援了自動掃描偵測多宿主 AI 環境（如 Cline / Claude Desktop），採用狀態指示燈並在可摺疊的【Manual Configuration】中向所有級別人群直白展示欲掛載的 JSON 結構並支援一鍵 Copy。
  - **互動體驗 (UI Fixes):** 全量替換了設定介面的硬編碼英文至中文本土化顯示，並加入進階 `Toast` 防重點擊延時器（消隱掛載日誌）。

- **支援全域 UI 縮放與設定面板 (Global UI Scaling and Settings Panel)**
  - 在右側分頁欄增加了專屬的「設定 (⚙️)」入口。
  - 透過操作 `#app` DOM 容器級的獨立 CSS `zoom` 取代全域 `webFrame` 倍率，防範了縮放對其他編輯器面板的跨界污染。
  - 透過注入基於除法 `uiScale` 基數的拖曳像素對沖，修復了因 zoom 引發的側邊手柄原生座標斷軸偏移問題。

- **全域基礎字級適配 (Base Font Size System)**
  - 新增獨立的基礎字級系統，採用 CSS Variables 加 `calc()` 接管絕大部分面板內文字字級。
  - 有效分離於 UI Zoom 機制，支援持久化的區域化字級獨立調節，解決了字型在小螢幕下依然過大的痛點。
  - 精簡了效能面板中的中英混雜註解後綴（如 `(Tick)`，`(TOP)`），將孤立的硬編碼字級全數重構並推入 `calc(var(--base-font-size))` 公式樹。
  - 在資源排行的頭部拓展並新增了底層所有探針採集的 `totalMemory` 彙聚值，便於在巨集觀上把控整體記憶體負荷。

- **檢查器專屬排版選項 (Inspector Layout Toggle)**
  - 偏好設定中增加「檢查器排布方向」控制，支援「橫向並排」與「縱向並排」。
  - 將節點樹和檢查器的固定水平排布解鎖，增加了垂直方向拖曳控制 `nodeTreePanelHeight` 及專屬手柄樣式。
  - 使用者偏好的排版將即時存入 localStorage 並在熱重載時平滑恢復。

- **渲染診斷面板響應式適應 (Render Debugger Responsive UI)**
  - 棄用固定的按百分比硬性切割 `width` 方案。
  - 引入原生 Flexbox 的 `flex-wrap: wrap` 以及 `flex-basis`/`min-width` 折行響應策略。
  - 極窄視窗下，診斷三欄將優雅折斷為上下平鋪的三重堆疊層級，防範文字重疊失真。
  - 全面精簡渲染面板的說明：剔除括號內冗餘的英文釋義，將「前進一步」收縮為純極簡的圖示控制。

### 🐛 缺陷修復

- **修復拾取器無法過濾零縮放節點問題 (Picker Scale=0 Filtration Fix)**
  - **問題**：在原射線命中演算法中僅偵測了 `active` 和 `opacity`，未跳過物理外顯尺寸被壓成 0 甚至由於 `scaleX/scaleY=0` 退化為偽影的節點，導致滑鼠懸停經常死結擷取隱身子代而脫靶。
  - **方案**：增加在深搜走訪前置期使用容錯運算直接剪枝 `scale === 0` 或 `scaleX/scaleY === 0` 的判斷樹，免於注入後置的幾何矩陣 `NaN` 越界逆推運算。

- **修復 UI 縮放與面板寬邊界變動時開發者工具檢視未同步裁切對齊問題 (BrowserView Out-of-Sync Fix)**
  - **問題**：原生脫離 DOM 的 BrowserView 沒有主動響應 CSS `zoom` 和窗體寬窄拖拉的機制；且在 Chromium 59 舊核心下，帶有 `zoom` 屬性的容器呼叫 `getBoundingClientRect()` 會回傳被虛假拉伸放大的不標準座標，導致包圍盒投影不僅沒有收縮對齊，反而向外越界漂移穿模。
  - **方案**：引入 `rightPanelWidth` 偵聽繫結，以及 `setTimeout(20ms)` 的脫管空窗補償；並在最終包圍盒校準環節廢除錨點求差法，直接將回傳的 `rect` 屬性執行 `* uiScale` 重組為純粹的絕對物理螢幕像素軸。

- **修復 Vue Shadow DOM 下的 IPC 呼叫失效與逾時崩潰 (IPC Shadow DOM Fix)**
  - **問題**：`get_selected_node` 時面板上的 `document.querySelector('#game-view')` 無法突破 Vue 在外掛面板建立的隔離樹，並因為同步拋回錯誤導致 `Editor.Ipc.sendToPanel` 漏接 Promise `catch` 而出現 `ETIMEOUT` 事件死迴圈。
  - **方案**：使用原生的 `this.shadowRoot.querySelector` 強行擊穿隔離直接撈取底層活躍 Webview，同時在周邊使用嚴密的 `try-catch` 防止同步呼叫漏斗崩潰。

- **修復極窄面板下解析度選擇框不可讀 (Toolbar Responsive Wrap)**
  - **問題**：操作列固定 `height: 35px` + `overflow: hidden`，極窄時解析度 `<select>` 被壓扁到 0px
  - **方案**：`min-height` + `flex-wrap: wrap` 自動折行 + `min-width: 120px` 保護 + CSS `order` 重排窄模式元素版面配置

- **修復節點屬性提取短路導致縮放置零失效及引擎縮放適配問題 (Inspector Scale Panel Nullification Fix)**
  - **問題**：原先用於安全回退的 `scaleX || 1` 在遇到合法的 `0` 值時引發 JS 短路錯誤，導致縮小到 0 的節點在面板錯誤展示為 1。同時未適配部分引擎版本的 `Vec3` 類型 `scale` 屬性導致直接寫入 `scaleX` 無效。
  - **方案**：改用精確的 `!== undefined` 取代 `||` 判斷，修復了包括座標、寬高、旋轉及縮放等全面數值的 Falsy 截斷漏洞。並在探針寫入側攔截 `scaleX/scaleY` 的單軸事件，當偵測到純物件形式的 `scale` 存在時代理重組為整體指派觸發 Setter，無縫向下相容引擎縮放核心邏輯。

- **修復 NodeInspector 模板閉合標籤缺失 (Fix Missing End Tag in NodeInspector Template)**
  - **問題**：`NodeInspector` 元件的 `v-for` 迴圈容器 `<div class="comp-section">` 缺少 `</div>` 閉合標籤，導致 Vue 模板編譯器報出 `Element is missing end tag` 警告
  - **方案**：在 comp-body 閉合標籤後補充遺漏的 `</div>` 閉合標籤

---

## [0.0.8] - 2026-04-02

### ✨ 新特性

- **緊湊型圖示工具列 (Compact Icon-Only Toolbar)**
  - 移除工具列按鈕文字標籤，統一為 `26x26` 純圖示矩陣
  - 透過 HTML5 原生 `title` 屬性提供懸浮提示，支援引擎狀態感知的動態提示文案（如 "▶️ 恢復播放"）
  - 釋放大量橫向空間，極窄面板下也不變形

- **全域除錯日誌開關 (Debug Log Toggle)**
  - 新增 `src/probe/logger.ts` 統一代理日誌，廢棄各模組散亂的 `isDebug` 判斷
  - 基於 `window.__MCP_DEBUG__` 門禁，預設靜默所有探針日誌
  - 非致命警告自動降級，主控台 100% 留給遊戲業務

- **包圍盒渲染重構 (Bounding Box Overhaul)**
  - 棄用不穩定的 `getWorldMatrix` 提取法，改用 `convertToWorldSpaceAR` + 錨點逆推產生 4 角多邊形
  - 零寬高節點自動降級為十字準星標記
  - 完美處理父級巢狀旋轉、傾斜等複雜變換

- **Scene 節點唯讀保護 (Scene Node Readonly Shield)**
  - 探針前置攔截 `cc.Scene`，屬性面板展示「[場景] 不可直接編輯」佔位 UI
  - 根治 `active is not defined in the Scene` 報錯

- **預製體資源定位器 (Prefab Asset Locator 🎯)**
  - 掛載預製體的節點頭部新增 `🎯` 按鈕，一鍵跳轉至編輯器資源管理員定位 `.prefab` 檔案

- **節點樹空白取消選取 (Blank Area Deselection)**
  - 點擊節點樹空白區域即可清除選取，連動屬性面板歸零 + 高亮退場

### 🐛 缺陷修復

- **修復多攝影機 CullingMask 走訪斷層 (CullingMask Traversal Fix)**
  - **問題**：UI 相機只渲染特定分組時，父節點（如 Canvas）不滿足遮罩會導致整棵子樹被剪枝
  - **方案**：取消前置攔截，引入 `parentValidated` 遞迴基因繼承；`default` 分組子節點允許繼承父級的相機放行特權
  - 新增互動元件白名單：`Button` / `ScrollView` / `BlockInputEvents` 等
  - 剔除排版元件：`Widget` / `TiledObjectGroup`

- **修復視口映射偏置導致的選取脫靶 (Dual-Scale Offset Fix)**
  - **問題**：`camera.getScreenToWorldPoint` 實際需要設計解析度座標而非螢幕座標，導致拾取區域整體下移
  - **方案**：剝離黑邊偏移和全域縮放，提取純淨的 `BaseWorldPos` 後餵給攝影機逆投影

- **修復高亮引擎跨相機對齊 (Highlighter Cross-Camera Alignment)**
  - 子相機角點轉交 `InspectorCamera` 時追加跨域逆投影校準

- **修復熱重載後高亮相機斷鏈 (Hot-Reload Camera Reuse Fix)**
  - **問題**：節點複用分支遺漏了 `__mcpInspectorCamera` 繫結，導致包圍盒座標偏至螢幕外
  - **方案**：複用分支強制執行 `camNode.getComponent(cc.Camera)` 閉環繫結

- **修復背景切回黑屏 (Background Preview Black Screen Fix)**
  - **問題**：面板背景時 Webview 尺寸為 0x0，強行重新整理導致黑屏
  - **方案**：`clientWidth/Height === 0` 前置攔截 + `pendingRefresh` 掛起標記 + `ResizeObserver` 切回自動恢復

- **修復橫螢幕捲軸復發 (Landscape Scrollbar Fix)**
  - **問題**：橫螢幕寬高互換後（如 750x1334 → 1334x750），Cocos 模板容器絕對寬度溢出
  - **方案**：`preload.ts` + `useGameView.ts` 雙層 CSS 注入，全容器 `width/height: 100%` + `max-width/max-height: 100vw/100vh` + `*::-webkit-scrollbar` 全域隱藏

---

## [0.0.7] - 2026-04-01

### ✨ 新特性

- **探針架構模組化拆分 (Probe Architecture Decoupling)**
  - 將 1700+ 行的單檔案 `probe.ts` 拆分為 7 個高內聚子模組：
    `index.ts` / `crawler.ts` / `highlighter.ts` / `profiler.ts` / `memory.ts` / `render-debugger.ts` / `picker.ts`

- **ESBuild 整合 (Fast-Bundler Integration)**
  - 引入 `esbuild` 將探針子模組打包為單一 IIFE 閉包 (`dist/probe.js`)
  - `npm run build` 同時執行 tsc + esbuild，`preload.ts` 呼叫方式不變

### 🐛 缺陷修復

- **修復 IPC 遞迴死迴圈 (IPC Bouncing Loop Fix)**
  - **問題**：面板選取節點 → `setSelectionTarget` → 探針反彈 `sendNodeSelected` → 面板再次展開 → 無限迴圈
  - **方案**：嚴格單向資料流，移除 `setSelectionTarget` 接收端的反彈回饋；僅物理拾取器觸發上行廣播

- **修復多攝影機 + Fit 縮放下的拾取偏移 (Multi-Camera Viewport Fix)**
  - **問題**：`camera.getScreenToWorldPoint` 未計入 Viewport 縮放與黑邊裁剪
  - **方案**：透過 `cc.view.getViewportRect()` + `getScale()` 提取物理算子，降維到純淨 `BaseWorldPos` 後餵給攝影機

---

## [0.0.6] - 2026-03-31

### ✨ 新特性

- **全景節點屬性擴充 (Node Transform Properties Completion)**
  - 新增 `Anchor`（錨點）、`Color`（顏色）、`Opacity`（透明度）、`Skew`（傾斜度）、`Group`（渲染分層）編輯支援
  - `Color` 支援 Hex ↔ `cc.Color` 安全互譯；`Group` 自動提取 `cc.game.groupList` 產生下拉框

- **元件資料 JSON 匯出 (Component Data JSON Export)**
  - 元件頭部新增 🖨️ 列印按鈕
  - 客製 `replacer` 代理攔截 `cc.Node` / `cc.Asset` 循環引用，降維為 `[ cc.Node: path/to/name ]`
  - `WeakSet` 防環路 + 已銷毀實例自動標記 `(Destroyed)`

- **可拖曳排序分頁 (Draggable Data-Driven Tabs)**
  - Vue `v-for` 資料驅動 + HTML5 原生拖放 API + 藍色插入指示器
  - 排序結果持久化至 `localStorage`，新增分頁自動追加相容

- **橫向雙欄版面配置 (Horizontal Split Pane)**
  - 節點樹／屬性面板並排展示，中縫可拖曳分割線
  - 基於 `deltaX` 增量追蹤的亞像素級平滑拖曳 + `150px` 最小寬度鉗制 + 寬度持久化

- **IPC 降級容錯自毀 (Fallback Toast Auto-Dismiss)**
  - 降級輪詢模式的浮窗警告 2 秒後自動消失

- **節點高亮系統 (Node Highlight Overlay System)**
  - 懸停藍框 + 選取橙框雙軌獨立圖層
  - 使用 `convertToWorldSpaceAR` 防矩陣 NaN 崩潰
  - 雙管線 (`__mcp_hover_overlay__` / `__mcp_select_overlay__`) 自動嗅探最頂層攝影機分組，保證置頂顯示

- **螢幕節點拾取器 (Preview Node Picker)**
  - 面積權重候選池演算法，穿透全螢幕遮罩層（ClickGuard / Mask）
  - `BaseWorldPos` 清洗 + `_hitTest(worldPos)` / `convertToNodeSpaceAR` 雙路降級
  - DOM 追蹤準星輔助校準 + `expandToNode(uuid)` 雙通道同步 + 選取框駐守

### 🐛 缺陷修復

- **修復 Picker 全境裝置射線脫靶 (Ultimate Picker Raycast Offset Fix)**
  - 修正 `_hitTest(screenPt)` → `_hitTest(worldPos)` 參數錯誤，剔除瀏覽器黑邊

- **修復啟動時 `stashScene` 崩潰 (Startup Probe Crash Recovery)**
  - 將搶跑嗅探封裝至 `initializePreviewEnvironment` 沙箱
  - 以 `query-scene-active` IPC 回呼為唯一放行條件 + 防抖鎖

- **修復雙資料來源節點樹閃爍 (Dual-Source Tree Flickering Fix)**
  - 以 `lastTreeUpdate` 時間戳記為活躍基準，阻斷降級輪詢與探針心跳的衝突

- **修復重新整理按鈕無回應 (Refresh Button Freeze Fix)**
  - 點擊即刻清零 `globalState.nodeTree = null`，引擎未啟用時輸出終端機警告

- **修復靜音穿透失效 (Engine-Level Audio Gate Injection)**
  - 透過 `executeMacro` 直降引擎層 `cc.audioEngine.setMusicVolume(0)`
  - 繫結至 `dom-ready` 生命週期，跨場景持久靜音

- **修復屬性修改報錯 (`updateNodeProperty` Fix)**
  - 移除前端拼接 JS 的義大利麵條式程式碼
  - 探針層原生建構 `updateNodeProperty` 方法，含 `compIndex` 定址 + `updateAlignment` 版面配置重新整理

- **修復多實例連接埠串台 (Multi-Instance Port Alignment)**
  - 逆向提取引擎 `_previewPort` 私有變數 + `probeAlivePort` 10 次遞增重試

---

## [0.0.5] - 2026-03-30

### ✨ 新特性

- **渲染合批斷流診斷器 (Render Batch Debugger)**
  - AOP 劫持 `RenderComponent._checkBatch`，零 `console` 污染
  - Hash 三元組 (肇事者+受害者+原因) 聚合去重 + 觸發次數徽章
  - `[📌]` 按鈕跨面板跳轉至肇事節點

- **影格快照三欄分析 (Frame Debugger)**
  - 左欄：`DrawCall` → `RenderCommand` 多級指令樹 + 元件類型圖示
  - 中欄：離屏單步重繪，劫持 `device.draw` + 100ms 防抖，逐步重現渲染過程
  - 右欄：`BlendSrc/BlendDst` 列舉直譯 + 索引總計 + 材質 Hash + `[📌]` 逆向定位

- **記憶體資源反向導航 (Asset Manager Quick Locator 🎯)**
  - 記憶體排行榜 + Bundle 分類列表旁新增 `🎯` 定位按鈕
  - 內建前綴攔截矩陣，自動屏蔽 `default-` / `preview-` 等引擎內建資源
  - 高頻點擊 Debounce 節流

- **屬性檢查器引用追蹤 (Inspector Deep Navigation)**
  - `node_ref` 點擊 → 節點樹展開聚焦；`asset_ref` 點擊 → 編輯器資源管理員定位
  - 突破 `Array` 屬性的扁平化渲染，逐個提取實體類型並產生專屬色板 + 定位錨點

- **節點樹搜尋最佳化 (Node Tree Search Optimization)**
  - 嚴格路徑過濾：僅展示命中節點 + 直系祖先，隱藏無關分支
  - 元件類別名稱穿透搜尋時，祖先節點不做名稱高亮，避免誤導

### 🐛 缺陷修復

- **修復快照資料 Vue 解析崩潰** — `commands` 移入 `drawCalls[i]` 後舊路徑 `length` 越界，改用 `reduce` 安全聚合
- **重構斷批層級截斷演算法** — AOP 攔截 `batcher._flush` 族方法 + `.shift()` 逐次出庫消費，實現 DrawCall ↔ 元件 1:1 映射
- **修復 Blend 混合參數遺失** — 補充 `srcBlendFactor` 降級回退 + WebGL 列舉常數字典直譯
- **修復獨立視窗啟動死結** — 棄用 `tryAutoConnect` 的 IPC 相依，改用 `localhost` 網路心跳輪詢
- **修復多分頁切換 DevTools 殘留** — 內嵌模式用 `ResizeObserver` 探測隱藏；獨立模式用 `win.hide()/show()` 保持上下文
- **修復空場景 `stashScene` 崩潰** — `isEditorSceneActive` 為唯一真相源 + `about:blank` 剝離 + `scene-status-changed` 自癒

---

## [0.0.4] - 2026-03-29

### ✨ 新特性

- **記憶體剖析器 (Memory Profiler)**
  - 低頻(1000ms)獨立採集通道，與 FPS 探測隔離
  - 按 `Bundle` 分倉聚合 + 極值狀態機（Min/Max 持久追蹤）+ 趨勢箭頭 ↑↓

- **資源深層解混淆 (Deep Asset Deobfuscation)**
  - `SpriteFrame` → `Texture2D` 所有權反向溯源：`[Tex] icon_newgift`
  - 終極手段：`Editor.assetdb.remote.uuidToUrl()` 跨界解碼 + `uuidNameCache` 防重複查詢

### 🐛 缺陷修復

- **修復內建 Bundle `internal` 導致的面板崩潰** — 頂鏈空洞防禦填滿

---

## [0.0.3] - 2026-03-29

### ✨ 新特性

- **節點樹搜尋增強 (Node Tree Search Evolution)**
  - 多關鍵字 AND 邏輯（空格分詞）
  - 元件類別名稱穿透搜尋（如輸入 `Animation` 定位掛載該元件的節點）
  - 命中元件自動標註灰色副文字 `(cc.Animation)`

- **右側面板響應式適配** — 極窄寬度時分頁自動切為純圖示模式，元件屬性框柔性收縮不溢出

- **全域設定持久化擴容**
  - 面板分割線寬度拖曳即存 + Clamp 鉗制防越界
  - FPS／靜音狀態自動存檔，引擎重交握時逆注覆寫

- **原生級音訊靜音** — Chromium Webview 原生靜音 + `dom-ready` 狀態保持

### 🐛 缺陷修復

- **修復拖曳分割線漂移** — 用 `deltaX` 增量替代全域絕對偏移減法
- **修復 `cc.Node.rotation` 廢棄警告** — 自動偵測 `angle` 屬性存在性，使用 `-angle` 倒置映射

### 🧹 程式碼整理

- 清除探針／橋接／IPC／面板中的除錯日誌和 `postToConsole` 刷屏通訊
- 移除歷史重構遺留的冗長註解段落

---

## [0.0.2] - 2026-03-28

### ✨ 新特性

- **面板窄檢視響應式重構** — 工具列極窄時自動切為純圖示模式 + Flex Shrink 防溢出
- **空場景安全攔截與自癒** — 惰性載入 + 🎬 引導遮罩 + IPC `scene:query-hierarchy` 輪詢偵測就緒
- **全域資源引用解析** — `cc.Asset` 衍生類別（骨骼／紋理／音訊）統一識別展示
- **Spine 列舉下拉框** — 自動提取 `getRuntimeData()` 的 animations/skins 列表，`<input>` 升級為 `<select>`
- **使用者偏好持久化** — 解析度、FPS 面板狀態存入 `Editor.Profile` 專案級設定
- **純執行期屬性注入** — 繞過編輯器序列化管線，直接操作記憶體實例，消滅「是否儲存」彈窗
- **元件 enabled 開關** — 所有元件統一核取方塊，執行期控制啟停
- **引擎暫停／單步控制** — 先 `pause()` 再推影格 + `isPaused()` 心跳雙向同步

### 🐛 缺陷修復

- **修復 Widget 修改無回應** — 變更後自動呼叫 `updateAlignment()` 觸發排版重新整理
- **修復面板切回動畫抖動** — `ResizeObserver` 防零短路 + 移除 `transition: all`
- **修復重新整理後暫停狀態殘留** — `refreshGame()` 時同步重設 `isGamePaused = false`

---

## [0.0.1] - 2026-03-27

### ✨ 新特性

- **執行期節點樹** — 預載入爬蟲 JSON 序列化推送 + 深層級染色 + 搜尋高亮 + 祖先摺疊記憶
- **節點屬性審查器** — `__props__` / `__attrs__` 精準映射 + `string`/`number`/`boolean` 雙端編輯 + 內建 Debug 浮窗
- **BrowserView 架構** — 棄用 `<webview>` 掛載 DevTools，改用 Electron 原生 `BrowserView` 解決 `about:blank` 死結
- **檢視佔位引擎** — `resize` + `getBoundingClientRect()` 即時同步 BrowserView 尺寸

### 🐛 缺陷修復

- **修復 DevTools 初始化黑屏** — 切至 `BrowserView` 後 CDP 連線正常
- **修復 `cc.Scene.active` 刷屏警告** — 雙重預檢防禦，Scene 物件直接短路回傳標識位
- **修復預覽區捲軸** — `Math.floor()` 亞像素取整 + 多層 `overflow: hidden` + `insertCSS` 跨域樣式注入

---

## [0.0.1-alpha] - 2026-03-26

### ✨ 早期探索

- 測試單欄到雙欄的 UI 改造
- Vue 3 引入 20ms 微秒級輪詢池擷取 Webview ID
- 撰寫 `preload.ts` 建立 IPC 通訊橋

### 🐞 遺留問題

- DevTools 會渲染出沒有 DOM Tree 的死實例（後續版本已攻克）
