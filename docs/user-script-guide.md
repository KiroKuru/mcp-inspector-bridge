# 使用者腳本擴充系統 — 使用文件

## 概述

mcp-inspector-bridge 內建了類油猴（Greasemonkey/Tampermonkey）的使用者腳本擴充系統。你可以撰寫 `.user.js` 腳本，在編輯器面板中掛載執行，實現自動化測試、遊戲資料採集、自訂 MCP 工具等能力。

腳本執行在編輯器面板的渲染行程（非遊戲 webview），但可以透過 `@grant` 宣告的權限去操作遊戲內物件。

---

## 快速開始

### 1. 開啟腳本管理面板

在 mcp-inspector-bridge 面板中切換到 **Tab 3（使用者腳本）**，點擊 **「+ 新增」**。

### 2. 撰寫第一個腳本

編輯器會自動填入範本。**注意檔案標頭中的 `@grant` 宣告——用到了哪個 API，就必須宣告對應的權限**：

```js
// ==McpScript==
// @name        我的第一個腳本
// @version     1.0.0
// @description 每 2 秒點擊一次螢幕中央
// @author      YourName
// @grant       input_simulation   ← mcp.input.click() 需要這個
// @grant       persistent         ← mcp.setInterval() 需要這個
// ==/McpScript==

let count = 0;

// persistent 提供的計時器，停用腳本時會自動清理
mcp.setInterval(() => {
    count++;
    // input_simulation 提供的點擊能力
    mcp.input.click(540, 960);
    mcp.log(`第 ${count} 次點擊`);
}, 2000);
```

> **關鍵規則**：`@grant` 宣告必須與你使用的 API 一一對應。未宣告的 API 在 `mcp` 物件上為 `undefined`，呼叫會報錯。

### 3. 儲存並執行

輸入檔案名稱（如 `my-test`），點擊**儲存**。腳本會立即啟用，狀態變為 **「執行中」**。

---

## 腳本檔案格式

### 中繼資料區塊 `// ==McpScript==`

每個腳本檔案**必須**以中繼資料區塊開頭，格式與油猴腳本相容：

```js
// ==McpScript==
// @name        腳本名稱        ← 必填
// @version     1.0.0           ← 選填，預設 0.0.0
// @description 一段描述          ← 選填
// @author      作者名           ← 選填
// @grant       input_simulation ← 可多次宣告
// @grant       mcp_tool
// ==/McpScript==

// 以下為腳本執行體
mcp.log('腳本啟動');
```

### 中繼資料欄位

| 欄位 | 必填 | 說明 |
|------|------|------|
| `@name` | **是** | 腳本顯示名稱，在管理面板中展示 |
| `@version` | 否 | 語意化版本號，預設 `0.0.0` |
| `@description` | 否 | 腳本功能描述 |
| `@author` | 否 | 作者名稱 |
| `@grant` | 否 | 宣告所需權限，可重複宣告多個 |

### 完整中繼資料標頭（所有權限宣告）

以下是包含**全部 5 個可選 `@grant`** 的完整檔案標頭，作為撰寫複雜腳本時的參考：

```js
// ==McpScript==
// @name        全能腳本
// @version     1.0.0
// @description 使用了全部 5 個 @grant 權限的完整範例
// @author      YourName
// @grant       input_simulation   ← 解鎖 mcp.input.* 方法
// @grant       cc_api             ← 解鎖 mcp.runInGame() 方法
// @grant       persistent         ← 解鎖 mcp.setInterval/setTimeout 方法
// @grant       mcp_tool           ← 解鎖 mcp.registerTool() 方法
// @grant       game_state         ← 預留權限（目前版本未實作 API）
// ==/McpScript==
```

> 實際撰寫時**只需宣告你用到的權限**，不需要全部寫上。`@name` 是唯一必填項。

### 權限 → API 速查表

| `@grant` 宣告 | 解鎖的 `mcp.*` API |
|---------------|--------------------|
| _(無需宣告)_ | `mcp.log()` `mcp.warn()` `mcp.error()` |
| `input_simulation` | `mcp.input.click()` `mcp.input.doubleClick()` `mcp.input.longPress()` `mcp.input.swipe()` `mcp.input.clickNode()` |
| `cc_api` | `mcp.runInGame(fn)` |
| `persistent` | `mcp.setInterval()` `mcp.setTimeout()` `mcp.clearInterval()` |
| `mcp_tool` | `mcp.registerTool(toolDef)` |
| `game_state` | _(預留，暫無 API)_ |

### 檔案儲存

