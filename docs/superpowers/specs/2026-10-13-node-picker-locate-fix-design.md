# 設計規範：節點拾取器定位失效修復 (Node Picker Locate Fix)

## 1. 概述 (Overview)

2026-08-05 的功能提交 `997bfc5` 為 🎯 節點拾取器加入了「選取後自動切換節點樹 Tab 並展開定位」能力（`locateAndExpandNode` 統一定位鏈路），目前該能力失效。

經排查：**不是後續改動引入的回歸**——功能提交之後原始碼零改動（其後 3 個提交均為文件／雜項清理），`dist` 編譯產物與原始碼同步。失效源於實作自帶的兩個缺陷，其中捲動定位從功能上線第一天起就從未生效。

本設計修復兩個根因，恢復並補全定位鏈路：拾取選取 → 自動切節點樹 Tab → 展開祖先 → 高亮 → 捲動置中；動態節點快取未命中時經重同步後自動補定位。

## 2. 根因分析 (Root Cause Analysis)

### 2.1 根因 1（主因）：捲動定位查詢穿不透 Shadow DOM

- 面板整個 Vue 應用掛在 Cocos Creator 的 Shadow DOM 內（`src/panel/index.ts:944` 等處取得 webview 必須使用 `this.shadowRoot.querySelector`）。
- `src/panel/components/NodeTree.ts:272` 的捲動定位使用 `document.querySelector('.tree-node.active')`。`document.querySelector` 不進入 Shadow 邊界，該查詢**永遠回傳 `null`**，`scrollIntoView` 永不執行。
- 表現：切 Tab、展開祖先、高亮均正常運作，唯獨目標節點不會捲進視野；樹較長時使用者看不到目標節點，體感為「定位失效」。

### 2.2 根因 2（次因）：樹快取未命中缺少重同步後重試閉環

- `src/probe/index.ts:138` 的節點樹自動同步存在門控：`window.__mcpActiveTab !== 0` 時跳過同步。使用者在非節點樹 Tab 使用拾取器時（本功能的核心場景），樹快取處於凍結狀態。
- `locateAndExpandNode` 對 `expandToNode` 未命中的處理僅為：載入屬性面板兜底 + 請求 `__mcpSyncNodeTree()` 重同步。**重同步資料到達後從不重試展開**。
- 表現：拾取執行期動態實例化的節點（`UPDATE_LOG.md` 已記錄的高頻場景）時，樹中查無此節點，定位靜默失敗，僅屬性面板更新。

### 2.3 同類缺陷（順手修復）：`useLayout` 查詢引用了不存在的元素

- `src/panel/composables/useLayout.ts:114` 的 `document.querySelector('.right-panel-wrap-ctx')` 存在雙重問題：該 class 在模板中**根本不存在**（永遠查空）；即便存在也穿不透 Shadow DOM。實際永遠走 `document.body` 兜底，導致垂直版面配置下節點樹面板拖曳高度上限計算失準（按整個編輯器 body 高度放開上限）。

## 3. 需求與互動行為 (Requirements & Behavior)

1. **跨 Tab 拾取定位**：在任意 Tab 使用 🎯 拾取器選取節點後，自動切換至節點樹 Tab，展開全部祖先節點，高亮目標列並平滑捲動置中。
2. **同 Tab 拾取**：節點樹 Tab 內直接拾取不同深度節點，展開、高亮、捲動置中表現一致。
3. **搜尋態相容**：若搜尋過濾將目標列隱藏，定位時自動清空搜尋關鍵字，確保目標列渲染可見後再捲動定位。
4. **快取未命中的補定位**：未命中時保留現有屬性兜底 + 請求重同步；節點樹重同步資料到達後自動重試 `expandToNode`，最多 3 次；仍失敗則輸出可見警告（不靜默、不無限重試）。
5. **後到優先**：重試掛起期間使用者再次拾取新節點，以最新一次拾取為準，舊的掛起定位作廢。
6. **點空白行為不變**：拾取空白區域僅退出拾取狀態並清空選取資訊，不切換 Tab（保持現狀）。
7. **統一定位入口不變**：渲染除錯器的跨檢視定位（`onRenderDebuggerLocate`）繼續複用 `locateAndExpandNode`，自動獲得全部修復。

## 4. 架構與元件改動 (Architecture & Implementation Details)

### 4.1 `src/panel/components/NodeTree.ts`

- 給 `.tree-content` 捲動容器增加 template ref（`treeContentRef`），在 `setup` 回傳值中暴露。
- `expandToNode` 的捲動查詢改為容器內查詢：`treeContentRef.value.querySelector('.tree-node.active')`。Shadow 樹內部的普通父子查詢不受 Shadow 邊界影響，可正常命中目標列。
- 尋找成功後：若 `searchQuery.value` 非空則先清空；`setTimeout(100)` 的盲等改為 Vue `nextTick`，確保展開狀態、選取高亮、搜尋清空均已渲染完成再執行 `scrollIntoView({ behavior: 'smooth', block: 'center' })`。
- 尋找失敗路徑保持現狀（回傳 `false`，不做捲動）。

