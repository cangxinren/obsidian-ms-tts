#!/usr/bin/env node
/**
 * 本地 Edge 中继：让 Android Obsidian 通过局域网使用微软 Edge 免费音色。
 *
 * 用法：
 *   npm install
 *   node edge-relay.mjs                 # 默认 8765，自动生成 token
 *   node edge-relay.mjs --port 9000
 *   node edge-relay.mjs --token mytoken
 *   node edge-relay.mjs --no-token      # 仅限完全可信的内网
 *
 * 环境变量：RELAY_TOKEN、PORT。
 */
import http from 'node:http';
import os from 'node:os';
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { synthesizeEdge, listEdgeVoices } from './edge-core.mjs';

const VERSION = '0.5.0';
const MAX_BODY = 64 * 1024;
const MAX_TEXT = 5000;
const REQUEST_TIMEOUT_MS = 45000;

const args = process.argv.slice(2);
const port = Number(getArg('--port') ?? process.env.PORT ?? 8765);
const noToken = args.includes('--no-token');
const token =
  noToken ? '' : (getArg('--token') ?? process.env.RELAY_TOKEN ?? randomBytes(16).toString('hex'));

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('端口不合法');
  process.exit(1);
}

const rate = new Map();

const server = http.createServer((request, response) => {
  void handle(request, response);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Edge 中继 v${VERSION} 已启动`);
  console.log(`  监听：0.0.0.0:${port}`);
  for (const address of lanAddresses()) console.log(`  局域网：http://${address}:${port}`);
  if (token) {
    console.log(`  Token：${token}`);
    console.log('  把地址和 Token 填入 Obsidian 插件设置 → Edge 中继。');
  } else {
    console.log('  警告：已关闭鉴权，仅限完全可信的内网使用。');
  }
  console.log('  Windows 首次运行如无响应，请允许防火墙访问专用网络。');
});

server.on('error', (error) => {
  console.error(`中继启动失败：${error.message}`);
  process.exit(1);
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));

async function handle(request, response) {
  const started = Date.now();
  const origin = request.headers.origin ?? '*';
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Access-Control-Max-Age', '86400');

  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }

  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);

  try {
    if (request.method === 'GET' && url.pathname === '/health') {
      sendJson(response, 200, { ok: true, version: VERSION });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/voices') {
      const voices = await listEdgeVoices();
      sendJson(response, 200, voices);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/tts') {
      if (!authorized(request)) {
        sendJson(response, 401, { error: 'Token 不正确', kind: 'auth' });
        return;
      }
      const ip = request.socket.remoteAddress ?? 'unknown';
      if (!allow(ip)) {
        sendJson(response, 429, { error: '请求过于频繁，请稍后重试', kind: 'rate-limit' });
        return;
      }

      const body = await readBody(request);
      const payload = parsePayload(body);
      const audio = await withTimeout(
        synthesizeEdge(payload.text, payload),
        REQUEST_TIMEOUT_MS,
        'Edge 合成超时',
      );

      response.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': audio.length,
        'Cache-Control': 'no-store',
      });
      response.end(audio);
      log(request, response, started);
      return;
    }

    sendJson(response, 404, { error: 'Not found' });
  } catch (error) {
    const status = error.status ?? 500;
    sendJson(response, status, {
      error: error.message ?? '中继内部错误',
      kind: error.kind ?? (status >= 500 ? 'server' : 'bad-request'),
    });
    log(request, response, started);
  }
}

function authorized(request) {
  if (!token) return true;
  const header = request.headers.authorization ?? '';
  const value = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expected = Buffer.from(token);
  const actual = Buffer.from(value);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function allow(ip) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const entry = rate.get(ip) ?? [];
  const recent = entry.filter((time) => time > windowStart);
  if (recent.length >= 40) {
    rate.set(ip, recent);
    return false;
  }
  recent.push(now);
  rate.set(ip, recent);
  return true;
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        const error = new Error('请求体过大');
        error.status = 413;
        reject(error);
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function parsePayload(body) {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    const error = new Error('请求体不是合法 JSON');
    error.status = 400;
    throw error;
  }
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!text) {
    const error = new Error('text 不能为空');
    error.status = 400;
    throw error;
  }
  if (text.length > MAX_TEXT) {
    const error = new Error(`text 不能超过 ${MAX_TEXT} 字符`);
    error.status = 400;
    throw error;
  }
  return {
    text,
    voice: data.voice,
    rate: data.rate,
    pitch: data.pitch,
    volume: data.volume,
  };
}

function sendJson(response, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  });
  response.end(data);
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

function getArg(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function lanAddresses() {
  const result = [];
  for (const values of Object.values(os.networkInterfaces())) {
    for (const value of values ?? []) {
      if (value.family === 'IPv4' && !value.internal) result.push(value.address);
    }
  }
  return result.length ? result : ['127.0.0.1'];
}

function log(request, response, started) {
  if (request.url === '/health' || request.url === '/voices') return;
  console.log(
    `${new Date().toISOString()} ${request.method} ${request.url} ${response.statusCode} ${Date.now() - started}ms`,
  );
}
