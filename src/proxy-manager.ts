/**
 * src/proxy-manager.ts
 * 管理 Webview 獨立 Session (persist:game-preview) 的網路代理設定
 */
const { session } = require('electron');

/**
 * Webview 代理設定項介面
 */
export interface WebviewProxyConfig {
  /** 代理模式: 'system' 跟隨系統, 'direct' 直連, 'custom' 自訂代理 */
  mode: 'system' | 'direct' | 'custom';
  /** 自訂代理伺服器位址，如 http://127.0.0.1:8888 或 socks5://127.0.0.1:1080 */
  server?: string;
  /** 是否繞過本地迴環位址 (localhost / 127.0.0.1) */
  bypassLocalhost: boolean;
}

/** Webview 獨立 Session Partition 名稱 */
const PARTITION_NAME = 'persist:game-preview';

/** 目前已儲存的代理設定快取 */
let currentConfig: WebviewProxyConfig = {
  mode: 'system',
  server: '',
  bypassLocalhost: true,
};

/**
 * 將代理設定套用至 Webview Session
 * @param config 代理設定項
 */
export async function applyWebviewProxy(config: WebviewProxyConfig): Promise<void> {
  const targetSession = session.fromPartition(PARTITION_NAME);

  if (config.mode === 'direct') {
    await targetSession.setProxy({ proxyRules: '' });
  } else if (config.mode === 'system') {
    await targetSession.setProxy({ mode: 'system' });
  } else if (config.mode === 'custom') {
    const bypassRules = config.bypassLocalhost ? 'localhost;127.0.0.1;<loopback>' : '';
    await targetSession.setProxy({
      proxyRules: config.server ? config.server.trim() : '',
      proxyBypassRules: bypassRules,
    });
  }

  currentConfig = {
    ...config,
    server: config.server ? config.server.trim() : '',
  };
}

/**
 * 取得目前已儲存的代理設定
 * @returns WebviewProxyConfig 目前代理設定物件
 */
export function getWebviewProxyConfig(): WebviewProxyConfig {
  return currentConfig;
}
