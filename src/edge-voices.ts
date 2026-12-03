import { requestUrl } from 'obsidian';
import type { VoiceOption } from './types';
import { TtsError } from './errors';
import { normalizeEdgeVoices } from './voices';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const VOICES_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

/**
 * Edge 语音列表走普通 HTTPS，手机端也能访问（实测 Android UA 返回 200）。
 * 只有合成用的 WebSocket 会按 UA 拒绝 Android。
 */
export async function fetchEdgeVoices(): Promise<VoiceOption[]> {
  let response;
  try {
    response = await requestUrl({
      url: VOICES_URL,
      method: 'GET',
      headers: { Accept: '*/*' },
      throw: false,
    });
  } catch (error) {
    throw new TtsError('network', `无法连接 Edge 语音列表：${errorMessage(error)}`);
  }

  if (response.status !== 200) {
    throw new TtsError('network', `获取 Edge 语音列表失败（${response.status}）`);
  }

  const data = response.json;
  if (!Array.isArray(data)) {
    throw new TtsError('unknown', 'Edge 语音列表格式异常');
  }
  return normalizeEdgeVoices(data as unknown[]);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
