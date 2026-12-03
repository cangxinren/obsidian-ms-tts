# Edge 中继（Edge Relay）

手机版 Obsidian 是 Android WebView，浏览器 WebSocket 不能自定义 `User-Agent`，而微软 Edge 朗读接口会对 Android UA 返回 403；同时手机端也没有 Node 的 `ws`/`crypto`。所以手机要用 Edge 免费音色，需要一台能直连 Edge 的机器做 HTTP 中继。

本目录提供两种中继：

- `edge-relay.mjs`：本地 Node 中继，适合电脑与手机在同一 Wi-Fi，或通过 `adb reverse` / Tailscale 使用。
- `cloudflare-worker.js`：单文件 Cloudflare Worker，适合没有常开电脑、需要 HTTPS 的场景。

> 中继会收到你朗读的文本。请只部署在自己控制的机器上，并始终设置 Token；不要把无鉴权的中继暴露到公网。

## 一、本地 Node 中继

要求 Node.js 20 及以上。

```bash
cd relay
npm install
node edge-relay.mjs
```

启动后终端会打印：

```text
Edge 中继 v0.5.0 已启动
  监听：0.0.0.0:8765
  局域网：http://192.168.1.23:8765
  Token：<随机生成的 32 位十六进制>
  把地址和 Token 填入 Obsidian 插件设置 → Edge 中继。
```

在手机 Obsidian 的插件设置里：

- **中继地址**：填写终端打印的局域网地址（例如 `http://192.168.1.23:8765`）。
- **中继 Token**：填写终端打印的 Token。
- **语音**：选择 Edge 音色。
- 点「检查中继」应提示连接成功。

### 常用参数

| 参数 / 环境变量 | 说明 |
|---|---|
| `--port 8765` / `PORT=8765` | 监听端口，默认 8765 |
| `--token <字符串>` / `RELAY_TOKEN=<字符串>` | 固定 Token；不传则每次启动随机生成 |
| `--no-token` | 关闭鉴权，仅限完全可信的内网 |

示例：

```bash
RELAY_TOKEN=my-long-secret PORT=8765 node edge-relay.mjs
```

### Windows 防火墙

首次启动时 Windows 可能弹出防火墙提示，勾选「专用网络」并允许访问。若没有弹窗且手机连不上：

```powershell
# 以管理员身份运行 PowerShell
New-NetFirewallRule -DisplayName "Edge TTS Relay" -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Private
```

注意：这条规则只对「专用网络」生效。如果 Windows 把当前 Wi-Fi 识别为「公用网络」，需要先把它改成专用：

```powershell
Get-NetConnectionProfile
Set-NetConnectionProfile -InterfaceAlias "WLAN" -NetworkCategory Private
```

确实无法改网络类型时，也可以把规则改成 `-Profile Private,Public`，但不要在咖啡馆、酒店等公共 Wi-Fi 下开放这个端口。

同时确认手机与电脑在同一 Wi-Fi，且路由器没有开启「AP 隔离 / 客户端隔离」。仍不通时可以用 `adb reverse`（见下节），它能绕过防火墙。

### 手机连不上的排查

1. 电脑浏览器打开 `http://127.0.0.1:8765/health`，应返回 `{"ok":true,"version":"0.5.0"}`。
2. 手机浏览器打开 `http://<电脑局域网 IP>:8765/health`。若打不开，是网络/防火墙问题，不是插件问题。
3. Android 可能拦截明文 HTTP（`ERR_CLEARTEXT_NOT_PERMITTED`）或 HTTPS 页面加载 `http://` 资源（mixed content）。优先使用下面的 HTTPS 方案。

### 无需同一 Wi-Fi：adb reverse

用 USB 连接手机并开启 USB 调试：

```bash
adb reverse tcp:8765 tcp:8765
```

然后在插件里把中继地址填成 `http://127.0.0.1:8765`。这样流量走 USB，不经过 Wi-Fi，也不受路由器隔离影响。断开 USB 后需要重新执行。

### HTTPS 隧道（推荐日常使用）

