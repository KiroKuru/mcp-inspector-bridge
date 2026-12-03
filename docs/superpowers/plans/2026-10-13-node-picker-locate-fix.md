# 節點拾取器定位失效修復 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修復 🎯 節點拾取器選取後「自動切節點樹 Tab + 展開 + 高亮 + 捲動置中」定位鏈路失效的問題：讓捲動定位穿透 Shadow DOM 真正生效，並為樹快取未命中的動態節點補上「重同步後自動重試定位」閉環。

**Architecture:** 根因 1 是面板執行在 Shadow DOM 中而 `NodeTree.expandToNode` 用 `document.querySelector` 尋找目標列（永遠落空），改為元件內容器內查詢 + `nextTick` 精確等待渲染。根因 2 是樹快取未命中後只兜底不重試，在 `useNodeSystem` 增加掛起定位狀態與 `lastTreeUpdate` 監聽重試（上限 3 次）。順手修復 `useLayout` 中引用不存在元素的同類死查詢。

**Tech Stack:** TypeScript, Vue 3 (Composition API - `ref`/`computed`/`nextTick`/`watch`), Cocos Creator 2.4.x Panel (Shadow DOM), Electron webview IPC。

**設計規範:** `docs/superpowers/specs/2026-10-13-node-picker-locate-fix-design.md`

## Global Constraints

- 所有程式碼註解、提交訊息必須使用繁體中文（章程紅線）。
- 全部改動僅限 `.ts` 檔案與 `index.html` 模板，不新增 `.js` 裸檔案，不引入任何新第三方相依套件。
- 每次修改 TypeScript 程式碼後必須執行 `npm run build` 重新編譯，零錯誤才算通過（章程強制）。
- 面板執行於 Shadow DOM：面板元件內部尋找面板元素禁止使用 `document.querySelector`，一律經 Vue template ref / 元件內容器查詢。
- 向遊戲環境發指令只用 `gameView.executeJavaScript(...)`，禁止 `Editor.Ipc` 直達遊戲執行期。
- 補定位重試上限固定為 3 次，後到拾取覆蓋舊掛起（防無限迴圈、防錯位定位）。
- 本專案無自動化測試框架且章程禁止引入相依套件：每個任務的驗證 = `npm run build` 零錯誤 + 下列手工／主控台驗證步驟逐條核對。

---

### Task 1: `NodeTree` 捲動定位穿透 Shadow DOM 修復

**Files:**
- Modify: `src/panel/components/NodeTree.ts`（模板 `.tree-content` 列、setup 匯入與狀態、`expandToNode` 尾部捲動區塊、`return` 匯出區塊）

**Interfaces:**
- Consumes: 無（元件自閉環）。
- Produces: `treeContentRef: Ref<HTMLElement | null>`（元件內部捲動容器引用，供 `expandToNode` 查詢目標列）；`expandToNode(targetId: string): boolean` 簽名不變，向後相容 `useNodeSystem` 既有呼叫。

- [ ] **Step 1: 給捲動容器加 template ref**

在 `NodeTree.ts` 元件模板中，將：

```html
            <div class="tree-content" style="padding-bottom: 0;">
```

改為：

```html
            <div class="tree-content" ref="treeContentRef" style="padding-bottom: 0;">
```

- [ ] **Step 2: setup 增加容器引用與 `nextTick` 匯入**

第 1 行匯入改為：

```typescript
const { ref, computed, nextTick } = require('vue');
```

setup 內狀態區（現有 `searchQuery`/`selectedId` 之後）追加：

```typescript
        // 捲動定位容器：面板執行於 Shadow DOM，必須從元件內部容器查詢目標列
        const treeContentRef = ref(null);
```

- [ ] **Step 3: 替換 `expandToNode` 尾部捲動區塊（修復根因 1 + 搜尋態相容）**

將 `expandToNode` 中的：

