# MCP Inspector Bridge

> 專為 **Cocos Creator 2.4.x** 打造的現代化執行期節點審查與 DevTools 橋接外掛。

基於 Vue 3 + Electron BrowserView 架構，提供雙分欄沉浸式除錯體驗：左側遊戲預覽、右側節點樹／屬性檢查／DevTools／效能分析，徹底解決原版內嵌 Chromium DevTools 的掛起死結問題。

---

## 🚀 快速開始

### 環境需求

- Cocos Creator **2.4.x** （廣泛相容官方原版以及魔改升級至 Electron 14+ 的特殊高版本環境）
- Node.js ≥ 14

### 安裝

將本專案複製或拷貝到 Cocos Creator 的外掛目錄中：

```bash
# 全域外掛目錄
~/.CocosCreator/packages/mcp-inspector-bridge/

# 或專案級外掛目錄
your-project/packages/mcp-inspector-bridge/
```

### 建置

```bash
# 安裝相依套件（包含 esbuild）
npm install

# 編譯 TypeScript + 打包探針模組與 MCP 用戶端
npm run build
```

### 使用

1. 在 Cocos Creator 中開啟任意場景
2. 選單列 → **MCP 橋接器** → **開啟執行時面板**
3. 點擊 **預覽執行** 按鈕，外掛面板將自動擷取遊戲預覽並載入節點樹

---

## ✨ 核心特性

### 🖥️ 雙分欄工作流

採用 Vue 3 建構主面板，左側 Webview 渲染遊戲視口，右側整合多功能除錯分頁，實現「邊玩邊審」的沉浸式體驗。

### ⚡ 執行期探針與節點樹

基於預載入腳本 (`preload.ts`) 無侵入注入探針至遊戲執行期，即時截獲完整節點樹結構。

- **多關鍵字穿透搜尋**：支援空格分詞的 AND 邏輯比對，可穿透至元件類別名稱層級搜尋（如輸入 `Animation` 定位所有掛載該元件的節點）
- **嚴格路徑過濾**：搜尋結果僅展示命中節點及其直系祖先，自動隱藏無關分支
- **空白區域取消選取**：點擊空白即可清除所有焦點，連動屬性面板歸零與高亮退場

### 🎯 節點高亮與螢幕拾取

- **包圍盒高亮**：滑鼠懸停／選取節點時，遊戲畫面即時渲染精準的貼邊多邊形輪廓，零寬高節點自動降級為十字準星
- **螢幕拾取器**：直接在遊戲畫面中點擊選取節點，基於多攝影機陣列掃描 + CullingMask 分組繼承 + 面積權重透層演算法，完美適配多鏡頭、多分組、Fit 縮放等複雜場景
- **拾取即定位**：選取後自動切回節點樹並展開祖先、高亮平滑捲動置中；執行期動態建立的節點會在節點樹重新整理後自動補定位，搜尋過濾狀態下自動清空搜尋確保目標可見

### 🤖 AI MCP 整合橋 (Multi-Instance Ready)

為 LLM (大模型如 Claude/Cursor) 提供雙端通訊與跨行程的遊戲引擎互動視界。
- **多實例動態定址 (Multi-Instance Support)**：內建 `EADDRINUSE` 衝突遞增機制，支援同時開啟多個編輯器實例，實現不同專案連接埠的自動隔離（預設 4456）。
- **基於專案身分的交握協定**：心跳回執注入 `projectName` 與 `projectPath`，允許 AI 快速識別目標平行宇宙。
- **多端全平台自動設定**：支援向 22 款主流 AI 用戶端（如 Claude Desktop、Cursor 等）進行自動探測與免配橋接。
- **MCP 路由工具擴充**：提供 `get_active_instances` 掃描活躍連接埠、`set_active_instance` 繫結指定專案連接埠、以及 `refresh_preview` 主動重新整理遊戲預覽視窗。
- **環境安全異常零漏截獲 (Eager Log Capture)**：針對 Webview 預覽採用 CDP `Runtime.consoleAPICalled` 零注入被動監聽（非侵入式，完美保留 DevTools 來源歸屬）；針對 BrowserView 採用原生 `console-message` 事件。雙重防禦配合每秒背景激進式探測計時器，在遊戲初始化第一影格即接管日誌，徹底杜絕早期生命週期錯誤遺失。CDP 不可用時自動降級至注入方案。
- **超保真渲染驗證實況圖**：直接為大語言模型一鍵注入執行期截圖，打破次元壁。
- **視覺化 MCP 通訊降維打擊 (Debug Console)**：在偏好設定面板內建專屬通訊日誌流，即時抓取前後端請求細節與回傳結構；更具備極致的資料防爆護城河（自動截斷長字串與雙峰隊首淘汰流控機制），輕鬆排查大語言模型幻覺與傳輸封包遺失。

