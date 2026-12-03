import { type App, Modal, Notice, Platform } from 'obsidian';
import type MsTtsPlugin from './main';
import type { CacheStats } from './cache';
import type { SecretName } from './types';

export interface DiagnosticError {
  at: string;
  kind?: string;
  message: string;
}

export interface DiagnosticReport {
  generatedAt: string;
  plugin: { id: string; version: string; minAppVersion?: string };
  app: { version?: string; platform: Record<string, boolean> };
  environment: {
    userAgent: string;
    language: string;
    online: boolean;
    secureContext: boolean;
    screen: string;
    devicePixelRatio: number;
    timezone: string;
  };
  capabilities: {
    webSocket: boolean;
    cryptoSubtle: boolean;
    indexedDB: boolean;
    audio: {
      htmlAudio: boolean;
      audioContext: boolean;
      webkitAudioContext: boolean;
      mp3: string;
      wav: string;
    };
    speechSynthesis: { object: boolean; voiceCount: number };
  };
  settings: {
    provider: string;
    effectiveProvider: string;
    edgeVoice: string;
    relayUrl: string;
    rate: number;
    pitch: number;
    volume: number;
    keyStorage: string;
    mobile: boolean;
    systemVoices: number;
  };
  secrets: { doubao: boolean; openai: boolean; relay: boolean };
  relay?: {
    url: string;
    ok?: boolean;
    message?: string;
    error?: string;
  };
  cache?: CacheStats;
  storage?: { usage?: number; quota?: number };
  recentErrors: DiagnosticError[];
}

interface PluginHost {
  manifest: { id: string; version: string; minAppVersion?: string };
  app: App;
  settings: MsTtsPlugin['settings'];
  tts: MsTtsPlugin['tts'];
  cache: MsTtsPlugin['cache'];
  recentErrors: DiagnosticError[];
  getSecret(name: SecretName): string;
}

