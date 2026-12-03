import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { getActiveInstance, setActiveInstance, scanActiveInstances } from "./index";

export function setupTools(server: Server, sendRpcToCocos: (method: string, args?: any) => Promise<any>) {
    server.setRequestHandler(ListToolsRequestSchema, async () => {
        return {
            tools: [
                {
                    name: "ping",
                    description: "Test the connection to the Cocos Inspector Bridge",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "get_selected_node",
                    description: "Query the currently selected node's properties.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "capture_runtime_screenshot",
                    description: "Capture the real-time screen of the game, including game UI and rendering elements. Return it as an image.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                // --- 多開與通訊增強 ---
                {
                    name: "get_active_instances",
                    description: "Scan local ports (4456-4556) to find all running Cocos Creator instances and return their project paths and connection ports.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "set_active_instance",
                    description: "Manually bind the MCP client to a specific Cocos Creator instance's port. Call this before using other tools when multiple instances are running.",
                    inputSchema: { 
                        type: "object", 
                        properties: { port: { type: "number", description: "The port number of the target instance to connect to." } }, 
                        required: ["port"] 
                    },
                },
                // --- 資產與元件互動 ---
                {
                    name: "get_node_detail",
                    description: "Get detailed information about a node by UUID.",
                    inputSchema: { 
                        type: "object", 
                        properties: { uuid: { type: "string" } }, 
                        required: ["uuid"] 
                    },
                },
                {
                    name: "update_node_property",
                    description: "Update node/component properties.",
                    inputSchema: { 
                        type: "object", 
                        properties: { 
                            uuid: { type: "string" },
                            compName: { type: "string" },
                            propKey: { type: "string" },
                            value: { description: "The new value to set (can be any JSON type)" },
                            compIndex: { type: "number" }
                        }, 
                        required: ["uuid", "propKey", "value"] 
                    },
                },
                {
                    name: "get_memory_ranking",
                    description: "Get memory stats of assets.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "simulate_input",
                    description: "Simulate a touch input on a button, node, or specific coordinate.",
                    inputSchema: { 
                        type: "object", 
                        properties: { 
                            inputType: { type: "string", description: "Interaction type: 'click', 'swipe', 'long_press'", enum: ['click', 'swipe', 'long_press'] },
                            uuid: { type: "string", description: "Optional. UUID of target node." },
                            x: { type: "number", description: "Optional. Screen X coordinate to touch. If uuid is skipped, uses this." },
                            y: { type: "number", description: "Optional. Screen Y coordinate to touch." },
                            duration: { type: "number", description: "Duration in ms for long_press or swipe. Default 100." },
                            swipeDeltaX: { type: "number", description: "X offset for swipe." },
                            swipeDeltaY: { type: "number", description: "Y offset for swipe." }
                        }, 
                        required: [] 
                    },
                },
                {
                    name: "get_node_tree",
                    description: "Get the scene node tree hierarchy. To prevent context explosion, use 'depth' to limit nesting.",
                    inputSchema: { 
                        type: "object", 
                        properties: { 
                            depth: { type: "number", description: "Max depth, defaults to 3." }
                        }, 
                        required: [] 
                    },
                },
                {
                    name: "get_runtime_logs",
                    description: "Get recent runtime logs (console/game errors). Supports limiting output count.",
                    inputSchema: { 
                        type: "object", 
                        properties: { 
                            tail: { type: "number", description: "How many lines from the end to retrieve. Default and maximum is 50." },
                            level: { type: "string", description: "Filter by log level: 'all', 'error', 'warn'. Defaults to 'all'." }
                        }, 
                        required: [] 
                    },
                },
                {
                    name: "get_runtime_stats",
                    description: "Get current game runtime performance stats including FPS, DrawCall and CPU logic/render times.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                // --- 效能分析工具 (Phase 4) ---
                {
                    name: "analyze_performance",
                    description: "Analyze game performance data: FPS statistics, frame time distribution, memory usage trends, and leak detection. Returns structured data for performance diagnosis.",
                    inputSchema: {
                        type: "object",
                        properties: {
                            timeRange: {
                                type: "number",
                                description: "Time range in seconds to analyze. Default 60, max 300.",
                                default: 60
                            },
                            includeMemory: {
                                type: "boolean",
                                description: "Include memory analysis and leak detection. Default true.",
                                default: true
                            },
                            includeFrameTimeline: {
                                type: "boolean",
                                description: "Include frame time timeline data. Default true.",
                                default: true
                            }
                        },
                        required: []
                    },
                },
                {
                    name: "get_memory_leak_report",
                    description: "Get detailed memory leak detection report with trend analysis and predictions.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "get_frame_timeline",
                    description: "Get frame time history for timeline visualization and jank analysis.",
                    inputSchema: {
                        type: "object",
                        properties: {
                            limit: {
                                type: "number",
                                description: "Max number of frame samples to return. Default 300.",
                                default: 300
                            }
                        },
                        required: []
                    },
                },
                {
                    name: "get_memory_timeline",
                    description: "Get memory usage history timeline for trend analysis.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "reset_performance_baseline",
                    description: "Reset performance tracking baseline for comparison measurements.",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "install_script",
                    description: "安裝或更新使用者腳本。傳入完整腳本內容（含 // ==McpScript== 中繼資料區塊）。腳本將獲得聲明的 @grant 權限並立即啟用。",
                    inputSchema: {
                        type: "object",
                        properties: {
                            name: { type: "string", description: "腳本檔名，如 my-script.user.js" },
                            code: { type: "string", description: "腳本完整內容（包含 // ==McpScript== 中繼資料標頭）" }
                        },
                        required: ["name", "code"]
                    },
                },
                {
                    name: "enable_script",
                    description: "啟用一個已安裝的腳本，恢復其 MCP 工具和定時器。",
                    inputSchema: {
                        type: "object",
                        properties: { name: { type: "string", description: "腳本檔名" } },
                        required: ["name"]
                    },
                },
                {
                    name: "disable_script",
                    description: "停用一個正在執行的腳本，註銷其 MCP 工具並清除定時器。",
                    inputSchema: {
                        type: "object",
                        properties: { name: { type: "string", description: "腳本檔名" } },
                        required: ["name"]
                    },
                },
                {
                    name: "list_scripts",
                    description: "列出所有已安裝的使用者腳本及其執行狀態。",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
                {
                    name: "refresh_preview",
                    description: "主動重新整理 Cocos Creator 遊戲預覽視窗，使最新程式碼和資源在預覽中生效。用於使用者關閉自動重新整理或預覽未及時更新時呼叫。",
                    inputSchema: { type: "object", properties: {}, required: [] },
                },
            ],
        };
    });

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const { name } = request.params;
        const args = request.params.arguments || {};
        try {
            if (name === "ping") {
                await sendRpcToCocos('ping');
                return { content: [{ type: "text", text: `來自 Cocos 插件的回應：pong (MCP 協定已打通，目前焦點連接埠: ${getActiveInstance() || '預設'})` }] };
            }
            if (name === "get_active_instances") {
                const instances = await scanActiveInstances();
                return { content: [{ type: "text", text: JSON.stringify(instances, null, 2) }] };
            }
            if (name === "set_active_instance") {
                const port = Number(args.port);
                if (port >= 4456 && port <= 65535) {
                    setActiveInstance(port);
                    return { content: [{ type: "text", text: `焦點已切換至連接埠: ${port}` }] };
                }
                throw new Error(`Invalid port: ${port}`);
            }

            // --- 效能分析工具處理 (Phase 4) ---
            if (name === "analyze_performance") {
                const timeRange = Math.min(Number(args.timeRange) || 60, 300);
                const includeMemory = args.includeMemory !== false;
                const includeFrameTimeline = args.includeFrameTimeline !== false;

                // 收集效能資料
                const perfData: any = {
                    timestamp: Date.now(),
                    timeRangeSeconds: timeRange
                };

                // 取得執行時統計
                const runtimeStats = await sendRpcToCocos('get_runtime_stats', {});
                if (runtimeStats && runtimeStats.content && runtimeStats.content[0]) {
                    try {
                        perfData.runtimeStats = JSON.parse(runtimeStats.content[0].text);
                    } catch (e) {
                        perfData.runtimeStats = runtimeStats.content[0].text;
                    }
                }

                // 取得幀時間線
                if (includeFrameTimeline) {
                    const frameData = await sendRpcToCocos('get_frame_timeline', { limit: Math.min(timeRange * 60, 600) });
                    if (frameData && frameData.content && frameData.content[0]) {
                        try {
                            perfData.frameTimeline = JSON.parse(frameData.content[0].text);
                        } catch (e) {
                            perfData.frameTimeline = frameData.content[0].text;
                        }
                    }
                }

                // 取得記憶體分析
                if (includeMemory) {
                    const memLeakReport = await sendRpcToCocos('get_memory_leak_report', {});
                    if (memLeakReport && memLeakReport.content && memLeakReport.content[0]) {
                        try {
                            perfData.memoryLeakReport = JSON.parse(memLeakReport.content[0].text);
                        } catch (e) {
                            perfData.memoryLeakReport = memLeakReport.content[0].text;
                        }
                    }

                    const memoryTimeline = await sendRpcToCocos('get_memory_timeline', {});
                    if (memoryTimeline && memoryTimeline.content && memoryTimeline.content[0]) {
                        try {
                            perfData.memoryTimeline = JSON.parse(memoryTimeline.content[0].text);
                        } catch (e) {
                            perfData.memoryTimeline = memoryTimeline.content[0].text;
                        }
                    }
                }

                // 生成分析摘要
                const summary = generatePerformanceSummary(perfData);

                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify({
                            summary,
                            data: perfData
                        }, null, 2)
                    }]
                };
            }

            if (name === "get_memory_leak_report") {
                const result = await sendRpcToCocos('get_memory_leak_report', {});
                return result;
            }

            if (name === "get_frame_timeline") {
                const limit = Math.min(Number(args.limit) || 300, 600);
                const result = await sendRpcToCocos('get_frame_timeline', { limit });
                return result;
            }

            if (name === "get_memory_timeline") {
                const result = await sendRpcToCocos('get_memory_timeline', {});
                return result;
            }

            if (name === "reset_performance_baseline") {
                const result = await sendRpcToCocos('reset_performance_baseline', {});
                return result;
            }

            // For others, simply proxy to Cocos via general RPC
            const result = await sendRpcToCocos(name, args);
            if (result && result.content) {
                return { content: result.content };
            }
            return {
                isError: true,
                content: [{ type: "text", text: "Invalid response from Cocos plugin." }],
            };
        } catch (e: any) {
            let msg = e.message;
            if (msg.includes('ECONNREFUSED')) {
                msg = "無法連線到 Cocos Plugin 的底層連接埠，請確保相關專案在 Cocos 編輯器內已開啟並且插件已正確載入！";
            }
            return {
                isError: true,
                content: [{ type: "text", text: `Tool ${name} failed: ${msg}` }],
            };
        }
    });
}