### 🔍 屬性檢查器

**遵循現代化卡片化 UI 設計規範 (Modern Card-based UI)**，選取節點後即時展示結構清晰、分欄合理的元件屬性庫：

- **雙向屬性同步與編輯**：`number` / `string` / `boolean` 以及現代化多列下潛渲染的 `array`、`Anchor`、`Color`、`Opacity`、`Group` 等全景屬性雙向即時更新；`string` 屬性支援多行文字編輯 (textarea 替代 input，Enter 鍵插入換行)；並且內建 0.5 秒高頻屬性輪詢掛載滑鼠與焦點雙重意圖攔截保護，在節點產生自動動畫、物理位移時實現完美的資料追平，而在使用者試圖編輯時自動停止重新整理以防游標跳躍。
- **純執行期注入**：所有修改直接操作記憶體實例，不污染編輯器 Scene 資料，無「是否儲存」彈窗
- **元件啟停控制**：統一的核取開關 `enabled`，一鍵休眠／喚醒指定元件
- **引用追蹤定位 🎯**：節點級引用、資源字典、預製體位址均可無痛一鍵跳轉定位歸屬並閃爍對焦
- **智慧列舉下拉**：基於執行期原型的強反射抓取，自動相容多達 40 種官方內建列舉（諸如 `Sprite.type`) 以及業務側自訂列舉清單，拒絕盲填查字典的痛苦
- **元件 JSON 免簽分發**：點擊元件 🖨️ 圖示，將規避循環污染後的資料一鍵列印直出主控台綠幕，並自動即時寫入系統安全剪貼簿
- **節點物件直連主控台**：點擊節點基礎屬性區右上角的 🖨️ 圖示，將整個實例物件剝離序列化負擔，直接交由 DevTools 原生審查，突破隱藏私有欄位盲區


### 📉 記憶體剖析器

按 Bundle 分域聚合的資源記憶體排行榜：

- **極值水位追蹤**：即時記錄每個 Bundle 的歷史最高／最低記憶體，趨勢箭頭（↑↓）即時預警
- **UUID 逆向解碼**：自動將混淆的 UUID 還原為 `db://assets/textures/...` 可讀路徑
- **一鍵資源定位 🎯**：點擊即可在編輯器資源管理員中高亮對應檔案
- **巨集記憶體彙總**：榜單頭部即時聚合由底層探針累加的總體記憶體消耗

### 🩺 渲染除錯器

執行期 DrawCall 合批斷流診斷：

- **靜默攔截**：AOP 劫持渲染管線，零主控台污染
- **頻次聚合**：Hash 去重 + 觸發次數徽章，60FPS 連環斷流也不卡
- **影格快照三欄分析**：渲染指令樹 / 單步重繪畫布 / 管線參數明細
- **逆向節點定位 📌**：從 DrawCall 直接跳轉至遊戲節點

### 📊 即時效能疊加框

在遊戲預覽區左上角渲染半透明 Vue 效能資料面板，徹底解決引擎內建 `cc.debug.setDisplayStats()` 在高解析度／行動端預覽下完全無法辨認的問題：

