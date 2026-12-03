import { setIcon } from 'obsidian';
import type MsTtsPlugin from './main';
import type { PlayerSnapshot } from './types';

/** 手机端底部迷你播放条：让用户在阅读笔记时也能控制朗读。 */
export class MobileBar {
  private readonly el: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly sentenceEl: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(private readonly plugin: MsTtsPlugin) {
    this.el = document.body.createDiv({ cls: 'ms-tts-mobile-bar is-hidden' });

    const progress = this.el.createDiv({ cls: 'ms-tts-mobile-progress' });
    this.progressFill = progress.createDiv({ cls: 'ms-tts-mobile-progress-fill' });

    const row = this.el.createDiv({ cls: 'ms-tts-mobile-row' });
    const text = row.createDiv({ cls: 'ms-tts-mobile-text' });
    this.titleEl = text.createDiv({ cls: 'ms-tts-mobile-title' });
    this.sentenceEl = text.createDiv({ cls: 'ms-tts-mobile-sentence' });
    text.onclick = () => {
      void this.plugin.activatePlayerView();
    };

    this.playButton = row.createEl('button', {
      cls: 'ms-tts-mobile-button is-primary',
      attr: { 'aria-label': '播放或暂停' },
    });
    setIcon(this.playButton, 'play');
    this.playButton.onclick = (event) => {
      event.stopPropagation();
      this.plugin.togglePlayback();
    };

    const stopButton = row.createEl('button', {
      cls: 'ms-tts-mobile-button',
      attr: { 'aria-label': '停止朗读' },
    });
    setIcon(stopButton, 'square');
    stopButton.onclick = (event) => {
      event.stopPropagation();
      this.plugin.player.stop();
    };

    const openButton = row.createEl('button', {
      cls: 'ms-tts-mobile-button',
      attr: { 'aria-label': '打开完整播放器' },
    });
    setIcon(openButton, 'chevron-up');
    openButton.onclick = (event) => {
      event.stopPropagation();
      void this.plugin.activatePlayerView();
    };

    this.unsubscribers.push(
      this.plugin.player.on('snapshot', (snapshot) => this.render(snapshot)),
      this.plugin.player.on('sentence', () => this.render(this.plugin.player.getSnapshot())),
    );
    this.render(this.plugin.player.getSnapshot());
  }

  destroy(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    document.body.removeClass('ms-tts-bar-visible');
    this.el.remove();
  }

  private render(snapshot: PlayerSnapshot): void {
    const visible =
      snapshot.state === 'loading' ||
      snapshot.state === 'playing' ||
      snapshot.state === 'paused' ||
      snapshot.state === 'error';
    this.el.toggleClass('is-hidden', !visible);
    document.body.toggleClass('ms-tts-bar-visible', visible);
    if (!visible) return;

    this.titleEl.setText(snapshot.title || '语音朗读');
    this.progressFill.style.width = `${Math.round(snapshot.progress * 100)}%`;

    if (snapshot.state === 'loading') {
      this.sentenceEl.setText('正在合成…');
    } else if (snapshot.state === 'error') {
      this.sentenceEl.setText(snapshot.error || '朗读出错，点按重试');
    } else {
      this.sentenceEl.setText(
        snapshot.sentenceText ||
          `第 ${Math.min(snapshot.chunkIndex + 1, snapshot.chunkCount)} / ${snapshot.chunkCount} 段`,
      );
    }

    const playing = snapshot.state === 'playing';
    setIcon(this.playButton, playing ? 'pause' : 'play');
    this.playButton.setAttribute('aria-label', playing ? '暂停' : '播放');
    this.el.toggleClass('is-paused', snapshot.state === 'paused');
    this.el.toggleClass('is-error', snapshot.state === 'error');
  }
}
