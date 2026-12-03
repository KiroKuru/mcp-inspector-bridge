declare global {
    interface Window {
        __MCP_DEBUG__?: boolean;
    }
}

export const Logger = {
    get isDebug(): boolean {
        return window.__MCP_DEBUG__ === true;
    },

    log(...args: any[]) {
        if (this.isDebug) {
            console.log(...args);
        }
    },

    debug(...args: any[]) {
        if (this.isDebug) {
            console.debug(...args);
        }
    },

    info(...args: any[]) {
        if (this.isDebug) {
            console.info(...args);
        }
    },

    warn(...args: any[]) {
        if (this.isDebug) {
            console.warn(...args);
        }
    },

    error(...args: any[]) {
        // 錯誤日誌強制輸出，不被 debug 開關屏蔽
        console.error(...args);
    }
};