- **影格率全維度**: 瞬時 FPS、平均影格率、1% Low、0.1% Low FPS，基於 600 影格環形緩衝區逐影格統計百分位
- **渲染指標**: 繪製呼叫 (DrawCall)、邏輯耗時、渲染耗時
- **管線指標**: 著色器切換次數、紋理繫結次數、頂點數、三角面數（基於 WebGL API Hook 精確統計，不依賴引擎暴露內部欄位）
- **物理耗時**: Hook `PhysicsManager.step()` 獨立計量；未啟用物理系統時以灰色「未啟用」佔位
- **記憶體概況**: 資源記憶體佔用、JS 堆積已用／總量、場景節點總數
- **智慧輪詢**: 效能資料 200ms、記憶體 1s、節點計數 2s 三檔獨立速率，節點 O(n) 走訪開銷可控
- **全指標顏色分級**: 每項指標按預設閾值獨立著色（綠／橙／紅），閾值逐項調優（如邏輯耗時 <5ms 綠、<15ms 橙、≥15ms 紅）

### 📈 效能分析面板

「💡 效能分析」分頁提供三個深度分析模組，整頁支援垂直捲動：

**影格時間波形圖**

- Canvas 2D 繪製 600 影格滑動視窗的影格時間曲線，60fps/30fps 參考線常駐
- 卡頓影格（>33ms）紅色圓點高亮，肉眼即可定位抖動位置
- 統計欄即時給出樣本數、平均影格時間、最快／最慢影格、95 分位、99 分位與卡頓影格計數
- Y 軸自適應縮放，高解析度螢幕按 devicePixelRatio 渲染

**記憶體時間軸與洩漏偵測**

- JS 堆積已用／總量、資源記憶體三線並行繪製，150 樣本環形緩衝（2s 取樣，≈5 分鐘歷史）
- 內建線性迴歸洩漏偵測：輸出增長斜率（KB/樣本）、趨勢方向與 R² 擬合度，斜率與擬合度雙超閾值時告警
- 彙總目前值、峰值與取樣數，支援一鍵重設偵測基線

**著色器與紋理繫結詳情**

- 透過 Hook `gl.useProgram` / `gl.bindTexture` / `gl.drawArrays` / `gl.drawElements` 逐影格統計真實渲染狀態切換
- 分別列出高頻著色器切換與紋理繫結明細（次數、紋理尺寸、最近使用時間）與次數長條圖橫向對比
- 紋理自動關聯到 Cocos 資源（Texture2D / SpriteFrame），命中時顯示資源名稱並提供 🎯 一鍵跳轉資源管理員
- 著色器名稱從原始碼自動解析（識別 `#define` 標識、Vertex/Fragment 類型）
- 內建最佳化提示：材質排序、圖集合併、連續批次渲染等針對性建議

### 🩺 MCP 效能診斷工具

為大模型提供結構化效能資料與診斷工作流，支援自然語言效能問診：

- **`analyze_performance`**：一次性彙總影格率、渲染、記憶體、影格時間四維資料，自動產生健康度評估、瓶頸歸因（邏輯 vs 渲染佔比）與優先級排序的最佳化建議
- **`get_frame_timeline`** / **`get_memory_timeline`**：匯出影格時間與記憶體歷史序列，供離線分析
- **`get_memory_leak_report`**：回傳洩漏趨勢、增長率、擬合度與細節結論
- **`reset_performance_baseline`**：重設效能基線，用於最佳化前後對比測量
- **配套提示詞**：`analyze_performance`、`diagnose_frame_drop`、`memory_leak_analysis`、`optimization_suggestions`，引導 LLM 按標準化流程逐步診斷

### ⏭️ 引擎控制

- 暫停／恢復遊戲引擎
- 單影格步進
- **FPS 疊加框開關** (替代引擎內建 FPS，控制外掛疊加框顯隱)
- 全域靜音

### 📐 自訂預覽解析度

在偏好設定面板（⚙️ 設定分頁）中管理全域自訂解析度預設，出現在預覽視窗下拉選單的「自訂」分組中：

- **新增 / 編輯 / 刪除**：自訂解析度名稱（選填，未填顯示 `自訂解析度（W×H）`）與寬高
- **全域持久化**：基於 `Editor.Profile` 全域儲存，一次設定多專案共享
- **即時同步**：修改後下拉選單即時重新整理，正在使用的解析度被刪除時自動回退為「自動填滿」

### 📸 遊戲截圖

在遊戲預覽區右上角提供半透明截圖按鈕（📷），與 FPS 疊加框風格一致，一鍵擷取目前遊戲畫面。