腳本儲存為 `*.user.js` 檔案，存放在目前 Cocos Creator 專案的 `extensions/` 目錄下。啟用狀態持久化在專案的 `mcp-scripts.json` profile 中。

---

## 權限系統 `@grant`

腳本預設**無任何特權**，僅可呼叫 `mcp.log/warn/error` 三個日誌方法。其他能力需要透過 `@grant` **顯式宣告**：

```js
// @grant       input_simulation
// @grant       cc_api
// @grant       mcp_tool
// @grant       persistent
```

| 權限名稱 | 解鎖能力 | 風險等級 |
|--------|---------|----------|
| `input_simulation` | 模擬遊戲內觸控／點擊／滑動操作 | 中 |
| `cc_api` | 在遊戲 webview 中執行任意 JS 程式碼 | **高** |
| `game_state` | （預留）存取遊戲執行期狀態 | 中 |
| `mcp_tool` | 動態註冊自訂 MCP 工具供 AI 呼叫 | **高** |
| `persistent` | 使用 `setInterval`/`setTimeout` 實現持久任務 | 低 |

---

## API 參考

### 基礎 API（無需 grant）

所有腳本均可使用：

#### `mcp.log(...args)`
輸出日誌到編輯器 Console 面板。

```js
mcp.log('目前狀態:', someVar);
```

#### `mcp.warn(...args)`
輸出警告到編輯器 Console 面板。

```js
mcp.warn('設定項目缺失，使用預設值');
```

#### `mcp.error(...args)`
輸出錯誤到編輯器 Console 面板。**不會中斷腳本執行**。

```js
try {
    riskyOperation();
} catch (e) {
    mcp.error('操作失敗:', e.message);
}
```

---

### `input_simulation` 權限

需要宣告：`// @grant input_simulation`

用於在遊戲預覽視窗中模擬觸控螢幕操作。底層透過 webview 的 `executeJavaScript` 注入 `__mcpCrawler.simulateInput()` 呼叫。

#### `mcp.input.click(x, y)`
在螢幕座標 `(x, y)` 處執行一次點擊。

```js
// 點擊按鈕中心位置
mcp.input.click(500, 300);
```

#### `mcp.input.doubleClick(x, y)`
在螢幕座標 `(x, y)` 處執行雙擊（兩次點擊間隔 100ms）。

```js
mcp.input.doubleClick(500, 300);
```

#### `mcp.input.longPress(x, y, duration?)`
在螢幕座標 `(x, y)` 處長按。

| 參數 | 型別 | 必填 | 說明 |
|------|------|------|------|
| `x` | number | 是 | 螢幕 X 座標 |
| `y` | number | 是 | 螢幕 Y 座標 |
| `duration` | number | 否 | 長按持續時間 ms，預設 500 |

```js
// 長按 1 秒
mcp.input.longPress(500, 300, 1000);
```

#### `mcp.input.swipe(x1, y1, x2, y2)`
從 `(x1, y1)` 滑動到 `(x2, y2)`。

```js
// 從右下往左上滑動（模擬翻頁）
mcp.input.swipe(800, 900, 200, 100);
```

#### `mcp.input.clickNode(uuid)`
點擊場景中指定 UUID 的節點。

```js
// 先透過節點樹查到的 UUID 直接點擊
mcp.input.clickNode('a1b2c3d4-...');
```

---

### `cc_api` 權限

需要宣告：`// @grant cc_api`

#### `mcp.runInGame(fn): Promise<any>`
在遊戲 webview 的 JS 上下文中執行函式，回傳 Promise 攜帶執行結果。

| 限制 | 說明 |
|------|------|
| 逾時 | 5 秒，逾時回傳 `{ error: 'runInGame timeout (5s)' }` |
| 序列化 | 回傳值透過 `JSON.stringify` 序列化傳遞，不支援函式／循環引用 |
| 上下文 | 函式在遊戲全域作用域執行，可存取 `cc`、`window` 等引擎物件 |

```js
// 取得目前場景名稱
const result = await mcp.runInGame(() => {
    const scene = cc.director.getScene();
    return scene ? scene.name : 'no scene';
});
mcp.log('目前場景:', result);

// 取得節點數量
const nodeCount = await mcp.runInGame(() => {
    return cc.director.getScene().children.length;
});
mcp.log('根節點數:', nodeCount);

// 取得玩家座標
const playerPos = await mcp.runInGame(() => {
    const player = cc.find('Canvas/Player');
    if (!player) return null;
    return { x: player.x, y: player.y };
});
```

---

### `persistent` 權限

需要宣告：`// @grant persistent`