```typescript
                // 3. 將元素滑向視野中央
                setTimeout(() => {
                    const el = document.querySelector('.tree-node.active');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 100);
```

替換為：

```typescript
                // 3. 若搜尋過濾把目標列藏住了，先清空搜尋關鍵字讓目標列渲染可見
                if (searchQuery.value) {
                    searchQuery.value = '';
                }

                // 4. 等展開/選取/清搜尋渲染完成後，從元件內容器查詢目標列並滑向視野中央
                // 注意：面板執行在 Shadow DOM 中，document.querySelector 穿不透 Shadow 邊界，必須使用元件內容器查詢
                nextTick(() => {
                    const container: any = treeContentRef.value;
                    const el = container ? container.querySelector('.tree-node.active') : null;
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                });
```

- [ ] **Step 4: 在 setup 回傳物件中匯出 `treeContentRef`**

將回傳物件：

```typescript
        return {
            searchQuery,
            selectedId,
            visibleNodes,
```

改為：

```typescript
        return {
            searchQuery,
            selectedId,
            treeContentRef,
            visibleNodes,
```

（其餘回傳鍵保持不變。）

- [ ] **Step 5: 建置驗證**

Run: `npm run build`
Expected: TypeScript 編譯與 esbuild 打包零錯誤、零警告退出。

- [ ] **Step 6: 手工驗證捲動置中生效**

1. 開啟面板，在節點樹 Tab 用 🎯 拾取一個位於摺疊深層的節點。
2. 預期：樹自動展開到目標節點、目標列藍色高亮（`.tree-node.active`），且**目標列平滑捲動至樹視口中央**（修復前永不捲動）。
3. 面板 DevTools 主控台出現 `[Selection-Debug] Trigger: Panel-Tree-ExpandToNode | TargetID: ...`。
4. 在搜尋框輸入一個過濾詞把目標節點隱藏後再次拾取同一節點：預期搜尋框自動清空、目標列可見並捲動置中。

- [ ] **Step 7: 提交**

```bash
git add src/panel/components/NodeTree.ts
git commit -m "fix(panel): 節點樹捲動定位改用元件內容器查詢穿透 Shadow DOM

- expandToNode 捲動查詢由 document.querySelector 改為 treeContentRef 容器內查詢，修復 Shadow DOM 下永遠落空的問題
- setTimeout 盲等 100ms 改為 nextTick 精確等待渲染完成
- 定位時若搜尋過濾隱藏目標列則自動清空搜尋關鍵字"
```

---

### Task 2: `useNodeSystem` 快取未命中補定位重試閉環

**Files:**
- Modify: `src/panel/composables/useNodeSystem.ts`（第 1 行匯入、`locateAndExpandNode` 函式體、其後新增 `watch` 重試區塊）

**Interfaces:**
- Consumes: `NodeTree.expandToNode(targetId: string): boolean`（Task 1 保證其捲動副作用已修復）；`globalState.lastTreeUpdate: number`（`update-tree` 處理器每次重新整理的時間戳記，現成訊號）。
- Produces: `locateAndExpandNode(uuid: string): void` 簽名不變（`useGameView` 入參、`onRenderDebuggerLocate` 複用處無需改動）；內部新增閉包狀態 `pendingLocateUuid: string | null`、`locateRetryCount: number`、常數 `MAX_LOCATE_RETRY = 3`。

- [ ] **Step 1: 匯入 `watch` 並定義補定位狀態**

第 1 行匯入改為：

```typescript
const { nextTick, onUnmounted, watch } = require('vue');
```

在 `locateAndExpandNode` 定義之前插入狀態區：

```typescript
    // ===== 補定位狀態：樹快取未命中時掛起，等待重同步資料到達後自動重試 =====
    let pendingLocateUuid: string | null = null; // 掛起待補定位的節點 UUID
    let locateRetryCount = 0;                    // 目前掛起定位已重試次數
    const MAX_LOCATE_RETRY = 3;                  // 重試上限，防止無限迴圈
```