- **Chromium 合成器級截圖**：基於 `webContents.capturePage()` 精確擷取遊戲渲染輸出，不受 WebGL `preserveDrawingBuffer` 限制，無黑屏問題。
- **並行雙通道輸出**：點擊即自動複製到系統剪貼簿，同時彈出儲存對話框（PNG 格式，預設時間戳記檔案名稱），互不阻塞。
- **設計解析度感知**：執行期探針自動採集 `cc.view.getDesignResolutionSize()`，預留精確縮放能力。

### 🎥 遊戲錄影

在截圖按鈕下方提供半透明錄影按鈕（📹），支援一鍵錄影並彈出系統儲存檔案對話框，並在「⚙️ 設定」面板提供專屬設定。

- **動態影格率及解析度縮放**：可在設定中調節錄製影格率（15、24、30、60 FPS）和解析度縮放（0.5x、1.0x、1.5x、2.0x）。支援離屏雙緩衝 Canvas 背景渲染以規避 WebGL OOM 並輸出高畫質影片。
- **播放器進度條與尋道自動修復 (EBML Duration Fix)**：自主重寫 WebM EBML 二進位標頭時長的注入，100% 解決 MediaRecorder 錄影影片在常規播放器裡「無法拖曳、進度條不符」的問題。
- **遊戲音軌旁路混音**：全域代理 `AudioNode.prototype.connect`。當發聲源連線到揚聲器時，自動靜默雙路連線至錄製目標，實現音視訊軌道在串流級的奈秒級完美對齊。
- **MP4 轉檔與安全自癒降級**：支援儲存為 `.webm` 或 `.mp4` 格式。儲存 MP4 時優先偵測外掛根目錄下 `<外掛根目錄>/bin/win32/ffmpeg.exe`（或其他系統環境變數中的 FFmpeg），智慧使用 H.264 (libx264) 或內建 MPEG-4 編碼器執行轉檔。若未偵測到 FFmpeg，則自動彈窗警告並安全回退儲存為已修復進度條的 `.webm` 格式。

### 🔭 全景環境探針
- **動態圖集監測 (Dynamic Atlas)**：即時查閱框架層 Dynamic Atlas 的詳細開關設定與貼圖出血 (Bleeding) 策略。
- **動態圖集高效能檢視器 (High Performance Atlas Viewer)**：突破閉包壁壘實現 WebGL 視訊記憶體級紋理直出。內建受控二維拖曳視口結構 (2D Transform Viewport)，支援超大緩衝紋理 (如 2048x2048) 的平移、無極中心滾輪縮放與首屏自適應顯示，根除瀏覽器的 `zoom` 捲軸塌縮崩潰。
- **2D 物理與碰撞洞察**：可隨時監測物理系統 (PhysicsManager) 的巨集步進設定與複雜的除錯遮罩 (DrawFlags)，以及基礎碰撞元件 (CollisionManager) 的輪廓標記渲染開關。
- **載入器快照追蹤**：直接暴露底層環境下的 Downloader 核心池指標及並行狀態。

### 🎛️ 響應式介面

- **解析度模擬**：內建 32+ 款覆蓋全生態的高精度裝置解析度預設（涵蓋 iOS/iPadOS 新舊陣營、Android 直板全檔位、摺疊螢幕全形態以及平板橫向視口），完美支撐全場景安全區及越界適配偵測，並支援一鍵橫直螢幕翻轉。
- **預製體資源定位器 (Prefab Asset Locator 🎯)**：自動偵測元件所在預製體並提供跳轉捷徑。
- **響應式渲染診斷面板**：流體自適應的三欄版面配置代替硬性百分比，並輔以無原生括號的極簡說明文字。
- **UI 無極縮放與字級解耦**：右側特設「⚙️ 設定」，支援分別操控全域縮放比例（Zoom）以統御框架，或調節基礎字級（Base Font）打磨排版，根除 1080P 或低解析度下的擁擠死結。
- **檢查器多維排版**：支援「橫向／縱向」雙模式切換，解除固有排版約束；節點樹／屬性面板尺寸任您拖曳並自動持久儲存。
- **拖曳排序分頁**：自訂分頁順序，重啟保持
- **緊湊圖示工具列**：極窄面板下也不變形，懸浮提示補全資訊
- **防溢出畫面**：雙層 CSS 注入鎖死捲軸，橫直螢幕均無雜物

