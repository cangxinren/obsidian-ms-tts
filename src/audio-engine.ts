/**
 * 播放引擎抽象：桌面优先 HTMLAudio，Android WebView 在自动播放被拒绝时
 * 回退到 WebAudio（decodeAudioData），保证手势之后仍能出声。
 */
export interface AudioEngine {
  readonly currentTime: number;
  readonly duration: number;
  unlock(): void;
  load(blob: Blob): Promise<void>;
  start(): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): void;
  dispose(): void;
}

export class HtmlAudioEngine implements AudioEngine {
  private readonly audio: HTMLAudioElement;
  private url: string | null = null;
  private pending: { resolve: () => void; reject: (error: Error) => void } | null = null;
  private onEnded: (() => void) | null = null;
  private onError: (() => void) | null = null;
  private unlocked = false;
  private unlockAudio: HTMLAudioElement | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
  }

  get currentTime(): number {
    const value = this.audio.currentTime;
    return Number.isFinite(value) ? value : 0;
  }

  get duration(): number {
    const value = this.audio.duration;
    return Number.isFinite(value) ? value : 0;
  }

  /** 必须在用户手势的同步调用栈里执行一次。 */
  unlock(): void {
    if (this.unlocked) return;
    try {
      const url = silentWavUrl();
      const silent = new Audio(url);
      silent.muted = true;
      silent.play().then(
        () => {
          this.unlocked = true;
          silent.pause();
          silent.removeAttribute('src');
          this.unlockAudio = null;
          URL.revokeObjectURL(url);
        },
        () => {
          this.unlockAudio = null;
          URL.revokeObjectURL(url);
        },
      );
      this.unlockAudio = silent;
    } catch {
      // 解锁失败时仍尝试直接播放，部分 WebView 允许。
    }
  }

  load(blob: Blob): Promise<void> {
    this.revokeUrl();
    this.url = URL.createObjectURL(blob);
    this.audio.src = this.url;
    this.audio.load();
    return Promise.resolve();
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.cleanupListeners();
      this.pending = { resolve, reject };

      this.onEnded = () => {
        this.cleanupListeners();
        this.resolvePending();
      };
      this.onError = () => {
        this.cleanupListeners();
        this.rejectPending(new Error('音频播放失败'));
      };

      this.audio.addEventListener('ended', this.onEnded, { once: true });
      this.audio.addEventListener('error', this.onError, { once: true });

      this.audio.play().catch((error) => {
        this.cleanupListeners();
        this.rejectPending(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  pause(): void {
    this.audio.pause();
  }

  resume(): Promise<void> {
    return this.audio.play();
  }

  stop(): void {
    this.cleanupListeners();
    this.audio.pause();
    this.audio.removeAttribute('src');
    try {
      this.audio.load();
    } catch {
      // ignore
    }
    this.revokeUrl();
    this.resolvePending();
  }

  dispose(): void {
    this.stop();
    if (this.unlockAudio) {
      this.unlockAudio.pause();
      this.unlockAudio = null;
    }
  }

  private cleanupListeners(): void {
    if (this.onEnded) {
      this.audio.removeEventListener('ended', this.onEnded);
      this.onEnded = null;
    }
    if (this.onError) {
      this.audio.removeEventListener('error', this.onError);
      this.onError = null;
    }
  }

  private resolvePending(): void {
    const pending = this.pending;
    this.pending = null;
    pending?.resolve();
  }

  private rejectPending(error: Error): void {
    const pending = this.pending;
    this.pending = null;
    pending?.reject(error);
  }

  private revokeUrl(): void {
    if (!this.url) return;
    try {
      URL.revokeObjectURL(this.url);
    } catch {
      // ignore
    }
    this.url = null;
  }
}

export class WebAudioEngine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private offset = 0;
  private startedAt = 0;
  private playing = false;
  private pending: { resolve: () => void; reject: (error: Error) => void } | null = null;

  get currentTime(): number {
    if (!this.playing) return this.offset;
    const ctx = this.ctx;
    return ctx ? this.offset + Math.max(0, ctx.currentTime - this.startedAt) : this.offset;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  unlock(): void {
    const ctx = this.context();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    // 在用户手势内播放一小段静音，让 Android 认为音频通道已激活。
    // 1 个采样在部分 WebView 里会被当成空 buffer 丢掉，这里放宽到 0.2 秒。
    try {
      const buffer = ctx.createBuffer(1, Math.max(1, Math.round(ctx.sampleRate * 0.2)), ctx.sampleRate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // 部分 WebView 不支持极短 buffer，忽略即可
    }
  }

  async load(blob: Blob): Promise<void> {
    this.stopSource();
    this.buffer = null;
    this.offset = 0;
    const ctx = this.context();
    await ensureRunning(ctx);
    const data = await blob.arrayBuffer();
    this.buffer = await ctx.decodeAudioData(data);
  }

  start(): Promise<void> {
    if (!this.buffer) return Promise.reject(new Error('音频尚未加载'));
    const ctx = this.context();
    if (ctx.state !== 'running') {
      return Promise.reject(notAllowedError());
    }
    return new Promise((resolve, reject) => {
      this.clearPending();
      this.pending = { resolve, reject };
      this.offset = 0;
      this.playing = true;
      this.startedAt = ctx.currentTime;
      this.startSource();
    });
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.currentTime;
    this.playing = false;
    this.stopSource();
  }

  async resume(): Promise<void> {
    if (this.playing || !this.buffer) return;
    const ctx = this.context();
    await ensureRunning(ctx);
    this.playing = true;
    this.startedAt = ctx.currentTime;
    this.startSource();
  }

  stop(): void {
    this.playing = false;
    this.offset = 0;
    this.stopSource();
    this.buffer = null;
    this.resolvePending();
  }

  dispose(): void {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  private context(): AudioContext {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('当前环境不支持 WebAudio');
      this.ctx = new Ctor();
    }
    return this.ctx;
  }

  private startSource(): void {
    const ctx = this.ctx;
    const buffer = this.buffer;
    if (!ctx || !buffer) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    this.source = source;

    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      if (!this.playing) return;
      this.playing = false;
      this.offset = buffer.duration;
      this.resolvePending();
    };

    try {
      source.start(0, this.offset);
    } catch (error) {
      this.playing = false;
      this.rejectPending(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private stopSource(): void {
    const source = this.source;
    this.source = null;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // ignore
    }
    try {
      source.disconnect();
    } catch {
      // ignore
    }
  }

  private resolvePending(): void {
    const pending = this.pending;
    this.pending = null;
    pending?.resolve();
  }

  private rejectPending(error: Error): void {
    const pending = this.pending;
    this.pending = null;
    pending?.reject(error);
  }

  private clearPending(): void {
    this.pending = null;
  }
}

async function ensureRunning(ctx: AudioContext): Promise<void> {
  if (ctx.state === 'running') return;
  await Promise.race([
    ctx.resume().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  const state: string = ctx.state;
  if (state !== 'running') throw notAllowedError();
}

function notAllowedError(): Error {
  const error = new Error('音频需要用户手势后才能播放，请点按播放按钮重试');
  error.name = 'NotAllowedError';
  return error;
}

function silentWavUrl(): string {
  // 44 字节 WAV 头 + 8 个静音采样（16-bit 单声道 8kHz）。
  const samples = 8;
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  writeAscii(bytes, 0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(bytes, 36, 'data');
  view.setUint32(40, samples * 2, true);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}