- [ ] **Step 2: 重寫 `locateAndExpandNode`（成功清掛起 / 未命中掛起+兜底）**

將現有 `locateAndExpandNode` 整體替換為：

```typescript
    /**
     * 定位並展開指定 UUID 的節點（包含自動切換至節點樹 Tab 邏輯）
     * 樹快取未命中時掛起 pendingLocateUuid，待重同步資料到達後由 watch 自動重試補定位
     * @param uuid 目標節點 UUID
     */
    const locateAndExpandNode = (uuid: string) => {
        if (!uuid) return;
        activeTab.value = 0; // 自動切換至節點樹 Tab
        nextTick(() => {
            const nt: any = nodeTreeRef.value;
            const success = nt && typeof nt.expandToNode === 'function' && nt.expandToNode(uuid);
            if (success) {
                // 定位成功：清空掛起狀態（最新定位覆蓋舊掛起）
                pendingLocateUuid = null;
                locateRetryCount = 0;
                return;
            }
            console.warn(`[Bridge] 節點樹快取中未找到節點(UUID: ${uuid})，啟用屬性兜底同步`);
            // 記錄掛起定位（含樹元件未掛載場景），後到拾取覆蓋舊掛起
            pendingLocateUuid = uuid;
            locateRetryCount = 0;
            onNodeSelect({ id: uuid }, true);
            try {
                const syncCode = "if(window.__mcpSyncNodeTree) { window.__mcpSyncNodeTree(); }";
                const wv: any = gameView.value;
                if (wv && typeof wv.executeJavaScript === 'function') {
                    wv.executeJavaScript(syncCode).catch(() => {});
                }
            } catch(err) {}
        });
    };
```

（與現狀差異：命中時不再繼續走兜底；未命中時統一走「掛起 + 屬性兜底 + 請求重同步」，樹元件未掛載也視作未命中。）

- [ ] **Step 3: 新增 `lastTreeUpdate` 監聽重試區塊**

在 `locateAndExpandNode` 定義之後、`onRenderDebuggerLocate` 之前插入：

```typescript
    /**
     * 監聽節點樹重同步完成（update-tree 回流重新整理 globalState.lastTreeUpdate），
     * 若存在掛起的補定位請求則自動重試展開；最多重試 MAX_LOCATE_RETRY 次後可見告警放棄
     */
    watch(() => globalState.lastTreeUpdate, () => {
        if (!pendingLocateUuid) return;
        try {
            const nt: any = nodeTreeRef.value;
            const success = nt && typeof nt.expandToNode === 'function' && nt.expandToNode(pendingLocateUuid);
            if (success) {
                pendingLocateUuid = null;
                locateRetryCount = 0;
                return;
            }
        } catch (err) {
            console.warn('[Bridge] 補定位重試發生例外:', err);
        }
        locateRetryCount++;
        if (locateRetryCount >= MAX_LOCATE_RETRY) {
            const msg = `[Bridge] 節點樹重同步後仍未找到節點(UUID: ${pendingLocateUuid})，已放棄補定位`;
            if (typeof Editor !== 'undefined' && Editor.warn) Editor.warn(msg);
            else console.warn(msg);
            pendingLocateUuid = null;
            locateRetryCount = 0;
        }
    });
```

- [ ] **Step 4: 建置驗證**

Run: `npm run build`
Expected: 零錯誤退出。

- [ ] **Step 5: 手工驗證補定位閉環**