### 💾 偏好持久化

解析度、FPS 疊加框開關、靜音狀態、面板寬度等設定自動儲存至專案級 `settings/` 目錄，重啟即恢復。

### 🧼 零噪音除錯

預設靜默所有探針日誌，主控台 100% 留給遊戲業務。需要排障時設定 `window.__MCP_DEBUG__ = true` 即可開啟底層追蹤。

### 🧯 遮罩 (Mask) 異常排查

`cc.Mask` 依賴 WebGL 模板緩衝（stencil）。若面板中遮罩下的子節點整體消失、露出白色底，請在遊戲 DevTools 主控台使用以下指令（診斷預設靜默，只有手動呼叫時才輸出）：

| 指令 | 作用 |
|------|------|
| `__mcpMaskDiag()` | 列印並回傳完整遮罩診斷報告（上下文屬性、`STENCIL_BITS`、每個 Mask 的類型／材質／貼圖／巢狀層數、上一影格 stencil 呼叫序列） |
| `__mcpGLHookStatus()` | 檢視 WebGL Hook 狀態、上下文來源與真實屬性 |
| `__mcpDisableGLHooks()` | 一鍵還原全部 WebGL Hook（A/B 排查：若還原後遮罩立即恢復，說明問題出在 WebGL 包裝層） |

報告中的告警覆蓋：上下文 `stencil=false`、`STENCIL_BITS=0`、有 Mask 但整影格無 stencil 呼叫、Mask 材質缺失、`IMAGE_STENCIL` 貼圖未載入或與材質不一致、Mask 與渲染元件同節點、相機分組不可見等。
探針本身不會主動建立 WebGL 上下文，只複用引擎建立的上下文，避免搶佔上下文屬性導致模板緩衝遺失。需要檢視探針底層日誌時設定 `window.__MCP_DEBUG__ = true`。

---

## 🛡️ 穩定性保障

| 機制 | 說明 |
|------|------|
| **場景校驗沙盒** | 以 IPC `isEditorSceneActive` 為唯一放行條件，未就緒時完全不存取預覽伺服器，根治 `stashScene` 崩潰 |
| **背景掛起復原** | `ResizeObserver` + `pendingRefresh` 標記，背景切回自動恢復畫面 |
| **多實例連接埠適配** | 核心橋接器連接埠自動衝突探測並向上掃描，多開專案實例互不串台 |
| **IPC 降級容錯** | 原生通道失聯時自動切入 DOM 輪詢，2 秒後靜默警告 |
| **單向資料流** | 嚴格杜絕面板↔探針的 IPC 遞迴循環 |
| **Scene 節點唯讀** | 自動攔截 `cc.Scene` 屬性存取，防止引擎報錯 |
| **Electron 跨代容災** | 針對移除了 `remote` 模組的高版本引擎環境 (Electron 14+) 實施智慧墊片防空回退，防止面板因強制解構陷入癱瘓白屏 |
| **IPC 複製防禦隔離** | 將物件結構化複製(`structuredClone`)降級為跨沙盒的安全 JSON 序列化，杜絕探針在上傳不可複製引用（如原型函式／DOM）時導致整條通訊鏈掛起崩潰 |

---

## 📦 專案結構

