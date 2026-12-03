/**
 * Console 日誌劫持模組（已廢棄）
 *
 * @deprecated v0.1.4 — 日誌採集已遷移至主行程 cdp-log-listener.ts，
 * 透過 Chrome DevTools Protocol (CDP) Runtime.consoleAPICalled
 * 實現零侵入式被動監聽。此檔案保留為空殼佔位函式以相容歷史引用。
 */
export function initConsoleHijacker(): void {
    /* 不再劫持 console.* / cc.* — CDP listener 在主行程接管 */
}

