const { reactive } = require('vue');

export const globalState = reactive({
    cocosInfo: null as any,
    nodeTree: null as any,
    lastTreeUpdate: 0 as number,
    isFallbackMode: false as boolean,
    showFallbackWarning: false as boolean,
    devToolsError: null as string | null,
    nodeDetail: null as any,
    isGamePaused: false as boolean,
    isNarrow: false as boolean,
    webviewSrc: '' as string,
    profiler: {
        tick: {
            fps: 0,
            avgFps: 0,
            fps1pLow: 0,
            fps01pLow: 0,
            drawCall: 0,
            logicTime: 0,
            renderTime: 0,
            totalMemory: 0,
            nodeCount: 0,
            gpuTime: 0,
            shaderSwitches: 0,
            textureBinds: 0,
            vertices: 0,
            triangles: 0,
            physicsTime: 0,
            jsHeapUsed: 0,
            jsHeapTotal: 0
        },
        memoryStats: null as any,
        expandedBundles: {} as any,
        frameTimeline: {
            frameTimes: [] as number[],
            capacity: 600,
            lastUpdate: 0
        },
        memoryTimeline: {
            history: [] as Array<{ time: number; jsHeapUsed: number; jsHeapTotal: number; totalMemory: number; nodeCount: number }>,
            capacity: 150,
            lastUpdate: 0
        },
        leakDetection: {
            leakDetected: false,
            confidence: 0,
            trend: 'stable' as 'stable' | 'increasing' | 'decreasing' | 'insufficient_data',
            slopeKBPerSample: 0,
            rSquared: 0,
            sampleCount: 0,
            details: '',
            lastCheck: 0
        },
        shaderTextureDetails: {
            shaderCount: 0,
            textureCount: 0,
            shaders: [] as Array<{ id: string, count: number, perFrame: number, perSec: number, lastUsed: number }>,
            textures: [] as Array<{ id: string, count: number, perFrame: number, perSec: number, size: string, lastUsed: number }>,
            summary: { shaderPerFrame: 0, shaderPerSec: 0, texturePerFrame: 0, texturePerSec: 0 },
            lastUpdate: 0
        }
    },
    renderDebugger: {
        snapshots: [] as any[],
        batchBreaks: [] as any[]
    },
    isInspectorHovered: false as boolean,
    isInspectorFocused: false as boolean,
    isEditorSceneActive: false as boolean,
    isNodePickerActive: false as boolean,
    mcpStatus: { active: false, port: 4456, error: '', projectName: '', projectPath: '' } as { active: boolean, port: number, error: string, projectName: string, projectPath: string },
    previewPort: 7456 as number,
    uiScale: 1.0 as number,
    baseFontSize: 13 as number,
    inspectorLayout: 'horizontal' as 'horizontal' | 'vertical',
    mcpClientList: [] as any[],
    mcpSelectedClientId: 0 as number,
    mcpPayload: '' as string,
    mcpScanning: false as boolean,
    mcpInjectLog: '' as string,
    mcpLogs: [] as Array<{time: string, type: 'req'|'res'|'err', content: string}>,
    // 使用者腳本系統
    scriptList: [] as Array<{
        name: string;
        version: string;
        description: string;
        author: string;
        grants: string[];
        status: 'running' | 'stopped' | 'error';
        errorMsg: string;
        toolCount: number;
        installedAt: number;
        fileName: string;
    }>,
    scriptEditorVisible: false as boolean,
    scriptEditorContent: '' as string,
    scriptEditorFileName: '' as string,
    /** 執行模式：'preview' (預覽模式) | 'build' (Build 模式) | 'custom' (自訂頁面) */
    runMode: 'preview' as 'preview' | 'build' | 'custom',
    /** 自訂 URL 頁面位址 */
    customUrl: '' as string,
    /** 是否正在進行模式切換（用於防抖與重置保護） */
    isSwitchingMode: false as boolean,
    /** Build 模式下是否成功偵測到 Web 建置套件產物 */
    isBuildPackageFound: true as boolean,
});

/** 取得 webview 的 WebContents ID（相容 Electron 5 的 getWebContents().id 與 Electron 7+ 的 getWebContentsId()） */
export function getWebContentsIdCompat(wv: any): number {
    if (!wv) throw new Error('WebView not ready');
    if (typeof wv.getWebContentsId === 'function') return wv.getWebContentsId();
    if (typeof wv.getWebContents === 'function') {
        const wc = wv.getWebContents();
        if (wc && typeof wc.id === 'number') return wc.id;
    }
    throw new Error('WebView not ready');
}