提供持久化的計時器能力。與標準 `setInterval`/`setTimeout` 的區別：這些計時器在腳本被停用時**自動清理**，不會洩漏。

#### `mcp.setInterval(fn, ms): number`
建立持久間隔計時器。最小間隔 100ms。

```js
// 每 2 秒輸出 FPS（需要配合 cc_api）
mcp.setInterval(async () => {
    const stats = await mcp.runInGame(() => {
        return { fps: cc.game.getFrameRate() };
    });
    mcp.log('FPS:', stats.fps);
}, 2000);
```

#### `mcp.clearInterval(id)`
清除指定的間隔計時器。

```js
const timerId = mcp.setInterval(() => {
    mcp.log('tick');
}, 1000);

// 5 秒後停止
mcp.setTimeout(() => {
    mcp.clearInterval(timerId);
    mcp.log('計時器已清除');
}, 5000);
```

#### `mcp.setTimeout(fn, ms): number`
建立持久延遲計時器。執行後自動註銷。

```js
mcp.setTimeout(() => {
    mcp.log('3 秒後執行');
}, 3000);
```

---

### `mcp_tool` 權限

需要宣告：`// @grant mcp_tool`

動態註冊自訂 MCP 工具，供 AI（Claude Code 等）透過 MCP 協定呼叫。

#### `mcp.registerTool(toolDef)`
註冊一個 MCP 工具。如果同名工具已存在，會覆蓋並警告。

```js
mcp.registerTool({
    name: 'my_custom_tool',
    description: '自訂工具的描述——AI 會根據這段描述決定何時呼叫',
    inputSchema: {
        type: 'object',
        properties: {
            param1: { type: 'string', description: '參數說明' }
        },
        required: ['param1']
    },
    handler: async (args) => {
        // 工具的執行邏輯
        return { result: 'success', param: args.param1 };
    }
});
```

`toolDef` 結構：

```ts
interface ToolDef {
    name: string;            // 工具唯一名稱（對 AI 暴露）
    description: string;     // 功能描述（AI 根據此判斷何時呼叫）
    inputSchema: {           // JSON Schema 格式參數定義
        type: 'object';
        properties: Record<string, { type: string; description: string }>;
        required?: string[];
    };
    handler: (args: any) => Promise<any>;  // 工具執行函式
}
```

**注意**：`handler` 目前透過面板儲存，實際被 AI MCP 呼叫時需要由 `script-register-tool` IPC 通道轉發。目前版本 `handler` 在記憶體中暫存，後續版本將完善端對端執行鏈路。

---

### `game_state` 權限

需要宣告：`// @grant game_state`

**狀態**：預留權限，目前版本尚未實作具體 API。未來將提供遊戲執行期狀態的讀寫能力。

---

## 腳本生命週期

```
安裝／啟用
    │
    ▼
解析中繼資料區塊 → 驗證 @name 存在 → 解析 @grant 權限
    │
    ▼
建構 mcp API（僅注入宣告過的 grant 對應方法）
    │
    ▼
執行腳本體 (new Function('mcp', bodyCode))
    │
    ├── 成功 → 狀態: "執行中"
    │
    └── 拋出例外 → 狀態: "錯誤"，顯示錯誤資訊
    │
    ▼
停用: 清除所有 setInterval/setTimeout → 註銷所有 MCP 工具 → 狀態 "已停用"
    │
    ▼
啟用: 重新讀取檔案 → 重新解析 → 重新執行
    │
    ▼
刪除: 停用 + 刪除磁碟檔案 + 清理 profile 記錄
```

---

## 完整範例

### 範例 1：自動連點器

```js
// ==McpScript==
// @name        自動連點器
// @version     1.0.0
// @description 每 3 秒點擊螢幕中央
// @grant       input_simulation
// @grant       persistent
// ==/McpScript==

let count = 0;

mcp.setInterval(() => {
    count++;
    mcp.input.click(540, 960);
    mcp.log(`第 ${count} 次點擊`);
}, 3000);
```

### 範例 2：遊戲資料採集器

```js
// ==McpScript==
// @name        場景節點採集器
// @version     1.0.0
// @description 定時採集場景中的節點統計資訊
// @grant       cc_api
// @grant       persistent
// ==/McpScript==

mcp.setInterval(async () => {
    const stats = await mcp.runInGame(() => {
        const scene = cc.director.getScene();
        if (!scene) return { error: '場景未載入' };

        // 遞迴統計所有節點
        function countNodes(node) {
            let count = 1;
            node.children.forEach(c => count += countNodes(c));
            return count;
        }

        return {
            sceneName: scene.name,
            totalNodes: countNodes(scene),
            fps: 1 / cc.director.getDeltaTime(),
        };
    });

    if (!stats.error) {
        mcp.log(`[${stats.sceneName}] 節點: ${stats.totalNodes}, FPS: ${stats.fps}`);
    }
}, 5000);
```