```text
mcp-inspector-bridge/
├── package.json               # 外掛清單與腳本定義
├── main.js                    # Cocos 外掛主行程入口
├── dist/                      # 編譯產物目錄
├── bin/
│   └── win32/ffmpeg.exe       # 錄影 MP4 轉檔用 FFmpeg (Windows)
├── src/
│   ├── main.ts                # 主行程邏輯 (IPC 註冊、BrowserView 管理)
│   ├── preload.ts             # Webview 預載入腳本 (IPC 橋接 + 探針注入)
│   ├── scene-script.ts        # 編輯器 Scene 行程腳本 (僅用於少量原生操作)
│   ├── ipc-router.ts          # 分發 IPC 與 WebContents 非同步互動路由
│   ├── cdp-log-listener.ts    # CDP 日誌監聽器 (BrowserView 原生事件 / Webview CDP debugger / 注入降級)
│   ├── proxy-manager.ts       # Webview 獨立網路代理管理 (Electron Session 隔離)
│   ├── panel/
│   │   ├── index.ts           # 面板入口，Vue 3 應用掛載
│   │   ├── index.html         # 面板 HTML 模板與樣式
│   │   ├── store.ts           # 全域響應式狀態
│   │   ├── composables/       # Vue Composable 模組
│   │   │   ├── useLayout.ts   # 解析度／版面配置／拖曳
│   │   │   ├── useGameView.ts # 遊戲檢視生命週期
│   │   │   ├── useDevTools.ts # DevTools BrowserView 管理
│   │   │   ├── useNodeSystem.ts # 節點選取／屬性系統
│   │   │   ├── useProfiler.ts # 效能資料採集
│   │   │   ├── useScriptSystem.ts # 使用者腳本系統
│   │   │   └── useTabs.ts     # 分頁排序
│   │   └── components/        # Vue 元件
│   │       ├── NodeTree.ts    # 節點樹元件
│   │       ├── NodeInspector.ts # 屬性檢查器
│   │       ├── RenderDebugger.ts # 渲染除錯器
│   │       ├── ScriptManager.ts # 使用者腳本管理器
│   │       ├── FrameTimeline.ts # 影格時間波形圖 (Canvas)
│   │       ├── MemoryTimeline.ts # 記憶體時間軸與洩漏偵測 (Canvas)
│   │       ├── ShaderTextureDetail.ts # 著色器／紋理繫結詳情與資源定位
│   │       └── WidgetVisualizer.ts # Widget 視覺化
│   ├── mcp-client/            # MCP 原生用戶端與服務層
│   │   ├── index.ts           # MCP Stdio 伺服器入口，處理多實例掃描與路由切換
│   │   ├── tools.ts           # MCP 工具集定義 (含 analyze_performance 等效能診斷工具)
│   │   ├── resources.ts       # MCP 資源訂閱定義 (scene://hierarchy)
│   │   ├── prompts.ts         # MCP 提示詞下發策略 (效能診斷工作流)
│   │   └── configurator.ts    # 22+ 款主流 AI 用戶端設定自動注入器
│   └── probe/                 # 探針模組 (esbuild → dist/probe.js)
│       ├── index.ts           # 探針主入口與生命週期
│       ├── crawler.ts         # 節點樹爬蟲
│       ├── crawler-serialize.ts # 節點樹序列化
│       ├── engine-helper.ts   # 引擎實例尋找器
│       ├── highlighter.ts     # 高亮渲染層
│       ├── picker.ts          # 螢幕拾取器
│       ├── profiler.ts        # 影格率／耗時／WebGL 渲染統計／記憶體歷史採集
│       ├── memory.ts          # 記憶體資源掃描
│       ├── render-debugger.ts # 渲染管線劫持
│       ├── console-hijacker.ts # 主控台劫持 (已廢棄，日誌由 CDP 接管)
│       └── logger.ts          # 除錯日誌門控
├── docs/                      # 專案文件
│   ├── ARCHITECTURE.md        # 架構決策與協定約定
│   ├── user-script-guide.md   # 使用者腳本開發指南
│   └── superpowers/           # 功能設計規範與實施計畫
├── memory/
│   └── constitution.md        # 專案章程文件
├── panel/
│   └── index.js               # 鷹架遺留面板佔位 (未接入)
├── scratch/                   # 臨時試驗腳本
├── preview.html               # 預覽除錯頁
├── DESIGN.md                  # MCP 腳本系統設計文件
├── PLAN.md                    # 任務排期與規約計畫
└── UPDATE_LOG.md              # 更新日誌
```

---

## 💡 開發說明

- **技術堆疊**：TypeScript + Vue 3 + Electron BrowserView + Cocos Creator 2.4.x Extension API
- **建置工具**：`tsc` (主面板) + `esbuild` (探針模組 IIFE 打包)
- **監聽模式**：`npm run watch` 可同時啟動 tsc 和 esbuild 的檔案監聽
- **除錯開關**：在遊戲預覽的主控台中執行 `window.__MCP_DEBUG__ = true` 開啟探針詳細日誌
- **詳細更新記錄**：參見 [UPDATE_LOG.md](./UPDATE_LOG.md)