export async function collectDiagnostics(plugin: PluginHost): Promise<DiagnosticReport> {
  const settings = plugin.settings;
  const provider = plugin.tts.provider();
  const capabilities = collectCapabilities();
  const relayUrl = redactUrl(settings.relayUrl);
  const report: DiagnosticReport = {
    generatedAt: new Date().toISOString(),
    plugin: {
      id: plugin.manifest.id,
      version: plugin.manifest.version,
      minAppVersion: plugin.manifest.minAppVersion,
    },
    app: {
      version: (plugin.app as unknown as { version?: string }).version,
      platform: {
        desktop: Platform.isDesktopApp,
        mobile: Platform.isMobileApp,
        android: Platform.isAndroidApp,
        ios: Platform.isIosApp,
        phone: Platform.isPhone,
        tablet: Platform.isTablet,
      },
    },
    environment: {
      userAgent: navigator.userAgent,
      language: navigator.language,
      online: navigator.onLine,
      secureContext: window.isSecureContext,
      screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}`,
      devicePixelRatio: window.devicePixelRatio ?? 1,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    capabilities,
    settings: {
      provider: settings.provider,
      effectiveProvider: provider,
      edgeVoice: settings.edgeVoice,
      relayUrl,
      rate: settings.rate,
      pitch: settings.pitch,
      volume: settings.volume,
      keyStorage: settings.keyStorage,
      mobile: Platform.isMobileApp,
      systemVoices: capabilities.speechSynthesis.voiceCount,
    },
    secrets: {
      doubao: !!plugin.getSecret('doubao'),
      openai: !!plugin.getSecret('openai'),
      relay: !!plugin.getSecret('relay'),
    },
    cache: await safeCacheStats(plugin),
    storage: await safeStorageEstimate(),
    recentErrors: plugin.recentErrors.slice(-10),
  };

  if (settings.relayUrl.trim()) {
    try {
      const result = await withTimeout(plugin.tts.relayHealth(), 5000);
      report.relay = { url: relayUrl, ok: result.ok, message: result.message };
    } catch (error) {
      report.relay = { url: relayUrl, error: describeError(error) };
    }
  }

  // 不在诊断里暴露任何密钥内容，只报告是否已填写。
  return report;
}

export function formatDiagnostics(report: DiagnosticReport): string {
  const lines: string[] = [];
  lines.push('# 微软语音朗读 · 诊断信息');
  lines.push('');
  lines.push(`- 生成时间：${report.generatedAt}`);
  lines.push(`- 插件版本：${report.plugin.version}（最低 Obsidian ${report.plugin.minAppVersion ?? '未知'}）`);
  lines.push(`- Obsidian 版本：${report.app.version ?? '未知'}`);
  const flags = Object.entries(report.app.platform)
    .filter(([, value]) => value)
    .map(([key]) => key)
    .join(', ');
  lines.push(`- 平台：${flags || '未知'}`);
  lines.push(`- 引擎：${report.settings.effectiveProvider}（桌面设置：${report.settings.provider}）`);
  lines.push(`- 已配置密钥：豆包 ${yesNo(report.secrets.doubao)}，OpenAI ${yesNo(report.secrets.openai)}，中继 ${yesNo(report.secrets.relay)}`);
  const relayNote = report.relay?.message
    ? `（${report.relay.message}）`
    : report.relay?.error
      ? `（${report.relay.error}）`
      : '';
  lines.push(`- 中继：${report.relay?.url || '未填写'}${relayNote}`);
  lines.push('');
  lines.push('## 环境');
  lines.push('');
  lines.push(`- UA：${report.environment.userAgent}`);
  lines.push(`- 语言：${report.environment.language}；在线：${yesNo(report.environment.online)}；安全上下文：${yesNo(report.environment.secureContext)}`);
  lines.push(`- 屏幕：${report.environment.screen} @${report.environment.devicePixelRatio}x；时区：${report.environment.timezone}`);
  lines.push('');
  lines.push('## 能力探测');
  lines.push('');
  lines.push(`- WebSocket：${yesNo(report.capabilities.webSocket)}`);
  lines.push(`- crypto.subtle：${yesNo(report.capabilities.cryptoSubtle)}`);
  lines.push(`- IndexedDB：${yesNo(report.capabilities.indexedDB)}`);
  lines.push(`- HTMLAudio：${yesNo(report.capabilities.audio.htmlAudio)}；AudioContext：${yesNo(report.capabilities.audio.audioContext)}；webkitAudioContext：${yesNo(report.capabilities.audio.webkitAudioContext)}`);
  lines.push(`- 可播放：MP3 ${report.capabilities.audio.mp3 || '未知'}，WAV ${report.capabilities.audio.wav || '未知'}`);
  lines.push(`- speechSynthesis：${yesNo(report.capabilities.speechSynthesis.object)}，语音数 ${report.capabilities.speechSynthesis.voiceCount}`);
  if (report.cache) {
    lines.push(`- 音频缓存：${report.cache.count} 条，${formatBytes(report.cache.bytes)}`);
  }
  if (report.storage) {
    lines.push(`- 存储估算：已用 ${formatBytes(report.storage.usage ?? 0)} / 配额 ${formatBytes(report.storage.quota ?? 0)}`);
  }
  if (report.recentErrors.length) {
    lines.push('');
    lines.push('## 最近错误');
    lines.push('');
    for (const entry of report.recentErrors) {
      lines.push(`- ${entry.at}${entry.kind ? ` [${entry.kind}]` : ''}：${entry.message}`);
    }
  }
  lines.push('');
  lines.push('## 原始数据');
  lines.push('');
  lines.push('```json');
  lines.push(JSON.stringify(report, null, 2));
  lines.push('```');
  return lines.join('\n');
}

export async function copyDiagnostics(plugin: PluginHost): Promise<void> {
  const report = await collectDiagnostics(plugin);
  const text = formatDiagnostics(report);
  const copied = await copyText(text);
  if (copied) {
    new Notice('诊断信息已复制到剪贴板', 5000);
    return;
  }
  new DiagnosticModal(plugin.app, text).open();
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续尝试旧接口
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-1000px';
    textarea.style.left = '-1000px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

class DiagnosticModal extends Modal {
  constructor(
    app: App,
    private readonly text: string,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText('诊断信息');
    const hint = this.contentEl.createEl('p', {
      text: '自动复制失败，请长按或全选下方内容后手动复制。',
    });
    hint.addClass('ms-tts-diagnostic-hint');
    const textarea = this.contentEl.createEl('textarea', { cls: 'ms-tts-diagnostic-text' });
    textarea.value = this.text;
    textarea.readOnly = true;
    textarea.rows = 20;
    textarea.addEventListener('focus', () => textarea.select());
    const footer = this.contentEl.createDiv({ cls: 'ms-tts-modal-actions' });
    const selectButton = footer.createEl('button', { text: '全选' });
    selectButton.addEventListener('click', () => {
      textarea.focus();
      textarea.select();
    });
    const closeButton = footer.createEl('button', { text: '关闭' });
    closeButton.addClass('mod-cta');
    closeButton.addEventListener('click', () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function collectCapabilities(): DiagnosticReport['capabilities'] {
  let mp3 = '';
  let wav = '';
  let htmlAudio = false;
  try {
    const audio = document.createElement('audio');
    htmlAudio = typeof audio.canPlayType === 'function';
    if (htmlAudio) {
      mp3 = audio.canPlayType('audio/mpeg');
      wav = audio.canPlayType('audio/wav');
    }
  } catch {
    // ignore
  }

  let speechObject = false;
  let voices = 0;
  try {
    speechObject = !!window.speechSynthesis;
    voices = window.speechSynthesis?.getVoices().length ?? 0;
  } catch {
    // ignore
  }

  const cryptoObject = window.crypto as Crypto | undefined;
  return {
    webSocket: typeof WebSocket !== 'undefined',
    cryptoSubtle: !!cryptoObject?.subtle,
    indexedDB: typeof indexedDB !== 'undefined',
    audio: {
      htmlAudio,
      audioContext: typeof AudioContext !== 'undefined',
      webkitAudioContext:
        typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
        'undefined',
      mp3,
      wav,
    },
    speechSynthesis: { object: speechObject, voiceCount: voices },
  };
}

async function safeCacheStats(plugin: PluginHost): Promise<CacheStats | undefined> {
  try {
    return await withTimeout(plugin.cache.stats(), 3000);
  } catch {
    return undefined;
  }
}

async function safeStorageEstimate(): Promise<{ usage?: number; quota?: number } | undefined> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    return estimate ? { usage: estimate.usage, quota: estimate.quota } : undefined;
  } catch {
    return undefined;
  }
}

function redactUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '（无法解析的地址）';
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('诊断请求超时')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) window.clearTimeout(timer);
  });
}

function yesNo(value: boolean): string {
  return value ? '是' : '否';
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}
