/**
 * Cloudflare Worker 版 Edge 中继。
 * 部署后在 Worker 设置里添加加密变量 RELAY_TOKEN，再把 https://<worker>.workers.dev
 * 填入 Obsidian 插件设置 → Edge 中继。
 */
const VERSION = '0.5.0';
const MAX_TEXT = 5000;
const REQUEST_TIMEOUT_MS = 40000;

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '2-143.0.3650.75';
const WIN_EPOCH = 11644473600;
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';
const EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const EDGE_ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';

const MIX1 = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX2 = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];
const imul = Math.imul;
const ror16 = (value) => ((value << 16) | (value >>> 16)) >>> 0;

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json(200, { ok: true, version: VERSION }, headers);
    }

    if (request.method !== 'POST' || url.pathname !== '/tts') {
      return json(404, { error: 'Not found' }, headers);
    }

    const expected = env.RELAY_TOKEN;
    if (!expected) {
      return json(500, { error: 'Worker 未配置 RELAY_TOKEN', kind: 'server' }, headers);
    }
    if (!authorized(request, expected)) {
      return json(401, { error: 'Token 不正确', kind: 'auth' }, headers);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json(400, { error: '请求体不是合法 JSON', kind: 'bad-request' }, headers);
    }

    const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
    if (!text) return json(400, { error: 'text 不能为空', kind: 'bad-request' }, headers);
    if (text.length > MAX_TEXT) {
      return json(400, { error: `text 不能超过 ${MAX_TEXT} 字符`, kind: 'bad-request' }, headers);
    }

    try {
      const audio = await withTimeout(
        synthesizeEdge(text, payload),
        REQUEST_TIMEOUT_MS,
        'Edge 合成超时',
      );
      return new Response(audio, {
        status: 200,
        headers: {
          ...headers,
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      const status = error.status ?? 500;
      return json(
        status,
        { error: error.message ?? '中继内部错误', kind: error.kind ?? 'server' },
        headers,
      );
    }
  },
};

async function synthesizeEdge(text, options) {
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
    buffers.push(await synthesizePiece(buildSSML(piece, voice, prosody)));
  }
  return concat(buffers);
}

async function synthesizePiece(ssml) {
  let skew = 0;
  let lastError = null;

  for (const host of ['classic', 'new']) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await once(host, ssml, skew);
      } catch (error) {
        lastError = error;
        if (error.status === 403 && error.serverDate && attempt === 0) {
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

  if (lastError?.status === 429) {
    const error = new Error('Edge 请求过于频繁，请稍后重试');
    error.status = 429;
    error.kind = 'rate-limit';
    throw error;
  }
  if (lastError?.status === 401 || lastError?.status === 403) {
    const error = new Error('Edge 鉴权失败，接口可能已变更');
    error.status = 502;
    error.kind = 'auth';
    throw error;
  }
  throw lastError ?? new Error('Edge 合成失败');
}

async function once(host, ssml, skew) {
  const connectionId = randomHex(16);
  const token = await secMsGecV2(Date.now() / 1000, skew);
  const url =
    host === 'classic'
      ? `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connectionId}`
      : `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connectionId}`;

  const response = await fetch(url, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: EDGE_ORIGIN,
      'User-Agent': EDGE_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: `muid=${randomHex(16).toUpperCase()};`,
    },
  });

  if (response.status !== 101) {
    const error = new Error(`Edge 握手失败（${response.status}）`);
    error.status = response.status;
    const date = Date.parse(response.headers.get('date') ?? '') / 1000;
    error.serverDate = Number.isFinite(date) ? date : undefined;
    throw error;
  }

  const socket = response.webSocket;
  if (!socket) throw new Error('Worker 未能建立 WebSocket');
  socket.accept();

  return new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    const timer = setTimeout(() => fail(new Error('Edge 合成超时')), 30000);

    const cleanup = () => {
      clearTimeout(timer);
      try {
        socket.close(1000, 'done');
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
      resolve(concat(chunks));
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    socket.addEventListener('message', (event) => {
      const data = event.data;
      if (typeof data === 'string') {
        if (/Path:\s*turn\.end/i.test(data.slice(0, 400))) succeed();
        return;
      }

      const buffer = new Uint8Array(data);
      if (buffer.length < 2) return;
      const headerLength = (buffer[0] << 8) | buffer[1];
      if (buffer.length < headerLength + 2) return;
      const header = new TextDecoder().decode(buffer.subarray(2, 2 + headerLength));
      if (!/Path:\s*audio/i.test(header)) return;
      const payload = buffer.subarray(2 + headerLength);
      if (payload.length) chunks.push(payload.slice());
    });

    socket.addEventListener('error', () => fail(new Error('Edge 连接失败')));
    socket.addEventListener('close', () => {
      if (!settled) fail(new Error('Edge 连接中断'));
    });

    const timestamp = new Date().toUTCString();
    socket.send(
      `X-Timestamp:${timestamp}\r\n` +
        'Content-Type:application/json; charset=utf-8\r\n' +
        'Path:speech.config\r\n\r\n' +
        '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
    );
    socket.send(
      `X-RequestId:${randomHex(16)}\r\n` +
        'Content-Type:application/ssml+xml\r\n' +
        `X-Timestamp:${timestamp}Z\r\n` +
        'Path:ssml\r\n\r\n' +
        ssml,
    );
  });
}

