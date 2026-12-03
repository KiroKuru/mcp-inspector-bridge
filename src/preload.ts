const { ipcRenderer } = require('electron');

// ===== 全域攔截 Web Audio 節點，以旁路擷取遊戲所有的聲音軌道 =====
let globalAudioDestination: any = null;
if (typeof AudioNode !== 'undefined' && AudioNode.prototype) {
    const originalConnect = AudioNode.prototype.connect;
    (AudioNode.prototype as any).connect = function(destination: any, output?: number, input?: number) {
        // 執行原始連線以防破壞實體輸出
        const result = originalConnect.apply(this, arguments as any);
        
        // 當節點連線到揚聲器 (context.destination) 時，雙路連線至我們的錄音節點
        if (destination && this.context && destination === this.context.destination) {
            try {
                if (!globalAudioDestination) {
                    globalAudioDestination = (this.context as any).createMediaStreamDestination();
                }
                originalConnect.call(this, globalAudioDestination);
            } catch (e) {
                // 忽略異常，防重複連線等問題
            }
        }
        return result;
    };
}

/**
 * 注入到 Webview 的預載入腳本 (Preload.js)
 * 在沙盒環境與主/面板行程間充當網橋
 *
 * 【Phase 4 重構】移除了錯誤的 isTopFrame 分流邏輯。
 * Cocos Creator 2.4.x 的預覽頁面沒有子 iframe，cc 引擎直接執行在頂層 window 中。
 * 因此 preload 必須在頂層直接掛載通訊橋 + 注入探針。
 */
