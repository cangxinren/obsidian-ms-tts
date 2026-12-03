import { Platform } from 'obsidian';
import type { MsTtsSettings, ProviderId, SecretName, VoiceOption } from './types';
import type { EdgeProvider } from './providers/edge';
import { EdgeRelayProvider } from './providers/edge-relay';
import { DoubaoProvider } from './providers/doubao';
import { OpenAiProvider } from './providers/openai';
import { fetchEdgeVoices } from './edge-voices';
import { RateLimiter } from './rate-limiter';
import { SystemTts } from './system-tts';
import { DOUBAO_VOICES, EDGE_FALLBACK_VOICES, EDGE_NAMES, openAiVoiceOptions } from './voices';
import { TtsError } from './errors';
import { hashText } from './util';

const PROVIDER_LABELS: Record<ProviderId, string> = {
  edge: '微软 Edge 免费语音',
  edgeRelay: 'Edge 中继',
  doubao: '豆包语音',
  openai: 'OpenAI 兼容语音',
  system: '系统语音',
};

export class TtsService {
  private readonly limiter = new RateLimiter({ perMinute: 25, minIntervalMs: 1200 });
  private edge: EdgeProvider | null = null;
  private edgePromise: Promise<EdgeProvider> | null = null;
  private readonly relay: EdgeRelayProvider;
  private readonly doubao: DoubaoProvider;
  private readonly openai: OpenAiProvider;
  private limiterProvider: ProviderId | null = null;

  constructor(
    private readonly getSettings: () => MsTtsSettings,
    private readonly getSecret: (name: SecretName) => string,
  ) {
    this.relay = new EdgeRelayProvider(getSettings, () => this.getSecret('relay'), this.limiter);
    this.doubao = new DoubaoProvider(getSettings, () => this.getSecret('doubao'), this.limiter);
    this.openai = new OpenAiProvider(getSettings, () => this.getSecret('openai'), this.limiter);
  }

  provider(): ProviderId {
    const settings = this.getSettings();
    return Platform.isMobileApp ? settings.mobileProvider : settings.provider;
  }

  providerLabel(provider: ProviderId = this.provider()): string {
    return PROVIDER_LABELS[provider];
  }

  isSystem(): boolean {
    return this.provider() === 'system';
  }

  isConfigured(): boolean {
    const settings = this.getSettings();
    switch (this.provider()) {
      case 'edge':
        return Platform.isDesktopApp && !!settings.edgeVoice;
      case 'edgeRelay':
        return !!settings.relayUrl.trim() && !!settings.edgeVoice;
      case 'doubao':
        return (
          !!settings.doubaoAppId.trim() &&
          !!this.getSecret('doubao').trim() &&
          !!settings.doubaoVoice
        );
      case 'openai':
        return (
          !!this.getSecret('openai').trim() &&
          !!settings.openaiBaseUrl.trim() &&
          !!settings.openaiModel.trim() &&
          !!settings.openaiVoice.trim()
        );
      case 'system':
        return SystemTts.isAvailable();
    }
  }

  async listVoices(): Promise<VoiceOption[]> {
    switch (this.provider()) {
      case 'edge':
      case 'edgeRelay': {
        const voices = await fetchEdgeVoices();
        const provider = this.provider();
        return voices.map((voice) => ({ ...voice, provider }));
      }
      case 'doubao':
        return this.doubao.listVoices();
      case 'openai':
        return this.openai.listVoices();
      case 'system':
        return [];
    }
  }

  fallbackVoices(): VoiceOption[] {
    switch (this.provider()) {
      case 'edge':
      case 'edgeRelay':
        return EDGE_FALLBACK_VOICES;
      case 'doubao':
        return DOUBAO_VOICES;
      case 'openai':
        return openAiVoiceOptions(this.getSettings().openaiModel);
      case 'system':
        return [];
    }
  }

  async synthesize(text: string): Promise<ArrayBuffer> {
    this.syncLimiter();
    switch (this.provider()) {
      case 'edge':
        return (await this.getEdge()).synthesize(text);
      case 'edgeRelay':
        return this.relay.synthesize(text);
      case 'doubao':
        return this.doubao.synthesize(text);
      case 'openai':
        return this.openai.synthesize(text);
      case 'system':
        throw new TtsError('config', '系统语音不通过 TTS 服务合成');
    }
  }

  relayHealth(): Promise<{ ok: boolean; message: string }> {
    return this.relay.health();
  }

  async cacheKey(text: string): Promise<string> {
    const settings = this.getSettings();
    const provider = this.provider();
    const parts: Array<string | number> = [provider, text];

    switch (provider) {
      case 'edge':
        parts.push(settings.edgeVoice, settings.rate, settings.pitch, settings.volume);
        break;
      case 'edgeRelay':
        parts.push(
          settings.relayUrl.replace(/\/+$/, ''),
          settings.edgeVoice,
          settings.rate,
          settings.pitch,
          settings.volume,
        );
        break;
      case 'doubao':
        parts.push(settings.doubaoVoice, settings.doubaoCluster, settings.rate, settings.volume);
        break;
      case 'openai':
        parts.push(settings.openaiBaseUrl, settings.openaiModel, settings.openaiVoice, settings.rate);
        break;
      case 'system':
        parts.push(settings.systemVoiceURI, settings.systemRate, settings.systemPitch);
        break;
    }

    return hashText(parts.join('|'));
  }

  describeVoice(): string {
    const settings = this.getSettings();
    const rate = `${settings.rate.toFixed(2)}x`;
    const provider = this.provider();

    switch (provider) {
      case 'edge':
      case 'edgeRelay': {
        const name = EDGE_NAMES[settings.edgeVoice] ?? settings.edgeVoice;
        const pitch = `${settings.pitch >= 0 ? '+' : ''}${settings.pitch}st`;
        return `${provider === 'edgeRelay' ? '中继 · ' : ''}${name} · ${rate} · ${pitch}`;
      }
      case 'doubao': {
        const voice = DOUBAO_VOICES.find((item) => item.id === settings.doubaoVoice);
        return `${voice?.name ?? settings.doubaoVoice} · ${rate}`;
      }
      case 'openai': {
        const short = settings.openaiVoice.split(':').pop() ?? settings.openaiVoice;
        return `${short} · ${settings.openaiModel} · ${rate}`;
      }
      case 'system':
        return '系统语音';
    }
  }

  /** Edge 直连依赖 Node 的 ws/crypto，只能按需加载，避免手机端启动时执行 require。 */
  private async getEdge(): Promise<EdgeProvider> {
    if (!Platform.isDesktopApp) {
      throw new TtsError('config', 'Edge 直连只支持桌面版，手机请使用「Edge 中继」或硅基流动');
    }
    if (this.edge) return this.edge;
    if (!this.edgePromise) {
      this.edgePromise = import('./providers/edge').then(
        ({ EdgeProvider }) => new EdgeProvider(this.getSettings, this.limiter),
      );
    }
    this.edge = await this.edgePromise;
    return this.edge;
  }

  private syncLimiter(): void {
    const provider = this.provider();
    if (provider === this.limiterProvider) return;
    this.limiterProvider = provider;

    if (provider === 'edge' || provider === 'edgeRelay') {
      this.limiter.configure({ perMinute: 25, minIntervalMs: 1200 });
    } else if (provider === 'doubao') {
      this.limiter.configure({ perMinute: 55, minIntervalMs: 250 });
    } else {
      this.limiter.configure({ perMinute: 60, minIntervalMs: 200 });
    }
  }
}