/**
 * 生成效能分析摘要（供 LLM 快速理解）
 */
function generatePerformanceSummary(perfData: any): string {
    const lines: string[] = [];

    lines.push('## 效能分析摘要\n');

    // FPS 分析
    if (perfData.runtimeStats) {
        const stats = perfData.runtimeStats;
        if (stats.fps !== undefined) {
            lines.push(`### 幀率`);
            lines.push(`- 目前 FPS: ${stats.fps}`);
            if (stats.avgFps !== undefined) lines.push(`- 平均 FPS: ${stats.avgFps}`);
            if (stats.fps1pLow !== undefined) lines.push(`- 1% Low FPS: ${stats.fps1pLow}`);
            if (stats.fps01pLow !== undefined) lines.push(`- 0.1% Low FPS: ${stats.fps01pLow}`);

            // 幀率健康度評估
            const avgFps = stats.avgFps || stats.fps;
            if (avgFps >= 55) {
                lines.push(`- ✅ 幀率表現優秀 (≥55 FPS)`);
            } else if (avgFps >= 30) {
                lines.push(`- ⚠️ 幀率尚可，但有最佳化空間 (30-55 FPS)`);
            } else {
                lines.push(`- 🚨 幀率過低，需要最佳化 (<30 FPS)`);
            }
        }

        // 渲染統計
        lines.push(`\n### 渲染`);
        if (stats.drawCall !== undefined) lines.push(`- DrawCall: ${stats.drawCall}`);
        if (stats.logicTime !== undefined) lines.push(`- 邏輯耗時: ${stats.logicTime} ms`);
        if (stats.renderTime !== undefined) lines.push(`- 渲染耗時: ${stats.renderTime} ms`);
        if (stats.gpuTime !== undefined) lines.push(`- GPU 耗時: ${stats.gpuTime} ms`);
        if (stats.vertices !== undefined) lines.push(`- 頂點數: ${stats.vertices.toLocaleString()}`);
        if (stats.triangles !== undefined) lines.push(`- 三角形數: ${stats.triangles.toLocaleString()}`);
        if (stats.shaderSwitches !== undefined) lines.push(`- 著色器切換(每幀): ${stats.shaderSwitches}`);
        if (stats.textureBinds !== undefined) lines.push(`- 紋理綁定(每幀): ${stats.textureBinds}`);

        // 瓶頸判斷
        if (stats.logicTime !== undefined && stats.renderTime !== undefined) {
            const logicRatio = stats.logicTime / (stats.logicTime + stats.renderTime);
            if (logicRatio > 0.6) {
                lines.push(`- 📌 瓶頸分析: 邏輯處理佔比過高 (${(logicRatio * 100).toFixed(0)}%)，考慮最佳化遊戲邏輯`);
            } else if (logicRatio < 0.4) {
                lines.push(`- 📌 瓶頸分析: 渲染佔比過高 (${((1 - logicRatio) * 100).toFixed(0)}%)，考慮最佳化渲染`);
            } else {
                lines.push(`- 📌 瓶頸分析: 邏輯/渲染負載均衡`);
            }
        }

        // 記憶體
        lines.push(`\n### 記憶體`);
        if (stats.jsHeapUsed !== undefined) lines.push(`- JS Heap 已用: ${stats.jsHeapUsed} MB`);
        if (stats.jsHeapTotal !== undefined) lines.push(`- JS Heap 總量: ${stats.jsHeapTotal} MB`);
        if (stats.totalMemory !== undefined) lines.push(`- 資源記憶體: ${(stats.totalMemory / 1024 / 1024).toFixed(2)} MB`);
    }

    // 洩漏偵測
    if (perfData.memoryLeakReport) {
        const leak = perfData.memoryLeakReport;
        lines.push(`\n### 洩漏偵測`);
        if (leak.leakDetected !== undefined) {
            lines.push(`- 狀態: ${leak.leakDetected ? '🚨 偵測到潛在洩漏' : '✅ 記憶體趨勢正常'}`);
        }
        if (leak.trend !== undefined) lines.push(`- 趨勢: ${leak.trend}`);
        if (leak.slopeKBPerSample !== undefined) lines.push(`- 成長率: ${leak.slopeKBPerSample} KB/樣本`);
        if (leak.confidence !== undefined) lines.push(`- 擬合度: ${(leak.confidence * 100).toFixed(1)}%`);
        if (leak.details) lines.push(`- ${leak.details}`);
    }

    // 幀時間分析
    if (perfData.frameTimeline && Array.isArray(perfData.frameTimeline.frameTimes)) {
        const frameTimes = perfData.frameTimeline.frameTimes;
        if (frameTimes.length > 0) {
            const sorted = [...frameTimes].sort((a, b) => a - b);
            const avg = sorted.reduce((s, v) => s + v, 0) / sorted.length;
            const p95 = sorted[Math.floor(sorted.length * 0.95)];
            const p99 = sorted[Math.floor(sorted.length * 0.99)];
            const jankCount = frameTimes.filter((v: number) => v > 33).length;

            lines.push(`\n### 幀時間分析`);
            lines.push(`- 樣本數: ${frameTimes.length}`);
            lines.push(`- 平均幀時間: ${avg.toFixed(2)} ms`);
            lines.push(`- P95 幀時間: ${p95.toFixed(2)} ms`);
            lines.push(`- P99 幀時間: ${p99.toFixed(2)} ms`);
            lines.push(`- 卡頓幀 (>33ms): ${jankCount} (${(jankCount / frameTimes.length * 100).toFixed(1)}%)`);
        }
    }

    // 最佳化建議
    lines.push(`\n### 最佳化建議`);
    const suggestions = generateOptimizationSuggestions(perfData);
    if (suggestions.length > 0) {
        suggestions.forEach(s => lines.push(`- ${s}`));
    } else {
        lines.push(`- 效能表現良好，無需最佳化`);
    }

    return lines.join('\n');
}

