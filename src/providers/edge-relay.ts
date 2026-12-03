import { requestUrl } from 'obsidian';
import type { MsTtsSettings } from '../types';
import { TtsError } from '../errors';
import type { RateLimiter } from '../rate-limiter';
import { clamp, splitTextForBytes } from '../util';

interface RelayErrorBody {
  error?: string;
  kind?: string;
}

/**
 * Edge 中继：插件只发普通 HTTPS/HTTP 请求，由中继（电脑或 Cloudflare Worker）
 * 用桌面 UA 连接微软 Edge WebSocket。这样手机端也能使用 Edge 免费音色。
 */
export class EdgeRelayProvider {
  constructor(
    private readonly getSettings: () => MsTtsSettings,
    private readonly getToken: () => string,
    private readonly limiter: RateLimiter,
  ) {}

  async synthesize(text: string): Promise<ArrayBuffer> {
    const base = this.baseUrl();
    if (!base) throw new TtsError('config', '请先填写 Edge 中继地址');

    const settings = this.getSettings();
    const voice = settings.edgeVoice || 'zh-CN-XiaoxiaoNeural';
    const pieces = splitTextForBytes(text, 3000);
    const buffers: ArrayBuffer[] = [];

    for (const piece of pieces) {
      await this.limiter.acquire();
      const body = JSON.stringify({
        text: piece,
        voice,
        rate: clamp(settings.rate, 0.5, 2),
        pitch: Math.round(clamp(settings.pitch, -12, 12)),
        volume: Math.round(clamp(settings.volume, 0, 100)),
      });
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = this.getToken().trim();
      if (token) headers.Authorization = `Bearer ${token}`;

      let response;
      try {
        response = await requestUrl({
          url: `${base}/tts`,
          method: 'POST',
          headers,
          body,
          throw: false,
        });
      } catch (error) {
        const message = errorMessage(error);
        if (/cleartext|not permitted|mixed content|ERR_/i.test(message)) {
          throw new TtsError(
            'network',
            `无法连接 Edge 中继：${message}。Android 可能拦截了明文 HTTP，请改用 HTTPS 中继（Cloudflare Worker / cloudflared / Tailscale），或先执行 adb reverse 并填 http://127.0.0.1:8765`,
          );
        }
        throw new TtsError('network', `无法连接 Edge 中继：${message}`);
      }

      if (response.status === 401 || response.status === 403) {
        throw new TtsError('auth', this.readError(response) || 'Edge 中继鉴权失败，请检查 Token');
      }
      if (response.status === 429) {
        this.limiter.noteCooldown(5000);
        throw new TtsError('rate-limit', this.readError(response) || 'Edge 中继请求过于频繁');
      }
      if (response.status === 400 || response.status === 413) {
        throw new TtsError(
          'bad-request',
          this.readError(response) || `Edge 中继拒绝了请求（${response.status}）`,
        );
      }
      if (response.status !== 200) {
        throw new TtsError(
          response.status >= 500 ? 'server' : 'unknown',
          this.readError(response) || `Edge 中继返回错误（${response.status}）`,
        );
      }

      const contentType = String(response.headers?.['content-type'] ?? '').toLowerCase();
      if (contentType.includes('application/json')) {
        throw new TtsError('server', this.readError(response) || 'Edge 中继返回了错误信息而不是音频');
      }

      const buffer = response.arrayBuffer;
      if (!buffer || buffer.byteLength === 0) {
        throw new TtsError('server', 'Edge 中继没有返回音频');
      }
      buffers.push(buffer);
    }

    return concat(buffers);
  }

  async health(): Promise<{ ok: boolean; message: string }> {
    const base = this.baseUrl();
    if (!base) return { ok: false, message: '未填写中继地址' };

    try {
      const response = await requestUrl({
        url: `${base}/health`,
        method: 'GET',
        headers: { Accept: 'application/json' },
        throw: false,
      });
      if (response.status !== 200) {
        return { ok: false, message: `中继健康检查失败（${response.status}）` };
      }
      const data = response.json as { ok?: boolean; version?: string };
      return {
        ok: data?.ok !== false,
        message: data?.version ? `中继可用（v${data.version}）` : '中继可用',
      };
    } catch (error) {
      return { ok: false, message: `无法连接中继：${errorMessage(error)}` };
    }
  }

  private baseUrl(): string {
    const value = this.getSettings().relayUrl.trim().replace(/\/+$/, '');
    if (!value) return '';
    // 允许只填 192.168.1.10:8765，自动补 http://
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`;
  }

  private readError(response: { text?: string; json?: unknown }): string {
    try {
      if (response.json && typeof response.json === 'object') {
        const body = response.json as RelayErrorBody;
        if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
      }
    } catch {
      // ignore
    }
    try {
      if (typeof response.text === 'string') {
        const body = JSON.parse(response.text) as RelayErrorBody;
        if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
      }
    } catch {
      // ignore
    }
    return '';
  }
}

function concat(buffers: ArrayBuffer[]): ArrayBuffer {
  if (buffers.length === 1) return buffers[0];
  const total = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const buffer of buffers) {
    out.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  return out.buffer;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
