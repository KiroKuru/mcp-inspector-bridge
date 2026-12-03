import * as WebSocket from 'ws';
declare const Editor: any;

const TOOL_IPC_MAP: Record<string, string> = {
    'get_selected_node': 'mcp-query-selected-node',
    'capture_runtime_screenshot': 'mcp-capture-screenshot',
    'get_node_detail': 'mcp-query-node-detail',
    'update_node_property': 'mcp-update-property',
    'get_memory_ranking': 'mcp-query-memory',
    'simulate_input': 'mcp-simulate-input',
    'get_node_tree': 'mcp-query-tree',
    'get_runtime_logs': 'mcp-query-logs',
    'get_runtime_stats': 'mcp-query-stats',
    'install_script': 'mcp-script-install',
    'enable_script': 'mcp-script-enable',
    'disable_script': 'mcp-script-disable',
    'list_scripts': 'mcp-script-list',
    'refresh_preview': 'mcp-refresh-preview',
    // 效能分析工具 (Phase 4)
    'get_frame_timeline': 'mcp-query-frame-timeline',
    'get_memory_timeline': 'mcp-query-memory-timeline',
    'get_memory_leak_report': 'mcp-query-leak-report',
    'reset_performance_baseline': 'mcp-reset-perf-baseline',
};

const CACHE: Record<string, { timestamp: number, data: any }> = {};

function dispatchToPanelWithTimeout(channel: string, args: any, timeoutMs = 3000): Promise<any> {
    return new Promise((resolve, reject) => {
        let isTimeout = false;
        const timer = setTimeout(() => {
            isTimeout = true;
            reject(new Error(`RPC_TIMEOUT: 面板在 ${timeoutMs}ms 內未回應`));
        }, timeoutMs);

        Editor.Ipc.sendToPanel('mcp-inspector-bridge', channel, args, (err: any, res: any) => {
            if (isTimeout) return;
            clearTimeout(timer);
            if (err) reject(err);
            else resolve(res);
        }, timeoutMs + 500); 
    });
}

