/**
 * 模拟 Android WebView 的 CJS 环境加载 main.js：
 * - 只允许 require('obsidian') 与 @codemirror/*（交给 stub）
 * - 任何 Node 内置模块（crypto/http/stream/...）在顶层被 require 就立即失败
 * 这样可以在不连手机的情况下抓出“启动即崩”的回归。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { builtinModules } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const file = path.join(root, 'main.js');
if (!fs.existsSync(file)) {
  console.error('main.js 不存在，请先运行 npm run build');
  process.exit(1);
}

const builtins = new Set(builtinModules);
const universal = new Proxy(function universal() {}, {
  get(_target, prop) {
    if (prop === 'then') return undefined;
    return universal;
  },
  apply() {
    return universal;
  },
  construct() {
    return {};
  },
});

const platform = {
  isDesktopApp: false,
  isMobileApp: true,
  isAndroidApp: true,
  isPhone: true,
  isTablet: false,
  isIosApp: false,
};
platform.isDesktop = !platform.isMobileApp;

const obsidian = new Proxy(
  {
    Platform: platform,
    requestUrl: async () => ({ status: 200, json: [], arrayBuffer: new ArrayBuffer(0), text: '' }),
    Notice: class Notice {},
    Plugin: class Plugin {},
    ItemView: class ItemView {},
    Modal: class Modal {},
    PluginSettingTab: class PluginSettingTab {},
    Setting: class Setting {},
    MarkdownView: class MarkdownView {},
    TFile: class TFile {},
    TFolder: class TFolder {},
    WorkspaceLeaf: class WorkspaceLeaf {},
    setIcon: () => undefined,
    getIcon: () => null,
    addIcon: () => undefined,
  },
  { get: (target, prop) => (prop in target ? target[prop] : universal) },
);

const tracked = [];
function localRequire(id) {
  tracked.push(id);
  if (id === 'obsidian') return obsidian;
  if (id.startsWith('@codemirror/') || id.startsWith('@lezer/')) return universal;
  if (builtins.has(id) || id.startsWith('node:')) {
    throw new Error(`移动端加载失败：顶层执行了 require("${id}")`);
  }
  return universal;
}

const module = { exports: {} };
const sandbox = {
  module,
  exports: module.exports,
  require: localRequire,
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  URL,
  Blob,
  TextEncoder,
  TextDecoder,
  window: {
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    speechSynthesis: undefined,
  },
  document: { createElement: () => ({ style: {} }), body: {} },
  navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 17) Obsidian' },
};
sandbox.globalThis = sandbox;
sandbox.window.document = sandbox.document;

try {
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, {
    filename: 'main.js',
    timeout: 10000,
  });
} catch (error) {
  console.error(`✗ main.js 在移动端 stub 下加载失败：${error.message}`);
  process.exit(1);
}

if (typeof module.exports.default !== 'function') {
  console.error('✗ main.js 未导出插件默认类');
  process.exit(1);
}

const nodeRequires = tracked.filter((id) => builtins.has(id) || id.startsWith('node:'));
if (nodeRequires.length) {
  console.error(`✗ 检测到 Node 内置模块：${Array.from(new Set(nodeRequires)).join(', ')}`);
  process.exit(1);
}

console.log('✓ main.js 可在移动端 stub 下加载，顶层未执行 Node 内置模块');