1. 執行遊戲預覽並進入有動態建立節點的場景（或用測試按鈕動態 `new cc.Node`）。
2. 切到「渲染診斷」Tab，用 🎯 拾取一個剛動態建立的節點。
3. 預期時序：Tab 立即切回節點樹 → 屬性面板先更新（兜底）→ 主控台先出現 `[Bridge] 節點樹快取中未找到節點(UUID: ...)` → 1~2 秒內樹重同步到達後**自動展開高亮並捲動置中目標節點**。
4. 同一場景快速連續拾取 A、B 兩節點：預期最終定位停在 B（後到優先），無錯位。
5. 拾取一個確定不存在於場景樹的 UUID 場景（可透過主控台手動觸發 `locateAndExpandNode('不存在的id')` 驗證）：預期 3 次重試後出現可見警告 `節點樹重同步後仍未找到節點...已放棄補定位`，且無無限迴圈。
6. 渲染診斷 Tab 的「定位」按鈕點擊後同樣獲得捲動置中效果（複用同一入口）。

- [ ] **Step 6: 提交**

```bash
git add src/panel/composables/useNodeSystem.ts
git commit -m "fix(panel): 節點樹快取未命中後自動重同步重試補定位

- locateAndExpandNode 未命中時掛起 pendingLocateUuid 並請求 __mcpSyncNodeTree 重同步
- 新增 lastTreeUpdate 監聽，重同步資料到達後自動重試 expandToNode，上限 3 次，失敗可見告警
- 後到拾取覆蓋舊掛起，命中時清空掛起狀態"
```

---

### Task 3: `useLayout` 拖曳上限死查詢同類修復

**Files:**
- Modify: `src/panel/composables/useLayout.ts`（函式簽名、`startNodeTreeDrag` 垂直分支）
- Modify: `src/panel/index.html`（Tab 0 版面配置容器加 template ref）
- Modify: `src/panel/index.ts`（setup 定義 `inspectorWrapRef`、傳參、回傳匯出）

**Interfaces:**
- Consumes: Tab 0 承載「節點樹 + 拖曳條 + 屬性面板」的 flex 版面配置容器（`inspectorLayout` 控制橫直排列的包裹層）。
- Produces: `useLayout(globalState, wrapMount, wrapperSize, inspectorWrapRef)` —— 第 4 參為新增可選參數 `Ref<HTMLElement | null>`，現有呼叫方僅 `src/panel/index.ts` 一處。

- [ ] **Step 1: `useLayout` 簽名加參並替換死查詢**

簽名改為：

```typescript
export function useLayout(globalState: any, wrapMount: any, wrapperSize: any, inspectorWrapRef?: any) {
```

`startNodeTreeDrag` 的 `onMouseMove` 垂直分支中，將：

```typescript
                const wrapCtx = document.querySelector('.right-panel-wrap-ctx') || document.body;
                const maxH = wrapCtx.clientHeight - 150;
```

改為：

```typescript
                // 高度上限取自 Tab 0 版面配置容器（面板執行於 Shadow DOM，且舊查詢類別名稱在模板中已不存在，禁止 document 查詢）
                const wrapCtx: any = inspectorWrapRef && inspectorWrapRef.value ? inspectorWrapRef.value : null;
                const maxH = wrapCtx ? (wrapCtx.clientHeight - 150) : 9999;
```

- [ ] **Step 2: `index.html` 版面配置容器加 template ref**

將 Tab 0 內的 flex 包裹層：

```html
                <div
                    :style="{ flex: 1, display: 'flex', flexDirection: globalState.inspectorLayout === 'vertical' ? 'column' : 'row', minHeight: 0 }">
```

改為：

```html
                <div ref="inspectorWrapRef"
                    :style="{ flex: 1, display: 'flex', flexDirection: globalState.inspectorLayout === 'vertical' ? 'column' : 'row', minHeight: 0 }">
```

- [ ] **Step 3: `index.ts` 定義並傳入 `inspectorWrapRef`**

setup 內與 `nodeTreeRef` 宣告並列處增加：

```typescript
                    const inspectorWrapRef = ref(null);
```

`useLayout` 呼叫處改為：

```typescript
                const layoutSystem = useLayout(globalState, wrapMount, wrapperSize, inspectorWrapRef);
```