function handleCaptureScreenshot(ws: WebSocket.WebSocket, reqId: string) {
    const { webContents } = require('electron');
    const allWc = webContents.getAllWebContents();
    const targetWc = allWc.find((wc: any) => {
        const url = wc.getURL();
        return url && url.includes('localhost:') && !url.includes('inspector');
    });

    if (!targetWc) {
        const errText = "未能找到活躍的預覽畫面，請確認預覽面板已開啟。";
        try { Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', { type: 'err', time: new Date().toLocaleTimeString(), content: `[capture_runtime_screenshot]\nError: ${errText}` }); } catch(e) {}
        ws.send(JSON.stringify({
            jsonrpc: "2.0", id: reqId,
            result: { isError: true, content: [{ type: "text", text: errText }] }
        }));
        return;
    }

    const handleImage = (img: any) => {
        if (!img || img.isEmpty()) {
            const errText = "取得畫面為空，可能處於背景";
            try { Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', { type: 'err', time: new Date().toLocaleTimeString(), content: `[capture_runtime_screenshot]\nError: ${errText}` }); } catch(e) {}
            ws.send(JSON.stringify({ jsonrpc: "2.0", id: reqId, result: { isError: true, content: [{ type: "text", text: errText }] }}));
            return;
        }
        const dataUrl = img.toDataURL();
        const base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
        
        try { 
            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', { 
                type: 'res', 
                time: new Date().toLocaleTimeString(), 
                content: `[capture_runtime_screenshot]\nResult: { type: "image", data: "${base64Data.substring(0, 100)}...[截斷:${base64Data.length} chars]" }` 
            }); 
        } catch(e) {}

        ws.send(JSON.stringify({
            jsonrpc: "2.0", id: reqId,
            result: {
                content: [
                    { type: "image", data: base64Data, mimeType: "image/png" },
                    { type: "text", text: "已擷取目前 runtime 遊戲視圖。" }
                ]
            }
        }));
    };

    const result = targetWc.capturePage();
    if (result && typeof result.then === 'function') {
        result.then(handleImage).catch((e: any) => {
            try { Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', { type: 'err', time: new Date().toLocaleTimeString(), content: `[capture_runtime_screenshot]\nError: 截圖異常: ${e.message}` }); } catch(e) {}
            ws.send(JSON.stringify({ jsonrpc: "2.0", id: reqId, result: { isError: true, content: [{ type: "text", text: "截圖異常: " + e.message }] }}));
        });
    } else if (result) {
        handleImage(result);
    }
}

export function startMcpRouter(onStatusChange: (status: any) => void): { close: () => void } {
    let _wss: WebSocket.Server | null = null;
    let _port = 4456;

    const tryListen = () => {
        try {
            _wss = new WebSocket.Server({
                host: '127.0.0.1',
                port: _port,
                // 拒絕帶有 Origin 標頭的連線，防止瀏覽器網頁跨站 WebSocket 劫持 (CSWSH)
                verifyClient: (info: any) => !info.origin && !(info.req && info.req.headers && info.req.headers.origin)
            });
            
            _wss.on('error', (e: any) => {
                if (e.code === 'EADDRINUSE') {
                    _port++;
                    tryListen();
                } else {
                    onStatusChange({ active: false, port: _port, error: e.message || 'Unknown network error' });
                }
            });

            _wss.on('listening', () => {
                onStatusChange({ active: true, port: _port, error: '' });
            });

            _wss.on('connection', (ws) => {
                ws.on('message', async (message) => {
                    try {
                        const data = JSON.parse(message.toString());
                        if (data.type === 'ping') {
                            try {
                                Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                    time: new Date().toLocaleTimeString(),
                                    type: 'req',
                                    content: `[System] ping`
                                });
                            } catch (e) {}

                            const projectPath = Editor.Project.path || 'Unknown';
                            const resPayload = { 
                                type: 'pong',
                                port: _port,
                                projectPath: projectPath,
                                projectName: require('path').basename(projectPath)
                            };

                            try {
                                Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                    time: new Date().toLocaleTimeString(),
                                    type: 'res',
                                    content: `[System] pong\nResult: ${JSON.stringify(resPayload)}`
                                });
                            } catch (e) {}

                            ws.send(JSON.stringify(resPayload));
                            return;
                        }
                    
                    if (data.method === 'tools/call' && data.params) {
                        const name = data.params.name;
                        const args = data.params.args || {};
                        const reqId = data.id || Date.now().toString();

                        try {
                            Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                time: new Date().toLocaleTimeString(),
                                type: 'req',
                                content: `[${name}]\nArgs: ${JSON.stringify(args, null, 2)}`
                            });
                        } catch (e) {}

                        if (name === 'capture_runtime_screenshot') {
                            handleCaptureScreenshot(ws, reqId);
                            return;
                        }

                        const ipcChannel = TOOL_IPC_MAP[name];
                        if (!ipcChannel) {
                            ws.send(JSON.stringify({
                                jsonrpc: "2.0",
                                id: reqId,
                                result: { content: [{ type: "text", text: `Tool unknown: ${name}` }] }
                            }));
                            return;
                        }

                        // ★ get_runtime_logs 優先走主行程 CDP 資料來源（零侵入，無需面板 IPC 中轉）
                        if (name === 'get_runtime_logs') {
                            try {
                                const directRes = await new Promise<any>((resolve, reject) => {
                                    const timer = setTimeout(() => reject(new Error('CDP 日誌查詢逾時')), 3500);
                                    Editor.Ipc.sendToMain(
                                        'mcp-inspector-bridge:query-cdp-logs',
                                        args,
                                        (err: any, data: any) => { clearTimeout(timer); err ? reject(err) : resolve(data); },
                                        4000
                                    );
                                });

                                const contentText = JSON.stringify(directRes.result || directRes, null, 2);
                                // ★ 當日誌為空時附加診斷資訊
                                let finalContent = contentText;
                                if (directRes._debug && (!directRes.result || directRes.result.length === 0)) {
                                    finalContent = JSON.stringify({
                                        logs: directRes.result,
                                        _debug: directRes._debug,
                                        _hint: 'attached=false 表示未找到預覽頁面或 debugger attach 失敗',
                                    }, null, 2);
                                }
                                try {
                                    let resText = finalContent;
                                    if (resText.length > 500) resText = resText.substring(0, 500) + '...[truncated:超長回應已截斷]';
                                    Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                        time: new Date().toLocaleTimeString(),
                                        type: 'res',
                                        content: `[${name}]\nResult: ${resText}`
                                    });
                                } catch (e) {}
                                ws.send(JSON.stringify({ jsonrpc: "2.0", id: reqId, result: { content: [{ type: "text", text: finalContent }] } }));
                                return; // 已處理，不再走面板 IPC
                            } catch (err: any) {
                                // CDP 查詢失敗時回傳錯誤資訊
                                try {
                                    Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                        time: new Date().toLocaleTimeString(),
                                        type: 'err',
                                        content: `[${name}]\nError: ${err.message}`
                                    });
                                } catch (e) {}
                                ws.send(JSON.stringify({
                                    jsonrpc: "2.0", id: reqId,
                                    result: { content: [{ type: "text", text: `CDP 日誌不可用: ${err.message}` }], isError: true }
                                }));
                                return;
                            }
                        }

                        // Check cache for specific frequent queries
                        const cacheKey = `${name}_${JSON.stringify(args)}`;
                        if (name === 'get_node_tree' && CACHE[cacheKey] && Date.now() - CACHE[cacheKey].timestamp < 500) {
                            ws.send(JSON.stringify({ jsonrpc: "2.0", id: reqId, result: CACHE[cacheKey].data }));
                            return;
                        }

                        try {
                            const res = await dispatchToPanelWithTimeout(ipcChannel, args, 3000);
                            let contentText = '';
                            if (!res || res.error) {
                                contentText = JSON.stringify({ error: (res && res.error) || 'Unknown IPC error' });
                            } else {
                                contentText = JSON.stringify(res.result || res, null, 2);
                            }
                            
                            const resultPayload = { content: [{ type: "text", text: contentText }] };
                            
                            if (name === 'get_node_tree') {
                                CACHE[cacheKey] = { timestamp: Date.now(), data: resultPayload };
                            }

                            try {
                                let resText = contentText;
                                if (resText.length > 500) resText = resText.substring(0, 500) + '...[truncated:超長回應已截斷]';
                                Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                    time: new Date().toLocaleTimeString(),
                                    type: (!res || res.error) ? 'err' : 'res',
                                    content: `[${name}]\nResult: ${resText}`
                                });
                            } catch (e) {}

                            ws.send(JSON.stringify({ jsonrpc: "2.0", id: reqId, result: resultPayload }));
                        } catch (err: any) {
                            try {
                                Editor.Ipc.sendToPanel('mcp-inspector-bridge', 'mcp-inspector-bridge:mcp-log', {
                                    time: new Date().toLocaleTimeString(),
                                    type: 'err',
                                    content: `[${name}]\nError: ${err.message}`
                                });
                            } catch (e) {}
                            ws.send(JSON.stringify({
                                jsonrpc: "2.0",
                                id: reqId,
                                result: { content: [{ type: "text", text: `Execution failed: ${err.message}` }] }
                            }));
                        }
                    }
                } catch(e) {}
            });
        });
        } catch(err: any) {
            onStatusChange({ active: false, port: _port, error: err.message || 'Unknown error' });
        }
    };

    tryListen();

    return { 
        close: () => {
            if (_wss) {
                try { _wss.close(); } catch(e) {}
                _wss = null;
            }
        } 
    };
}