/**
 * 生成最佳化建議
 */
function generateOptimizationSuggestions(perfData: any): string[] {
    const suggestions: string[] = [];

    if (perfData.runtimeStats) {
        const stats = perfData.runtimeStats;

        // FPS 低
        if (stats.fps < 30) {
            suggestions.push('🚨 **幀率過低**: 優先排查 DrawCall、節點數量、複雜計算');
        }

        // DrawCall 過高
        if (stats.drawCall > 100) {
            suggestions.push(`⚠️ **DrawCall 過高 (${stats.drawCall})**: 考慮圖集合併、減少節點、使用合批`);
        }

        // 邏輯耗時高
        if (stats.logicTime > 10) {
            suggestions.push(`⚠️ **邏輯耗時高 (${stats.logicTime}ms)**: 檢查 update 迴圈、物理計算、複雜演算法`);
        }

        // 渲染耗時高
        if (stats.renderTime > 10) {
            suggestions.push(`⚠️ **渲染耗時高 (${stats.renderTime}ms)**: 檢查特效、粒子、陰影、後處理`);
        }

        // Shader 切換頻繁
        if (stats.shaderSwitches > 30) {
            suggestions.push(`💡 **著色器切換頻繁 (${stats.shaderSwitches} 次/幀)**: 嘗試材質合併、排序渲染`);
        }

        // 頂點數過多
        if (stats.vertices > 100000) {
            suggestions.push(`💡 **頂點數過多 (${stats.vertices.toLocaleString()})**: 考慮 LOD、網格簡化、遮擋剔除`);
        }

        // JS Heap 使用率高
        if (stats.jsHeapUsed && stats.jsHeapTotal) {
            const usage = stats.jsHeapUsed / stats.jsHeapTotal;
            if (usage > 0.8) {
                suggestions.push(`🚨 **JS Heap 使用率過高 (${(usage * 100).toFixed(0)}%)**: 檢查記憶體洩漏、及時釋放資源`);
            }
        }
    }

    // 洩漏偵測
    if (perfData.memoryLeakReport && perfData.memoryLeakReport.leakDetected) {
        suggestions.push('🚨 **記憶體洩漏風險**: 使用 heap snapshot 對比定位洩漏物件');
    }

    // 幀時間抖動大
    if (perfData.frameTimeline && Array.isArray(perfData.frameTimeline.frameTimes)) {
        const frameTimes = perfData.frameTimeline.frameTimes;
        const jankCount = frameTimes.filter((v: number) => v > 33).length;
        if (jankCount > frameTimes.length * 0.1) {
            suggestions.push(`⚠️ **卡頓頻繁 (${jankCount} 幀)**: 檢查 GC、非同步載入、物理碰撞`);
        }
    }

    return suggestions;
}
