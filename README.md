# 微软语音朗读 · Microsoft TTS Reader

[![GitHub release](https://img.shields.io/github/v/release/cangxinren/obsidian-ms-tts?display_name=tag&sort=semver)](https://github.com/cangxinren/obsidian-ms-tts/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-1.5.0%2B-7C3AED)](https://obsidian.md)
[![Platform](https://img.shields.io/badge/platform-desktop%20%7C%20Android-blue)](#手机端-android--ios)

用 **微软 Edge 免费语音**、**豆包 / 火山引擎** 或 **任意 OpenAI 兼容 TTS** 朗读 Obsidian 笔记。支持选择语音、语速、音调，逐句高亮跟随、音频缓存、播放器、播放列表，以及把整篇 / 批量 / 自定义文本合并导出为一个带歌词的音频文件。**桌面版与 Android / iOS 手机版 Obsidian 均可使用。**

> Read your Obsidian notes aloud with free Microsoft Edge voices, Doubao/Volcengine, or any OpenAI-compatible TTS. Voice selection, speech rate, pitch, sentence highlighting, audio cache, playlists, and merged MP3/WAV export with LRC and embedded lyrics. Works on desktop and mobile Obsidian.

## 功能

- 朗读选区、从光标处朗读、朗读整篇笔记
- 语音列表可搜索、按语言/场景过滤（Edge 全量 300+ 语音）
- 语速 0.5–2.0、音调 -12～+12 半音、音量可调
- 编辑 / 实时预览模式逐句高亮 + 自动滚动
- 播放器：当前句、进度、上一段 / 下一段、暂停 / 继续 / 停止；桌面在右侧栏，手机在主标签页
- 手机底部迷你播放条：不离开笔记就能暂停 / 继续 / 停止 / 打开完整播放器
- 播放模式：顺序、单篇循环、列表循环、随机播放
- 自定义播放列表：多份命名列表、手动添加、文件夹导入、多选笔记，播放时自动打开下一篇笔记
- 音频缓存（IndexedDB，不进入笔记库、不随 OneDrive 同步）
- 导出整篇为 MP3（接口返回 WAV 时自动导出 WAV）
- 合并导出：整篇 / 多选笔记 / 文件夹 / 播放列表 / 自定义文本 → 一个音频文件
- 歌词：同目录 `.lrc` + MP3 内嵌 ID3（标题、艺术家、时长、USLT/SYLT），可直接拷到其他播放器
- 接口失败、断网或未配置密钥时自动切换 Windows 系统语音

## 引擎对比

| 引擎 | 密钥 | 费用 | 中文音色 | 适合场景 |
|---|---|---|---|---|
| 微软 Edge 免费语音 | **不需要** | 免费 | 晓晓、云扬、云健、云希、晓伊、云夏、方言 | 新闻播报、对话教学、日常朗读（**仅桌面**） |
| Edge 中继 | 中继 Token | 免费（需要一台中继机器） | 与 Edge 相同 | 手机使用 Edge 音色（局域网电脑 / Cloudflare Worker） |
| 豆包 / 火山引擎 V1 | AppID + Access Token | 新用户约 2 万字符 / 半年 | BV011/BV012 新闻、BV034/BV033 教学、BV700/BV705 情感 | 新闻播报、课程讲解、长文 |
| OpenAI 兼容 / 硅基流动 | API Key | ¥0.05 / 千字符起 | alex、claire、diana 等 8 个 CosyVoice2 音色 | 通用朗读、对话讲解（**手机默认**） |
| Windows 系统语音 | 不需要 | 免费离线 | 取决于系统中文语音包 | 无网络 / 接口失效兜底（**仅桌面**） |

**音色推荐**

- 新闻播报：Edge「云扬」、豆包 `BV011_streaming`（女）/ `BV012_streaming`（男）
- 对话 / 教学：Edge「晓晓」「云希」「晓伊」「云夏」、豆包 `BV034_streaming`（知性姐姐）/ `BV033_streaming`（温柔小哥）
- 长篇听书：豆包 `BV142_streaming`（沉稳解说男）、Edge「云健」

> **关于 Edge 语音**：它使用微软 Edge 浏览器「大声朗读」接口，免密钥、免费，但不是微软公开 API，微软可能随时调整协议。插件已内置系统语音兜底，失效时请更新插件或切换引擎。
>
> **关于豆包**：豆包没有“完全免费、免密钥”的官方接口。需要使用火山引擎账号、完成实名认证，并创建应用获取 AppID / Access Token；新用户有试用额度。

## 安装

### 从 Release 安装（推荐）

1. 打开 [最新 Release](https://github.com/cangxinren/obsidian-ms-tts/releases/latest)。
2. 下载 `main.js`、`manifest.json`、`styles.css` 三个文件；也可以直接下载 Release 里的 zip 解压使用。
3. 在笔记库中创建目录：

   ```text
   <你的库>/.obsidian/plugins/ms-tts-reader/
   ```

4. 把三个文件放入该目录。
5. Obsidian → 设置 → 第三方插件 → 关闭安全模式 → 刷新 → 启用「微软语音朗读」。
6. 默认使用 Edge 免费语音，**无需配置**；打开笔记点左侧喇叭即可朗读。

### 使用 BRAT 安装

已安装 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 时，添加 Beta 插件：

```text
cangxinren/obsidian-ms-tts
```

BRAT 会从 Release 下载插件文件。

### 手机端（Android / iOS）安装

手机版 Obsidian 推荐用 BRAT 安装，避免手动找库目录：

1. 在手机 Obsidian 安装并启用 [BRAT](https://github.com/TfTHacker/obsidian42-brat)。
2. BRAT → Add Beta Plugin → 输入 `cangxinren/obsidian-ms-tts` → Add Plugin。
3. 设置 → 第三方插件 → 启用「微软语音朗读」。
4. 如果没有 BRAT，也可以把 Release 的三个文件放到手机的 `<库>/.obsidian/plugins/ms-tts-reader/`，再重启 Obsidian。

手机首次打开默认引擎是「OpenAI 兼容 / 硅基流动」，需要填一个 API Key；也可以改用豆包，或配置 Edge 中继使用 Edge 免费音色。详见[手机端使用](#手机端-android--ios)。

### 从源码构建

需要 Node.js 20+：

```bash
git clone https://github.com/cangxinren/obsidian-ms-tts.git
cd obsidian-ms-tts
npm install
npm run build
```

把 `main.js`、`manifest.json`、`styles.css` 复制到 `<你的库>/.obsidian/plugins/ms-tts-reader/`。

仓库内提供了 PowerShell 部署脚本：

```powershell
powershell -NoProfile -File .\scripts\deploy.ps1 -Vault "<你的库路径>"
```

## 使用

| 命令 | 说明 |
|---|---|
| 朗读选区 | 编辑模式读选中文字；阅读模式读页面选中文字 |
| 从光标处朗读 | 从光标位置读到文末 |
| 朗读整篇笔记 | 朗读当前笔记全文 |
| 暂停或继续朗读 | 切换播放状态 |
| 停止朗读 | 停止并清除高亮 |
| 打开朗读播放器 | 桌面打开右侧播放器面板；手机在主标签页打开完整播放器 |
| 复制诊断信息 | 复制平台、WebView 能力、引擎与中继状态（不含密钥和正文） |
| 播放当前播放列表 | 从当前列表第一项开始连续播放 |
| 切换播放模式 | 顺序 / 单篇循环 / 列表循环 / 随机循环切换 |
| 将当前笔记加入播放列表 | 加入当前列表；没有列表时自动创建 |
| 管理播放列表 | 新建、重命名、排序、导入文件夹、多选笔记 |
| 用当前笔记所在文件夹生成播放列表 | 把同文件夹的 Markdown 笔记批量成列 |
| 播放下一条 / 上一条笔记 | 手动切篇 |
| 导出当前笔记为音频 | 快速合成当前整篇并保存（仅音频） |
| 导出音频（整篇 / 批量 / 自定义） | 打开合并导出弹窗，可混合多个来源并生成歌词 |
| 试听当前语音 | 用当前参数朗读一句示例 |

左侧 ribbon 的喇叭图标可直接朗读当前笔记；状态栏显示当前段进度，点击可暂停 / 继续。

### 播放列表与连续播放

播放器面板底部新增一排播放列表控制：

- 上一篇 / 下一篇：在播放列表中切换笔记；
- 模式按钮：顺序 → 单篇循环 → 列表循环 → 随机循环切换；
- 列表按钮：打开播放列表管理。

加入笔记的四种方式：

1. 播放器面板「列表」→「添加当前笔记」，或命令「将当前笔记加入播放列表」；
2. 文件浏览器右键 →「添加到播放列表…」；
3. 播放列表管理 →「导入文件夹」（可勾选包含子文件夹）；
4. 播放列表管理 →「多选笔记」批量挑选，或命令「用当前笔记所在文件夹生成播放列表」。

设置里可开启「自动用所在文件夹成列」：朗读一篇不在列表中的笔记时，自动把同文件夹的笔记作为临时队列。顺序 / 列表循环模式会连续播放，并在需要时自动打开下一篇笔记；随机模式播完整个列表后停止。

### 合并导出与歌词

命令「导出音频（整篇 / 批量 / 自定义）」或播放器面板的下载按钮会打开导出弹窗：

1. 用「当前笔记」「多选笔记」「导入文件夹」「当前播放列表」或「添加自定义文本」把来源加入队列；可上移 / 下移 / 删除，笔记按路径自动去重。
2. 设置文件名、保存目录，以及是否生成 `.lrc`、是否内嵌到 MP3、是否朗读每篇标题。
3. 点击「开始导出」，所有来源会按顺序合成为一个音频文件。

产物：

- 音频：`<文件名>-朗读-<时间>.mp3` 或 `.wav`；默认放在 Obsidian 附件目录。
- 歌词：同名 `.lrc`（UTF-8），主流播放器会自动加载。
- 内嵌：MP3 会写入 ID3v2.3 的标题、艺术家、专辑、时长，以及 `USLT`（整段歌词）与 `SYLT`（逐句同步歌词）；WAV 不支持内嵌，只生成 `.lrc`。

说明：

- 多篇合并默认在每篇开头朗读「《标题》」，形成自然章节；关闭后只在歌词里插入 `【标题】` 行。
- 歌词的段间时间来自每段真实音频时长；段内句子按字符权重估算，通常误差 1–2 秒。设置里开启「逐句合成」后可精确到句（请求数会增加）。
- 不同笔记的音频格式必须一致；若接口返回 MP3/WAV 混合内容，会直接报错而不是生成损坏文件。

## 手机端（Android / iOS）

手机版 Obsidian 是 Capacitor WebView，没有 Node.js，也不能自定义浏览器 WebSocket 的 `User-Agent`。因此：

- **Edge 直连只支持桌面版**；手机要用 Edge 音色，需要「Edge 中继」。
- Windows 系统语音在 Android WebView 中不可用，手机端会自动隐藏。
- 手机默认引擎是 **OpenAI 兼容 / 硅基流动**，只需填 API Key；也可以选豆包或 Edge 中继。
- 手机与桌面的引擎选择分开保存（`mobileProvider` / `provider`），Obsidian Sync 不会把桌面的 Edge 选择覆盖成手机设置。

### 手机推荐配置：硅基流动

1. 在 [硅基流动 API Key 页面](https://cloud.siliconflow.cn/account/ak) 创建 Key。
2. 手机 Obsidian → 设置 → 微软语音朗读 → 引擎选「OpenAI 兼容 / 硅基流动」。
3. Base URL 保持 `https://api.siliconflow.cn/v1`，模型 `FunAudioLLM/CosyVoice2-0.5B`，粘贴 API Key。
4. 选择音色（claire / alex / diana 等），点「测试连接」，再点「试听当前语音」。

### 手机使用 Edge 免费音色：Edge 中继

在电脑上启动中继（Node 20+）：

```bash
cd relay
npm install
node edge-relay.mjs
```

终端会打印局域网地址和 Token。手机与电脑在同一 Wi-Fi 时，在插件里：

1. 引擎选「Edge 中继」；
2. 中继地址填 `http://<电脑局域网 IP>:8765`；
3. 中继 Token 填终端打印的 Token；
4. 点「检查中继」，再刷新语音列表并选择音色。

没有常开电脑时，可把 `relay/cloudflare-worker.js` 部署到 Cloudflare Worker，填写 `https://<worker>.workers.dev` 和 `RELAY_TOKEN`。局域网 HTTP 被 Android 拦截、或 Windows 防火墙把 Wi-Fi 识别为「公用网络」导致手机连不上时，可用 `adb reverse tcp:8765 tcp:8765` 后填 `http://127.0.0.1:8765`（USB 连接期间有效），或使用 cloudflared / Tailscale 提供 HTTPS。

完整部署、防火墙、协议与隐私说明见 [`relay/README.md`](relay/README.md)。

### 手机界面

- 开始朗读后，屏幕底部出现**迷你播放条**：当前句、进度、播放/暂停、停止、打开完整播放器。
- 完整播放器在主标签页打开，不再占用右侧栏遮挡笔记。
- 播放器、播放列表、导出弹窗的按钮按触控尺寸放大，底部操作栏吸附在安全区上方。
- 设置页切换语音/筛选时保留滚动位置，语音搜索框保留焦点。

### 手机已知限制

- **后台播放**：Android 可能限制 WebView 定时器或在锁屏后暂停音频；不承诺后台连续播放。回到前台后如已暂停，点播放条继续。
- **自动播放**：手机端优先使用 WebAudio，并在你点按朗读时解锁；若仍被系统拒绝，会提示「点按播放按钮重试」。
- **明文 HTTP**：Android 可能拦截 `http://` 局域网请求或混合内容；优先使用 HTTPS 中继（Worker / cloudflared / Tailscale）或 `adb reverse`。
- **导出内存**：手机单次导出超过 3 万字会被阻止，超过 1.5 万字会提示，音频超过 100 MB 会中止；建议分篇导出或关闭内嵌歌词。
- **密钥不跨设备同步**：API Key / Token 只保存在本机 Obsidian 用户目录，换设备需要重新填写。
- **阅读模式高亮**：与桌面相同，阅读模式没有 CodeMirror 编辑器，正文内高亮仅在编辑 / 实时预览模式可用。

遇到问题时，在命令面板执行「复制诊断信息」，把结果附到 Issue；诊断不包含 API Key、Token 或朗读正文。

## 各引擎配置

### 微软 Edge 免费语音（默认）

1. 设置 → 微软语音朗读 → 引擎选「微软 Edge 免费语音」。
2. 点「刷新语音列表」，选择语音；新闻推荐「云扬」，对话 / 教学推荐「晓晓」「云希」。
3. 点「试听」，再点「测试连接」确认可用。

无需密钥。若刷新列表失败（网络或微软接口变动），插件会使用内置推荐语音列表。

### Edge 中继

桌面与手机都可使用，主要给无法直连 Edge 的手机：

1. 按 [`relay/README.md`](relay/README.md) 启动本地 Node 中继，或部署 Cloudflare Worker。
2. 设置 → 引擎选「Edge 中继」。
3. 填写中继地址与 Token，点「检查中继」。
4. 刷新语音列表，选择音色后「测试连接」。

中继返回 MP3；插件会按 3000 字节切分长文本，并在中继端再次校验。中继不记录朗读文本，但文本会经过中继进程，因此只应使用自己控制的服务器。

### 豆包 / 火山引擎

1. 打开 [火山引擎语音控制台](https://console.volcengine.com/speech/)，完成实名认证，开通「语音合成」。
2. 创建应用，记录 **APP ID** 与 **Access Token**。
3. 插件设置中引擎选「豆包 / 火山引擎」，填入 AppID、Access Token，Cluster 保持 `volcano_tts`。
4. 选择音色并点「测试连接」。

注意：V1 接口单次文本约 1024 字节，插件会自动按 900 字节切段；V1 不支持音调，也不支持 2.0 音色（`uranus` 系列）。部分音色需要在控制台 0 元下单后才能使用。

### OpenAI 兼容 / 硅基流动

1. 在 [硅基流动 API Key 页面](https://cloud.siliconflow.cn/account/ak) 创建 Key。
2. 插件设置中引擎选「OpenAI 兼容 / 硅基流动」。
3. Base URL 保持 `https://api.siliconflow.cn/v1`，模型 `FunAudioLLM/CosyVoice2-0.5B`，填入 API Key。
4. 选择音色并点「测试连接」。

也可以填写任意 OpenAI 兼容 TTS 服务，Base URL 需包含 `/v1`，voice 按服务文档填写。

### Windows 系统语音

引擎选「Windows 系统语音」，或在其他引擎失败时自动兜底。若没有中文语音，请在 Windows「设置 → 时间和语言 → 语言和区域」安装中文语音包。

## 隐私与安全

- **Edge**：朗读文本发送到微软 Edge 朗读接口；无需密钥。
- **Edge 中继**：朗读文本发送到你自己的中继（电脑或 Cloudflare Worker），再由中继转发给微软；请设置 Token，不要公开无鉴权中继。
- **豆包**：朗读文本发送到火山引擎；需要 AppID / Access Token。
- **OpenAI 兼容**：朗读文本发送到你填写的 API 地址；需要 API Key。
- 密钥默认保存在 Obsidian 用户目录的 `localStorage`，**不写入笔记库**，不会随 OneDrive / remotely-save 同步；也可选择「仅本次会话」。
- 插件不含遥测；不向第三方发送除朗读文本之外的数据。
- 请不要把密钥粘贴进笔记或提交到 Git 仓库。

## 已知限制

- Edge 直连仅支持桌面版；手机使用 Edge 音色必须配置 Edge 中继，且中继机器需要能访问微软接口。
- 手机后台播放受 Android 省电策略影响，锁屏 / 切后台可能暂停；长时间听书建议保持前台或关闭电池优化。
- Edge 语音为非官方接口，2025-12、2026-10 均发生过协议变更；失效时请更新插件（或中继）或切换其他引擎。
- Edge 不支持「说话风格」，只能通过换音色实现新闻 / 教学 / 活泼等语气。
- Edge 与豆包 V1 的逐句高亮依赖字符权重 + 音频时长估算；需要精确高亮可开启「逐句合成」（请求数增加）。
- 豆包 V1 不支持音调，单次请求文本 ≤1024 字节，2.0 音色需走 V3（本插件暂不支持）。
- 部分 OpenAI 兼容接口会忽略音调 / 音量参数。
- 阅读模式无法在正文内高亮（没有 CodeMirror 编辑器），只在播放器面板显示当前句；正文内高亮请使用编辑 / 实时预览模式。
- 播放列表自动续播时会自动打开下一篇笔记，当前编辑界面会随之切换；如需停留原笔记，请使用「单篇循环」或停止播放。
- 导出 MP3 依赖各段 MP3 帧拼接；若接口返回 WAV，会自动改为 WAV 导出。
- 合并导出不做重编码：不同采样率 / 码率的 MP3 直接串联，由播放器处理；WAV 各段参数不一致时会报错。
- 歌词句内时间是按字符权重估算；需要精确到句请开启「逐句合成」。
- WAV 不支持内嵌歌词，仅生成 `.lrc`；Windows 系统语音不支持导出音频。

## 开发

```bash
npm install
npm run dev         # esbuild watch
npm run check       # TypeScript 类型检查
npm run test:mobile # 用移动端 stub 加载 main.js，确认顶层没有 Node require
npm run build       # 类型检查 + 生产构建
```

`relay/` 是独立的中继子项目：

```bash
cd relay
npm install
npm start
```

主要模块：

- `src/providers/edge.ts`：Edge WebSocket、Sec-MS-GEC v2（仅桌面，按需动态加载）
- `src/edge-voices.ts`：web-safe 的 Edge 语音列表（桌面与手机共用）
- `src/providers/edge-relay.ts`：Edge 中继 HTTP 客户端
- `src/providers/doubao.ts`：火山引擎 V1 HTTP（base64）
- `src/providers/openai.ts`：OpenAI 兼容 `/audio/speech`
- `src/tts-service.ts`：平台引擎选择、限流、缓存键、语音描述
- `src/player.ts`：播放状态机、预取、逐句计时、自然播完回调
- `src/audio-engine.ts`：HTMLAudio / WebAudio 播放引擎与自动播放回退
- `src/mobile-bar.ts`：手机底部迷你播放条
- `src/diagnostics.ts`：诊断信息收集与复制
- `relay/edge-core.mjs`：Node 版 Edge 协议
- `relay/edge-relay.mjs`：本地 HTTP 中继
- `relay/cloudflare-worker.js`：Cloudflare Worker 中继
- `scripts/mobile-load-test.mjs`：移动端加载安全检查
- `src/playlist.ts`：播放模式、播放队列、随机顺序、列表增删改
- `src/playlist-modal.ts`：播放列表管理、多选笔记、文件夹选择
- `src/export-modal.ts`：合并导出弹窗、来源队列、自定义文本输入
- `src/text-extract.ts`：Markdown 清洗与分块
- `src/highlighter.ts`：CodeMirror 高亮
- `src/exporter.ts`：导出队列、MP3/WAV 拼接、文件写入
- `src/audio-meta.ts`：MP3 帧解析、WAV `fmt`/`data` 解析、时长估算
- `src/lyrics.ts`：LRC 生成、ID3v2.3（USLT/SYLT）写入

`scripts/edge-tts-test.mjs` 可在 Node 下单独验证 Edge 鉴权与合成（需要 `ws` 依赖）。

## 贡献

欢迎提交 Issue 和 Pull Request。提交前请运行：

```bash
npm run check
npm run build
```

请勿在 Issue、日志或代码中粘贴 API Key / Access Token。

## 许可证

[MIT](LICENSE) © 2026 cangxinren