### 範例 3：自訂 AI MCP 工具

```js
// ==McpScript==
// @name        遊戲天氣控制工具
// @version     1.0.0
// @description 為 AI 提供控制遊戲中天氣的能力
// @grant       mcp_tool
// @grant       cc_api
// ==/McpScript==

mcp.registerTool({
    name: 'set_game_weather',
    description: '設定遊戲中的天氣。參數 weather 支援: sunny, rainy, snowy',
    inputSchema: {
        type: 'object',
        properties: {
            weather: {
                type: 'string',
                description: '天氣類型: sunny | rainy | snowy',
                enum: ['sunny', 'rainy', 'snowy']
            }
        },
        required: ['weather']
    },
    handler: async (args) => {
        const result = await mcp.runInGame(() => {
            // 假設遊戲中有一個 WeatherManager 元件
            const weatherNode = cc.find('Canvas/WeatherManager');
            if (!weatherNode) return { error: 'WeatherManager 節點未找到' };

            const weatherComp = weatherNode.getComponent('WeatherManager');
            if (!weatherComp) return { error: 'WeatherManager 元件未找到' };

            weatherComp.setWeather(args.weather);
            return { success: true, weather: args.weather };
        });
        return result;
    }
});

mcp.log('天氣控制工具已註冊');
```

---

## AI MCP 工具參考

以下工具透過 MCP 協定暴露給 AI，AI 可遠端管理腳本：

| 工具名稱 | 參數 | 說明 |
|--------|------|------|
| `install_script` | `name` (檔案名稱), `code` (完整腳本內容) | 安裝或更新一個腳本，立即啟用 |
| `enable_script` | `name` (檔案名稱) | 啟用一個已停用的腳本 |
| `disable_script` | `name` (檔案名稱) | 停用一個正在執行的腳本 |
| `list_scripts` | 無 | 列出所有已安裝腳本及狀態 |

**注意**：AI **不能**刪除腳本，只有使用者可以透過面板手動刪除。這是安全設計。

---

## 面板管理操作

| 按鈕 | 說明 |
|------|------|
| **+ 新增** | 從範本建立新腳本 |
| **匯入** | 從本地檔案系統匯入 `.user.js` 檔案 |
| **啟用／停用** | 切換腳本執行狀態（停用會清除計時器和 MCP 工具） |
| **編輯** | 在語法高亮編輯器中修改腳本 |
| **匯出** | 匯出腳本到本地檔案系統 |
| **刪除** | 刪除腳本檔案並清理 profile 狀態 |

### 狀態指示燈

| 顏色 | 狀態 | 說明 |
|------|------|------|
| 🟢 綠色 | 執行中 | 腳本正常執行 |
| 🟠 橙色 | 已停用 | 腳本已安裝但未執行 |
| 🔴 紅色 | 錯誤 | 腳本執行時拋出例外，下方顯示錯誤資訊 |

---

## 常見錯誤

### ❌ 呼叫了未宣告的 API

```js
// ==McpScript==
// @name        錯誤範例
// @grant       input_simulation
// ==/McpScript==

// ❌ 錯誤：mcp.setInterval 需要 @grant persistent
mcp.setInterval(() => {
    mcp.input.click(500, 300);
}, 1000);
```

**症狀**：`TypeError: mcp.setInterval is not a function`
**原因**：使用了 `persistent` 權限提供的 API 但未在檔案標頭宣告 `// @grant persistent`
**修復**：在中繼資料區塊中新增 `// @grant persistent`

### ❌ @name 為空

**症狀**：儲存時無反應，Console 中顯示 `[Script] @name 為必填欄位`
**原因**：`// @name` 行後面沒有填寫名稱或整行被刪除
**修復**：確保 `// @name` 後面有非空白文字

---

## 除錯技巧

1. **檢視日誌**：所有 `mcp.log/warn/error` 輸出到 Cocos Creator 的 Console 面板
2. **錯誤提示**：腳本出錯時管理面板會顯示紅色錯誤資訊條
3. **編輯再儲存**：修改後儲存會自動重新載入腳本（等效於停用→啟用）
4. **權限檢查**：在腳本開頭 log 一下 `mcp` 物件確認 API 是否可用：`mcp.log(Object.keys(mcp))`
5. **@name 必填**：儲存前如果 @name 為空，會阻止儲存並給出警告