window.addEventListener('DOMContentLoaded', () => {
    // ===== 1. 隱藏 Cocos 預覽頁多餘的工具列 =====
    const style = document.createElement('style');
    style.type = 'text/css';
    style.innerHTML = `
        .toolbar { display: none !important; opacity: 0 !important; height: 0 !important; }
        .content { top: 0px !important; bottom: 0px !important; padding: 0 !important; border: none !important; margin: 0 !important; height: 100% !important; }
        body, html { overflow: hidden !important; background: transparent !important; }
        .content, .contentWrap, .wrapper, #GameDiv {
            width: 100% !important;
            height: 100% !important;
            max-width: 100vw !important;
            max-height: 100vh !important;
            overflow: hidden !important;
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
        }
        #GameCanvas {
            max-width: 100% !important;
            max-height: 100% !important;
        }
        *::-webkit-scrollbar {
            display: none !important;
            width: 0 !important;
            height: 0 !important;
        }
    `;
    if (document.head) {
        document.head.appendChild(style);
    }

    // ===== 2. 相容性後備：監聽可能存在的子 iframe 的 postMessage =====
    // 如果未來有舊版 Cocos 預覽頁使用 <iframe id="GameDiv"> 包裹器，
    // 子框架中的探針可以透過 postMessage 跳板到此處轉發。
    window.addEventListener('message', (e) => {
        if (e.data && e.data.__mcp_ipc_proxy) {
            ipcRenderer.sendToHost(e.data.channel, ...e.data.args);
        }
    });

    // ===== 5. 接收面板的跨層巨集通訊 =====
    ipcRenderer.on('macro-command', (_event: any, cmd: string) => {
        // @ts-ignore
        if (typeof window.cc === 'undefined' || !window.cc.game) {
            console.warn('[Webview Preload] 引擎 cc 尚未就緒，忽略指令', cmd);
            return;
        }

        // @ts-ignore
        const engine = window.cc;

        switch (cmd) {
            case 'pause':
                if (engine.game.isPaused()) engine.game.resume();
                else engine.game.pause();
                break;
            case 'step':
                engine.game.step();
                break;
            case 'fps':
                engine.debug.setDisplayStats(!engine.debug.isDisplayStats());
                break;
        }
    });

    // ===== 6. 通用探針注入器 (支援頂級 Window 與任意子 iframe 框架) =====
    const injectProbeIntoTarget = (targetWin: any, targetDoc: Document) => {
        try {
            if (targetWin.__mcpProbeInjected) return;
            targetWin.__mcpProbeInjected = true;

            // 掛載 __mcpInspector 橋接 API
            if (!targetWin.__mcpInspector) {
                targetWin.__mcpInspector = {
                    updateTree: (treeData: string) => {
                        if (targetWin === window) ipcRenderer.sendToHost('update-tree', treeData);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'update-tree', args: [treeData] }, '*');
                    },
                    updateEnv: (envData: any) => {
                        if (targetWin === window) ipcRenderer.sendToHost('update-env', envData);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'update-env', args: [envData] }, '*');
                    },
                    sendLog: (logData: string) => {
                        if (targetWin === window) ipcRenderer.sendToHost('send-log', logData);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'send-log', args: [logData] }, '*');
                    },
                    sendHandshake: (info: any) => {
                        if (targetWin === window) ipcRenderer.sendToHost('handshake', info);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'handshake', args: [info] }, '*');
                    },
                    sendRenderDebuggerPayload: (payload: any) => {
                        if (targetWin === window) ipcRenderer.sendToHost('render-debugger-payload', payload);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'render-debugger-payload', args: [payload] }, '*');
                    },
                    sendNodeSelected: (uuid: string) => {
                        if (targetWin === window) ipcRenderer.sendToHost('node-picker-selected', uuid);
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'node-picker-selected', args: [uuid] }, '*');
                    },
                    sendClearSelection: () => {
                        if (targetWin === window) ipcRenderer.sendToHost('clear-selection');
                        else window.postMessage({ __mcp_ipc_proxy: true, channel: 'clear-selection', args: [] }, '*');
                    }
                };
            }

            const fs = require('fs');
            const path = require('path');
            const crawlerContent = fs.readFileSync(path.join(__dirname, 'probe.js'), 'utf-8');
            const script = targetDoc.createElement('script');
            script.textContent = crawlerContent;
            (targetDoc.head || targetDoc.documentElement).appendChild(script);
        } catch (err) {
            console.error('[Webview Preload] 目標框架注入探針異常:', err);
        }
    };

    // 立即向主視窗注入
    injectProbeIntoTarget(window, document);

    // 持續掃描可能掛載了 cc 引擎的 iframe (相容 2.4.x 的 web-mobile/web-desktop 範本)
    const scanTimer = setInterval(() => {
        try {
            const gameDiv = document.getElementById('GameDiv') as HTMLIFrameElement | null;
            if (gameDiv && gameDiv.contentWindow && gameDiv.contentDocument) {
                injectProbeIntoTarget(gameDiv.contentWindow, gameDiv.contentDocument);
            }
            if (window.frames && window.frames.length > 0) {
                for (let i = 0; i < window.frames.length; i++) {
                    try {
                        const frm = window.frames[i];
                        if (frm && frm.document) {
                            injectProbeIntoTarget(frm, frm.document);
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}
    }, 500);

    setTimeout(() => clearInterval(scanTimer), 10000);

    // ===== 9. 錄影功能底層擷取與生命週期排程 =====
    let mediaRecorder: any = null;
    let recordedChunks: any[] = [];
    let recordAnimFrameId: number | null = null;

    function startRecording(fps: number, scale: number) {
        const MAX_SIZE = 4096; // 4096px 實體邊界截斷保護
        const canvas = document.getElementById('GameCanvas') as HTMLCanvasElement;
        if (!canvas) {
            ipcRenderer.sendToHost('record-error', '未找到遊戲畫板 GameCanvas');
            return;
        }

        let recordStream;
        let isDrawing = true;

        if (scale !== 1.0) {
            const offscreen = document.createElement('canvas');
            let w = canvas.width * scale;
            let h = canvas.height * scale;
            if (w > MAX_SIZE || h > MAX_SIZE) {
                const minRatio = Math.min(MAX_SIZE / w, MAX_SIZE / h);
                w = Math.round(w * minRatio);
                h = Math.round(h * minRatio);
                console.warn(`[Record] 錄製縮放超限，已限縮至最高解析度邊界: ${w}x${h}`);
            }
            offscreen.width = w;
            offscreen.height = h;
            const ctx = offscreen.getContext('2d');
            
            const drawFrame = () => {
                if (!isDrawing) return;
                if (ctx) {
                    ctx.drawImage(canvas, 0, 0, offscreen.width, offscreen.height);
                }
                recordAnimFrameId = requestAnimationFrame(drawFrame);
            };
            drawFrame();

            try {
                recordStream = (offscreen as any).captureStream(fps);
            } catch (e) {
                recordStream = (offscreen as any).captureStream();
            }
        } else {
            try {
                recordStream = (canvas as any).captureStream(fps);
            } catch (e) {
                recordStream = (canvas as any).captureStream();
            }
        }

        // 嘗試混入遊戲聲音軌道
        if (globalAudioDestination && globalAudioDestination.stream) {
            const audioTracks = globalAudioDestination.stream.getAudioTracks();
            if (audioTracks.length > 0) {
                try {
                    const combinedStream = new MediaStream();
                    const videoTracks = recordStream.getVideoTracks();
                    if (videoTracks.length > 0) {
                        combinedStream.addTrack(videoTracks[0]);
                    }
                    combinedStream.addTrack(audioTracks[0]);
                    recordStream = combinedStream;
                } catch (mixErr) {
                    // 默默忽略，不干擾主控台
                }
            }
        }

        recordedChunks = [];
        let options = { mimeType: 'video/webm;codecs=vp9' };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options = { mimeType: 'video/webm;codecs=vp8' };
        }
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options = { mimeType: 'video/webm' };
        }

        try {
            mediaRecorder = new MediaRecorder(recordStream, options);
            mediaRecorder.ondataavailable = (event: any) => {
                if (event.data && event.data.size > 0) {
                    recordedChunks.push(event.data);
                }
            };
            mediaRecorder.onstop = () => {
                isDrawing = false;
                if (recordAnimFrameId) {
                    cancelAnimationFrame(recordAnimFrameId);
                    recordAnimFrameId = null;
                }
                const blob = new Blob(recordedChunks, { type: options.mimeType });
                const reader = new FileReader();
                reader.onload = () => {
                    // Electron 5 sendToHost 採 JSON 序列化，ArrayBuffer 會變成 {}，改轉 base64 字串傳遞
                    const base64 = Buffer.from(reader.result as ArrayBuffer).toString('base64');
                    ipcRenderer.sendToHost('record-complete', base64);
                };
                reader.readAsArrayBuffer(blob);
            };
            mediaRecorder.start(1000);
            ipcRenderer.sendToHost('record-status-changed', { recording: true });
        } catch (e: any) {
            isDrawing = false;
            if (recordAnimFrameId) cancelAnimationFrame(recordAnimFrameId);
            ipcRenderer.sendToHost('record-error', '錄製初始化失敗: ' + e.message);
        }
    }

    function stopRecording() {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
    }

    ipcRenderer.on('record-command', (_event: any, args: any) => {
        const data = typeof args === 'string' ? { action: args } : args;
        if (data.action === 'start') {
            startRecording(data.fps || 30, data.scale || 1.0);
        } else if (data.action === 'stop') {
            stopRecording();
        }
    });
});