### 4.2 `src/panel/composables/useNodeSystem.ts`

- 增加閉包狀態：`pendingLocateUuid`（掛起待補定位的節點 UUID）、`locateRetryCount`（已重試次數）。
- `locateAndExpandNode` 調整：
  - `expandToNode` 成功：清空 `pendingLocateUuid` 與重試計數（最新定位覆蓋舊掛起）。
  - `expandToNode` 未命中：記錄 `pendingLocateUuid = uuid`、重設計數，隨後執行現有兜底（`onNodeSelect({ id: uuid }, true)` + 請求 `__mcpSyncNodeTree()`）。
  - 每次新的 `locateAndExpandNode` 呼叫均覆蓋掛起狀態並重設計數。
- 新增 `watch(() => globalState.lastTreeUpdate, ...)`（`update-tree` 處理器每次都會重新整理該時間戳記）：
  - 無掛起定位則直接回傳。
  - `nodeTreeRef.value.expandToNode(pendingLocateUuid)` 成功則清空掛起狀態。
  - 失敗則 `locateRetryCount++`；達到 3 次上限時清空掛起狀態並輸出警告：優先 `Editor.warn`（經 `typeof Editor !== 'undefined'` 守衛），否則 `console.warn`。警告文案包含目標 UUID。
  - 回呼整體包裹 `try/catch`，符合章程「防禦性程式設計」要求。

### 4.3 `src/panel/composables/useLayout.ts`（同類缺陷順手修復）

- 給 Tab 0 承載「節點樹 + 拖曳條 + 屬性面板」的版面配置容器（`src/panel/index.html` 中 `inspectorLayout` 控制橫豎排列的 flex 包裹層）增加 template ref，傳入 `useLayout`。
- `startNodeTreeDrag` 垂直分支的高度上限改用該容器的 `clientHeight` 計算；移除死查詢 `.right-panel-wrap-ctx` 與 `document.body` 兜底。

### 4.4 資料流 (Data Flow)

```
拾取器點擊 (probe/picker.ts)
  → sendNodeSelected(uuid) → sendToHost('node-picker-selected')
  → useGameView IPC 處理器
  → locateAndExpandNode(uuid)                        [useNodeSystem]
      ├─ activeTab = 0（切節點樹 Tab）
      ├─ expandToNode(uuid) 命中
      │    ├─ 清搜尋（如有）→ nextTick → 容器內查詢 .tree-node.active → scrollIntoView 置中
      │    └─ 清空掛起定位狀態
      └─ 未命中
           ├─ 記錄 pendingLocateUuid
           ├─ 屬性面板兜底 + __mcpSyncNodeTree() 請求
           └─ update-tree 回流 → lastTreeUpdate 變化
                → watch 觸發重試 expandToNode（≤3 次，失敗可見警告）
```

## 5. 錯誤處理 (Error Handling)

| 場景 | 處理 |
| --- | --- |
| `expandToNode` 樹中未命中 | 屬性兜底 + 重同步 + 自動重試（≤3 次） |
| 重試 3 次仍未命中 | `Editor.warn` / `console.warn` 可見警告，含目標 UUID，放棄本次定位 |
| 重試回呼內部異常 | `try/catch` 吞掉並警告，不影響其他面板功能 |
| 重試掛起期間發生新拾取 | 新拾取覆蓋舊掛起（後到優先） |
| 捲動查詢未找到目標列 | 不執行捲動（與現狀一致），不影響展開／高亮 |
| 拾取空白（uuid 為空） | 僅退出拾取、清空選取，不切 Tab（保持現狀） |

## 6. 驗證計畫 (Verification Plan)

1. **建置**：改動後執行 `npm run build`，確認 TypeScript 編譯與打包零錯誤（章程強制要求）。
2. **手工清單**：
   - 切到非節點樹 Tab → 🎯 拾取靜態節點 → 自動切 Tab、展開祖先、高亮、捲動置中。
   - 節點樹 Tab 內拾取不同深度節點 → 定位表現一致。
   - 拾取執行期動態實例化的節點 → 屬性面板立即更新，樹重同步到達後自動補定位。
   - 搜尋過濾狀態下拾取被過濾的目標 → 自動清空搜尋並完成定位。
   - 拾取空白區域 → 僅退出拾取，不切換 Tab。
   - 快速連續拾取多個節點 → 以最後一次為準，無錯位定位。
   - 渲染除錯器跨檢視定位 → 同步獲得捲動置中修復效果。
3. **回歸確認**：節點樹手動展開／摺疊、搜尋、點擊選取、屬性面板連動不受影響。

## 7. 範圍邊界 (Scope)

- 僅修復定位鏈路的三個檔案（`NodeTree.ts`、`useNodeSystem.ts`、`useLayout.ts`，及為 `useLayout` 傳參所需的模板 ref 掛線：`index.html` / `index.ts`），不重構樹元件渲染方式、不改動探針同步頻率與 IPC 協定。
- 不處理「拾取命中偵測（`hitTest`）本身失敗」的假設場景；若實測連 Tab 都不切換，另行排查拾取命中鏈路。