setup 回傳物件中（與 `wrapMount` 同列）增加匯出鍵 `inspectorWrapRef`，確保 template ref 繫結生效。

- [ ] **Step 4: 建置驗證**

Run: `npm run build`
Expected: 零錯誤退出。

- [ ] **Step 5: 手工驗證拖曳上限**

1. 設定面板切換為垂直版面配置（`inspectorLayout = 'vertical'`）。
2. 拖曳節點樹與屬性面板之間的水平拖曳條向下拉。
3. 預期：節點樹面板高度上限被 Tab 0 容器高度約束（拖到容器底部附近即停止，不再按整個編輯器 body 高度放開）。
4. 回切水平版面配置，拖曳寬度行為與現狀一致（該分支未改動）。

- [ ] **Step 6: 提交**

```bash
git add src/panel/composables/useLayout.ts src/panel/index.html src/panel/index.ts
git commit -m "fix(layout): 垂直版面配置樹面板拖曳上限改用版面配置容器引用

- 移除對不存在類別名稱 right-panel-wrap-ctx 的 document 死查詢（疊加 Shadow DOM 穿透問題，實際永遠走 body 兜底）
- 新增 inspectorWrapRef 容器引用，高度上限按 Tab 0 版面配置容器計算"
```

---

### Task 4: UPDATE_LOG 登記與全量回歸驗證

**Files:**
- Modify: `UPDATE_LOG.md`

**Interfaces:**
- Consumes: Task 1-3 的全部修復行為。
- Produces: 面向使用者的缺陷修復記錄（章程 7.2 格式）。

- [ ] **Step 1: 登記缺陷修復條目**

在 `UPDATE_LOG.md` 最上方版本章節（`## [Unreleased]`）內新增 `### 🐛 缺陷修復` 小節（若無則新建），按章程格式追加兩條：

```markdown
### 🐛 缺陷修復

- **修復節點拾取器捲動定位從未生效 (Fix Node Picker Locate Scroll)**
  **問題**：面板執行於 Shadow DOM，`expandToNode` 經 `document.querySelector` 尋找目標列永遠落空，捲動置中從未執行。
  **方案**：改用元件內容器查詢 + `nextTick` 精確等待渲染；搜尋過濾隱藏目標列時自動清空搜尋。

- **修復動態節點拾取定位靜默失敗 (Fix Node Picker Locate Retry)**
  **問題**：節點樹快取未命中時僅屬性兜底並請求重同步，同步資料到達後從不重試展開，動態節點定位必然失敗。
  **方案**：未命中掛起定位請求，監聽 `lastTreeUpdate` 於重同步後自動重試（上限 3 次），失敗輸出可見警告。
```

- [ ] **Step 2: 全量手工回歸清單（對應 spec §6.2）**

逐條執行並核對：

1. 切到非節點樹 Tab → 🎯 拾取靜態節點 → 自動切 Tab、展開祖先、高亮、捲動置中。
2. 節點樹 Tab 內拾取不同深度節點 → 定位表現一致。
3. 拾取執行期動態實例化的節點 → 屬性面板立即更新，樹重同步到達後自動補定位。
4. 搜尋過濾狀態下拾取被過濾的目標 → 自動清空搜尋並完成定位。
5. 拾取空白區域 → 僅退出拾取、清空選取，不切換 Tab。
6. 快速連續拾取多個節點 → 以最後一次為準，無錯位定位。
7. 渲染診斷跨檢視定位 → 同步獲得捲動置中效果。
8. 回歸確認：節點樹手動展開／摺疊、搜尋、點擊選取、屬性面板連動、垂直版面配置拖曳均不受影響。

- [ ] **Step 3: 最終建置與提交**

Run: `npm run build`
Expected: 零錯誤退出。

```bash
git add UPDATE_LOG.md
git commit -m "docs(changelog): 登記節點拾取器定位失效修復條目"
```