function buildSSML(text, voice, prosody) {
  const locale = voice.split('-').slice(0, 2).join('-') || 'zh-CN';
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}">` +
    `<voice name="${voice}">` +
    `<prosody rate="${prosody.rate}" pitch="${prosody.pitch}" volume="${prosody.volume}">` +
    `${xmlEscape(text)}</prosody></voice></speak>`
  );
}

export async function secMsGecV2(unixSeconds = Date.now() / 1000, clockSkewSeconds = 0) {
  let time = unixSeconds + clockSkewSeconds + WIN_EPOCH;
  time -= time % 300;
  const ticks = Math.round(time * 1e7);
  const message = new TextEncoder().encode(
    `${EDGE_COPYRIGHT}${String(ticks)}${TRUSTED_CLIENT_TOKEN}`,
  );
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', message));
  return `${hex(cs64(message, digest))}-${hex(digest)}`;
}

function cs64(message, digest) {
  const keyA = (readU32LE(digest, 0) | 1) >>> 0;
  const keyB = (readU32LE(digest, 4) | 1) >>> 0;
  const padded = new Uint8Array(Math.ceil(message.length / 8) * 8);
  padded.set(message);

  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const first = readU32LE(padded, offset);
    const second = readU32LE(padded, offset + 4);

    const firstSwap = swapTerm(first, keyA, 0xef0569fb, 0x76f50f34, 0xc3efea97);
    lastSwap = swapTerm(second, keyB, 0xc31713db, 0x1881ce3c, 0x35bd1ec9);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;

    mix = mix4(imul(mix + first, keyA) >>> 0, MIX1);
    mixSum = (mixSum + mix) >>> 0;
    mix = mix4(imul(mix + second, keyB) >>> 0, MIX2);
    mixSum = (mixSum + mix) >>> 0;
  }

  const out = new Uint8Array(8);
  writeU32LE(out, 0, (lastSwap ^ mix) >>> 0);
  writeU32LE(out, 4, (swapSum ^ mixSum) >>> 0);
  return out;
}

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

function readU32LE(bytes, offset) {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeU32LE(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function hex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out.toUpperCase();
}

function randomHex(count) {
  const bytes = crypto.getRandomValues(new Uint8Array(count));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validateVoice(voice) {
  if (typeof voice !== 'string' || !/^[A-Za-z0-9-]{3,80}$/.test(voice)) {
    throw new Error('语音名称不合法');
  }
  return voice;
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

function concat(buffers) {
  const total = buffers.reduce((sum, buffer) => sum + buffer.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const buffer of buffers) {
    out.set(buffer, offset);
    offset += buffer.length;
  }
  return out;
}

function corsHeaders(request) {
  return {
    'Access-Control-Allow-Origin': request.headers.get('origin') ?? '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function authorized(request, expected) {
  const header = request.headers.get('authorization') ?? '';
  const actual = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(message);
      error.status = 504;
      error.kind = 'server';
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