- **cloudflared**：

  ```bash
  cloudflared tunnel --url http://127.0.0.1:8765
  ```

  终端会给出一个 `https://xxx.trycloudflare.com` 地址，填入插件即可。临时域名每次重启都会变化。
- **Tailscale Serve**：电脑和手机都加入同一 tailnet，然后：

  ```bash
  tailscale serve --bg 8765
  ```

  使用 Tailscale 提供的 HTTPS 地址。
- **Caddy / Nginx + 证书**：有公网域名时反代到 `127.0.0.1:8765`，并只允许自己的设备访问。

## 二、Cloudflare Worker

Worker 通过 `fetch(..., { headers: { Upgrade: 'websocket' } })` 建立出站 WebSocket，用 WebCrypto 生成 `Sec-MS-GEC`，不需要服务器。

### 部署（Dashboard）

1. 打开 Cloudflare Dashboard → Workers & Pages → Create Worker。
2. 把 `cloudflare-worker.js` 的内容粘贴进去，部署。
3. 在 Worker 的 Settings → Variables and Secrets 添加加密变量：
   - 名称：`RELAY_TOKEN`
   - 值：一段足够长的随机字符串（建议 32 位以上）
4. 把 Worker 地址（`https://<name>.<subdomain>.workers.dev`）和 Token 填入插件。

### 部署（Wrangler）

```bash
npm install -g wrangler
wrangler login
wrangler deploy relay/cloudflare-worker.js --name ms-tts-relay
wrangler secret put RELAY_TOKEN --name ms-tts-relay
```

### 验证

```bash
curl https://<worker>.workers.dev/health
# {"ok":true,"version":"0.5.0"}

curl -X POST https://<worker>.workers.dev/tts \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"text":"你好，这是一次测试。","voice":"zh-CN-XiaoxiaoNeural"}' \
  --output test.mp3
```

若返回 403/502，多半是 Cloudflare 改写了出站 `User-Agent`，导致 Edge 拒绝握手。此时改用本地 Node 中继或部署在 VPS 上的 Node 中继。

免费计划对 Worker 有每日请求数和 CPU 时间限制；单次合成通常远低于限制，但不要公开给他人使用。自定义域名需要在 Cloudflare 中绑定并开启代理。

## 三、HTTP 协议

插件与中继之间的协议很简单，便于自行实现其他语言的中继。

```http
GET /health
→ 200 {"ok":true,"version":"0.5.0"}
```

```http
POST /tts
Authorization: Bearer <token>
Content-Type: application/json

{"text":"...","voice":"zh-CN-XiaoxiaoNeural","rate":1,"pitch":0,"volume":100}
→ 200 audio/mpeg
→ 4xx/5xx {"error":"...","kind":"auth|rate-limit|bad-request|server"}
```

字段说明：

| 字段 | 类型 | 说明 |
|---|---|---|
| `text` | string | 必填，单次不超过 5000 字符 |
| `voice` | string | Edge 语音短名，如 `zh-CN-XiaoxiaoNeural` |
| `rate` | number | 0.5–2，默认 1 |
| `pitch` | number | -12–12 半音，默认 0 |
| `volume` | number | 0–100，默认 100 |

错误响应：

- `401`：Token 缺失或不正确。
- `400`：JSON 非法、`text` 为空或过长。
- `429`：请求过于频繁。
- `502`：Edge 鉴权失败/接口变更。
- `504`：合成超时。

中继不会记录朗读文本，只记录方法、路径、状态码与耗时。插件会按 3000 字节切分长文本，中继自身也会再切分一次，返回拼接后的 MP3。

## 四、隐私与安全

- 文本会明文经过中继进程；本地中继不落盘，Worker 不写日志。
- Token 只保存在 Obsidian 本地设置/localStorage，不会写进笔记或 Git。
- 局域网 HTTP 下 Token 可能被同网段嗅探；日常使用请优先 HTTPS（Worker、Tailscale、cloudflared）。
- 不要把中继地址和 Token 发到公开群组或截图里。
