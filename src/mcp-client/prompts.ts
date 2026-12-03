import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

export function setupPrompts(server: Server) {
    server.setRequestHandler(ListPromptsRequestSchema, async () => {
        return {
            prompts: [
                {
                    name: "analyze_performance",
                    description: "深度效能診斷：分析幀率、渲染、記憶體等指標，識別瓶頸並生成最佳化建議",
                    arguments: [
                        {
                            name: "focus",
                            description: "重點關注領域：fps（幀率）、render（渲染）、memory（記憶體）、all（全部）",
                            required: false
                        }
                    ]
                },
                {
                    name: "diagnose_frame_drop",
                    description: "幀率下降診斷：分析卡頓幀、定位效能瓶頸",
                    arguments: [
                        {
                            name: "timeRange",
                            description: "分析時間範圍（秒），預設 60",
                            required: false
                        }
                    ]
                },
                {
                    name: "memory_leak_analysis",
                    description: "記憶體洩漏分析：趨勢偵測、洩漏定位、修復建議",
                    arguments: []
                },
                {
                    name: "optimization_suggestions",
                    description: "取得針對性最佳化建議：基於目前效能資料生成最佳化方案",
                    arguments: [
                        {
                            name: "target",
                            description: "最佳化目標：fps（幀率）、memory（記憶體）、drawcall（渲染呼叫）",
                            required: false
                        }
                    ]
                }
            ]
        };
    });

    server.setRequestHandler(GetPromptRequestSchema, async (request) => {
        const { name, arguments: args } = request.params;

        switch (name) {
            case "analyze_performance":
                const focus = (args?.focus as string) || 'all';
                return {
                    messages: [
                        {
                            role: "user",
                            content: {
                                type: "text",
                                text: `請幫我進行深度效能診斷，重點關注：${focus === 'all' ? '所有方面' : focus}。

請按以下步驟進行：
1. 呼叫 analyze_performance 工具取得目前效能資料
2. 分析幀率表現（FPS、1% Low、0.1% Low）
3. 分析渲染瓶頸（DrawCall、Logic/Render/GPU 耗時）
4. 分析記憶體使用（JS Heap、資源記憶體、洩漏風險）
5. 分析幀時間分佈（卡頓幀、P95/P99）
6. 識別主要瓶頸並給出優先級排序
7. 生成具體可執行的最佳化建議

請用繁體中文回覆，使用清晰的結構和資料支撐。`
                            }
                        }
                    ]
                };

            case "diagnose_frame_drop":
                const timeRange = (args?.timeRange as string) || '60';
                return {
                    messages: [
                        {
                            role: "user",
                            content: {
                                type: "text",
                                text: `遊戲出現幀率下降，請幫我診斷原因。

請執行以下操作：
1. 呼叫 analyze_performance（timeRange: ${timeRange}）取得效能資料
2. 呼叫 get_frame_timeline 取得幀時間歷史
3. 分析卡頓幀分佈（哪些幀超過 33ms/50ms/100ms）
4. 識別幀率下降的模式（持續性、間歇性、突發性）
5. 結合 Logic/Render/GPU 耗時判斷瓶頸
6. 給出根本原因和修復建議

請重點分析：
- 是 CPU 瓶頸還是 GPU 瓶頸
- 是邏輯問題還是渲染問題
- 是否與記憶體/GC 相關
- 是否有特定觸發條件`
                            }
                        }
                    ]
                };

            case "memory_leak_analysis":
                return {
                    messages: [
                        {
                            role: "user",
                            content: {
                                type: "text",
                                text: `請幫我分析是否存在記憶體洩漏。

請執行以下操作：
1. 呼叫 get_memory_leak_report 取得洩漏偵測報告
2. 呼叫 analyze_performance（includeMemory: true）取得記憶體歷史
3. 分析 JS Heap 成長趨勢
4. 分析資源記憶體變化
5. 評估洩漏風險等級
6. 提供定位洩漏的方法（heap snapshot 對比等）
7. 給出修復建議

請特別關注：
- 記憶體成長率（KB/樣本）
- 趨勢擬合度（R²）
- 是否存在持續成長模式
- 預測未來記憶體使用`
                            }
                        }
                    ]
                };

            case "optimization_suggestions":
                const target = (args?.target as string) || 'all';
                return {
                    messages: [
                        {
                            role: "user",
                            content: {
                                type: "text",
                                text: `請為我提供效能最佳化建議，最佳化目標：${target === 'all' ? '整體效能' : target}。

請執行以下操作：
1. 呼叫 analyze_performance 取得目前效能資料
2. 分析目前效能瓶頸
3. 根據最佳化目標生成建議：
   - FPS 最佳化：邏輯最佳化、渲染最佳化、GC 最佳化
   - 記憶體最佳化：資源管理、物件池、及時釋放
   - DrawCall 最佳化：圖集、合批、節點精簡
4. 按優先級排序建議
5. 估算最佳化效果

請提供：
- 具體可執行的程式碼範例（如適用）
- 預期效能提升
- 實施難度評估`
                            }
                        }
                    ]
                };

            default:
                throw new Error(`Prompt not found: ${name}`);
        }
    });
}
