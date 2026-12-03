/**
 * Edge Read Aloud 协议实现（Node 版），供本地中继复用。
 * 仅监听中继服务器；不要在浏览器/手机端直接引用。
 */
import { createHash, randomBytes } from 'node:crypto';
import WebSocket from 'ws';

export const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '2-143.0.3650.75';
const WIN_EPOCH = 11644473600;
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';
const EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const EDGE_ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
const VOICES_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

const MIX1 = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX2 = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];
const imul = Math.imul;
const ror16 = (value) => ((value << 16) | (value >>> 16)) >>> 0;

function swapTerm(word, key, k, s, p) {
  const sum = (imul(word, key) + imul(ror16(word), k)) >>> 0;
  const prod = imul(ror16(sum), s) >>> 0;
  return (imul(ror16(prod), p) + prod) >>> 0;
}

function mix4(value, keys) {
  let result = value;
  for (const key of keys) result = imul(ror16(result), key) >>> 0;
  return result;
}

function cs64(message, digest) {
  const keyA = (digest.readUInt32LE(0) | 1) >>> 0;
  const keyB = (digest.readUInt32LE(4) | 1) >>> 0;
  const padded = Buffer.alloc(Math.ceil(message.length / 8) * 8);
  message.copy(padded);

  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const first = padded.readUInt32LE(offset);
    const second = padded.readUInt32LE(offset + 4);

    const firstSwap = swapTerm(first, keyA, 0xef0569fb, 0x76f50f34, 0xc3efea97);
    lastSwap = swapTerm(second, keyB, 0xc31713db, 0x1881ce3c, 0x35bd1ec9);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;

    mix = mix4(imul(mix + first, keyA) >>> 0, MIX1);
    mixSum = (mixSum + mix) >>> 0;
    mix = mix4(imul(mix + second, keyB) >>> 0, MIX2);
    mixSum = (mixSum + mix) >>> 0;
  }

  const out = Buffer.alloc(8);
  out.writeUInt32LE((lastSwap ^ mix) >>> 0, 0);
  out.writeUInt32LE((swapSum ^ mixSum) >>> 0, 4);
  return out;
}

export function secMsGecV2(unixSeconds = Date.now() / 1000, clockSkewSeconds = 0) {
  let time = unixSeconds + clockSkewSeconds + WIN_EPOCH;
  time -= time % 300;
  const ticks = Math.round(time * 1e7);
  const message = Buffer.from(
    `${EDGE_COPYRIGHT}${String(ticks)}${TRUSTED_CLIENT_TOKEN}`,
    'ascii',
  );
  const digest = createHash('sha256').update(message).digest();
  return `${cs64(message, digest).toString('hex').toUpperCase()}-${digest.toString('hex').toUpperCase()}`;
}

export async function listEdgeVoices() {
  const response = await fetch(VOICES_URL, { headers: { Accept: '*/*' } });
  if (!response.ok) throw new Error(`获取 Edge 语音列表失败（${response.status}）`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('Edge 语音列表格式异常');
  return data;
}

export async function synthesizeEdge(text, options = {}) {
  const voice = validateVoice(options.voice || 'zh-CN-XiaoxiaoNeural');
  const rate = clamp(Number(options.rate ?? 1), 0.5, 2);
  const pitch = Math.round(clamp(Number(options.pitch ?? 0), -12, 12));
  const volume = Math.round(clamp(Number(options.volume ?? 100), 0, 100));
  const prosody = {
    rate: signedPercent((rate - 1) * 100),
    pitch: `${pitch >= 0 ? '+' : ''}${pitch}st`,
    volume: signedPercent(volume - 100),
  };

  const pieces = splitTextForBytes(text, 3000);
  const buffers = [];
  for (const piece of pieces) {
    const ssml = buildSSML(piece, voice, prosody);
    buffers.push(await synthesizePiece(ssml));
  }
  return Buffer.concat(buffers);
}

export function buildSSML(text, voice, prosody) {
  const locale = voiceLocale(voice);
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}">` +
    `<voice name="${voice}">` +
    `<prosody rate="${prosody.rate}" pitch="${prosody.pitch}" volume="${prosody.volume}">` +
    `${xmlEscape(text)}</prosody></voice></speak>`
  );
}

class EdgeHandshakeError extends Error {
  constructor(status, serverDate) {
    super(`Edge handshake failed: ${status}`);
    this.name = 'EdgeHandshakeError';
    this.status = status;
    this.serverDate = serverDate;
  }
}

async function synthesizePiece(ssml) {
  let skew = 0;
  let lastError = null;

  for (const host of ['classic', 'new']) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await once(host, ssml, skew);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (error instanceof EdgeHandshakeError && error.status === 403 && error.serverDate && attempt === 0) {
          const nextSkew = error.serverDate - Date.now() / 1000;
          if (Math.abs(nextSkew - skew) > 1) {
            skew = nextSkew;
            continue;
          }
        }
        break;
      }
    }
  }

  if (lastError instanceof EdgeHandshakeError) {
    if (lastError.status === 429) {
      const error = new Error('Edge 请求过于频繁，请稍后重试');
      error.kind = 'rate-limit';
      throw error;
    }
    if (lastError.status === 401 || lastError.status === 403) {
      const error = new Error('Edge 鉴权失败，接口可能已变更');
      error.kind = 'auth';
      throw error;
    }
    throw new Error(`Edge 握手失败（${lastError.status}）`);
  }
  throw lastError ?? new Error('Edge 合成失败');
}

function once(host, ssml, skew) {
  return new Promise((resolve, reject) => {
    const connectionId = randomBytes(16).toString('hex');
    const token = secMsGecV2(Date.now() / 1000, skew);
    const url =
      host === 'classic'
        ? `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connectionId}`
        : `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connectionId}`;

    const socket = new WebSocket(url, {
      headers: {
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        Origin: EDGE_ORIGIN,
        'User-Agent': EDGE_UA,
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: `muid=${randomBytes(16).toString('hex').toUpperCase()};`,
      },
      handshakeTimeout: 15000,
    });

    const chunks = [];
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      try {
        socket.removeAllListeners();
        socket.terminate();
      } catch {
        // ignore
      }
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!chunks.length) {
        reject(new Error('Edge 未返回音频'));
        return;
      }
      resolve(Buffer.concat(chunks));
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    timer = setTimeout(() => fail(new Error('Edge 合成超时')), 30000);

    socket.on('unexpected-response', (_request, response) => {
      response.resume();
      const dateHeader = response.headers.date;
      const dateValue = Array.isArray(dateHeader) ? dateHeader[0] : dateHeader;
      const parsedDate = dateValue ? Date.parse(dateValue) / 1000 : NaN;
      fail(
        new EdgeHandshakeError(
          response.statusCode ?? 0,
          Number.isFinite(parsedDate) ? parsedDate : undefined,
        ),
      );
    });

    socket.on('open', () => {
      const timestamp = new Date().toUTCString();
      socket.send(
        `X-Timestamp:${timestamp}\r\n` +
          'Content-Type:application/json; charset=utf-8\r\n' +
          'Path:speech.config\r\n\r\n' +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
      );
      const requestId = randomBytes(16).toString('hex');
      socket.send(
        `X-RequestId:${requestId}\r\n` +
          'Content-Type:application/ssml+xml\r\n' +
          `X-Timestamp:${timestamp}Z\r\n` +
          'Path:ssml\r\n\r\n' +
          ssml,
      );
    });

    socket.on('message', (data, isBinary) => {
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (isBinary) {
        if (buffer.length < 2) return;
        const headerLength = buffer.readUInt16BE(0);
        if (buffer.length < headerLength + 2) return;
        const header = buffer.subarray(2, 2 + headerLength).toString('utf8');
        if (!/Path:\s*audio/i.test(header)) return;
        const payload = buffer.subarray(2 + headerLength);
        if (payload.length) chunks.push(Buffer.from(payload));
        return;
      }
      const textFrame = buffer.toString('utf8', 0, Math.min(buffer.length, 400));
      if (/Path:\s*turn\.end/i.test(textFrame)) succeed();
    });

    socket.on('error', (error) => fail(new Error(`Edge 连接失败：${error.message}`)));
    socket.on('close', (code) => {
      if (!settled) fail(new Error(`Edge 连接中断（${code}）`));
    });
  });
}

function validateVoice(voice) {
  if (typeof voice !== 'string' || !/^[A-Za-z0-9-]{3,80}$/.test(voice)) {
    throw new Error('语音名称不合法');
  }
  return voice;
}

function voiceLocale(voice) {
  const parts = voice.split('-');
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : 'zh-CN';
}

function xmlEscape(input) {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function signedPercent(value) {
  const rounded = Math.round(value);
  return `${rounded >= 0 ? '+' : ''}${rounded}%`;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function splitTextForBytes(text, maxBytes) {
  const encoder = new TextEncoder();
  const pieces = [];
  let current = '';
  let bytes = 0;

  for (const char of text) {
    const size = encoder.encode(char).length;
    if (current && bytes + size > maxBytes) {
      const cut = Math.max(
        current.lastIndexOf('。'),
        current.lastIndexOf('！'),
        current.lastIndexOf('？'),
        current.lastIndexOf('；'),
        current.lastIndexOf('，'),
        current.lastIndexOf(' '),
      );
      if (cut >= Math.floor(current.length * 0.4)) {
        pieces.push(current.slice(0, cut + 1));
        current = current.slice(cut + 1);
        bytes = encoder.encode(current).length;
      } else {
        pieces.push(current);
        current = '';
        bytes = 0;
      }
    }
    current += char;
    bytes += size;
  }
  if (current) pieces.push(current);
  return pieces;
}
