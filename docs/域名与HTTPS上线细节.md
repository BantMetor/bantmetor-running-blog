# 从服务器到域名与 HTTPS：Bantmetor 上线细节

这份文档解释“拿到服务器、拿到域名之后，到网站可以正常以 HTTPS 访问”之间发生了什么。

重点不是背命令，而是理解：

```text
域名怎样找到服务器
服务器怎样接收 80/443
Caddy 怎样识别域名
Let’s Encrypt 怎样给域名签发证书
HTTP 为什么跳到 HTTPS
Node 为什么只监听 127.0.0.1:3000
```

---

# 一、当前线上实际状态

以下是 2026-12-08 的实际只读检查结果。

## DNS

```text
bantmetor.com     A 43.128.47.72
www.bantmetor.com A 43.128.47.72
```

权威 DNS：

```text
arcturus.dnspod.net
nurse.dnspod.net
```

这说明域名当前使用 DNSPod 的权威名称服务器。

## 端口与服务

```text
Caddy：监听 80 和 443
Node：只监听 127.0.0.1:3000
```

## HTTP

```text
http://bantmetor.com
  -> 308 Permanent Redirect
  -> https://bantmetor.com/

http://www.bantmetor.com
  -> 308 Permanent Redirect
  -> https://www.bantmetor.com/
```

## HTTPS

```text
https://bantmetor.com      -> 200
https://www.bantmetor.com  -> 200
```

## 证书

两个主机名当前分别使用独立的 Let’s Encrypt 证书：

```text
bantmetor.com
  Subject CN: bantmetor.com
  SAN: DNS:bantmetor.com
  Issuer: Let's Encrypt
  Valid: 2026-12-08 至 2027-03-08 UTC

www.bantmetor.com
  Subject CN: www.bantmetor.com
  SAN: DNS:www.bantmetor.com
  Issuer: Let's Encrypt
  Valid: 2026-12-08 至 2027-03-08 UTC
```

当前 TLS 协议为 TLS 1.3，浏览器证书校验通过。

> “一个证书可以包含多个 DNS SAN”与“Caddy 这里实际签发了两张单域名证书”不矛盾。当前观察到的是两张独立证书。

---

# 二、先分清四个角色

很多人会把下面四件事混成一件：

```text
域名注册商
DNS 服务商
网站服务器
HTTPS 证书
```

实际上它们职责不同。

## 1. 域名注册商

负责：

- 域名归谁；
- 实名与注册期限；
- 决定使用哪组名称服务器。

可以理解为“域名产权登记处”。

## 2. DNS 服务商

负责：

- 保存 A、CNAME、MX、TXT 等记录；
- 回答“这个域名对应哪个 IP”。

当前使用的是 DNSPod。

它是“互联网电话簿的维护后台”。

## 3. 网站服务器

负责真正运行网站。

当前公网 IP：

```text
43.128.47.72
```

它运行 Caddy、Node、SQLite。

## 4. 证书

证明：

```text
你现在连接的 bantmetor.com
确实是 bantmetor.com 背后的服务器
```

当前签发者是 Let’s Encrypt。

完整关系：

```text
域名注册商
  -> 指定 DNSPod 为权威名称服务器
  -> DNSPod 保存 A 记录
  -> A 记录指向服务器 IP
  -> 服务器通过 80/443 提供服务
  -> Caddy 为域名申请证书
```

## 5. 注册、实名和备案不是同一件事

```text
域名注册：取得域名使用权和续费周期
域名实名：按注册局和注册商要求验证主体信息
DNS 解析：决定域名指向哪个 IP
ICP 备案：中国大陆境内互联网信息服务涉及的行政流程
HTTPS 证书：证明当前域名与服务器身份
```

当前服务器位于中国香港，不走中国大陆服务器 ICP 备案前置流程。这不代表域名注册商、DNS 服务商或实际业务没有其他实名、安全和合规要求。

如果以后把网站迁移到中国大陆服务器，域名和主体需要重新按当地要求确认备案事项。

---

# 三、DNSPod 到底在做什么

## 1. DNSPod 不是服务器

你在 DNSPod 添加：

```text
@ -> 43.128.47.72
www -> 43.128.47.72
```

不会把网站文件上传到 DNSPod，也不会在 DNSPod 运行 Node。

它只是在回答：

> 别人问 `bantmetor.com` 在哪里时，应该返回什么地址？

## 2. 为什么域名会“使用 DNSPod”

域名注册商那里需要配置名称服务器，也就是 NS。

当前公共 DNS 查询得到：

```text
arcturus.dnspod.net
nurse.dnspod.net
```

可以理解为：

```text
注册商：这个域名以后问 DNSPod
DNS 查询：去 DNSPod 找记录
DNSPod：bantmetor.com 在 43.128.47.72
```

如果只在 DNSPod 里添加记录，却没有把域名的 NS 指向 DNSPod，那么这些记录可能根本不会被互联网查询到。

## 3. `@` 是什么

DNS 面板中的 `@` 表示根域名：

```text
@ = bantmetor.com
```

因此：

```text
@    A    43.128.47.72
```

等价于：

```text
bantmetor.com  A  43.128.47.72
```

## 4. `www` 是什么

`www` 是根域名下的子域名：

```text
www.bantmetor.com
```

当前它不是 CNAME，而是直接 A 记录：

```text
www  A  43.128.47.72
```

也可以以后改成：

```text
www  CNAME  bantmetor.com
```

但同一记录名不能同时存在冲突的 `A` 与 `CNAME`，否则 DNS 配置无效。

## 5. A 记录是什么

A 记录把域名映射到 IPv4：

```text
域名 -> IPv4
```

当前：

```text
bantmetor.com     -> 43.128.47.72
www.bantmetor.com -> 43.128.47.72
```

## 6. CNAME 与 A 的区别

A：

```text
www -> 43.128.47.72
```

CNAME：

```text
www -> bantmetor.com
       再由 bantmetor.com 的 A 记录得到 IP
```

比喻：

```text
A：直接写电话号码
CNAME：写“请查询另一个联系人的号码”
```

## 7. TTL 是什么

TTL 是 DNS 缓存的“允许继续记住多久”。

浏览器、操作系统、运营商 DNS 都可能缓存查询结果。

因此修改 IP 后：

- 不是全世界瞬间切换；
- 一段时间内可能有人仍访问旧 IP；
- 不同网络切换速度不同。

可以通过：

```powershell
Resolve-DnsName bantmetor.com -Type A -Server 8.8.8.8
Resolve-DnsName www.bantmetor.com -Type A -Server 8.8.8.8
```

或：

```powershell
nslookup bantmetor.com 8.8.8.8
nslookup www.bantmetor.com 8.8.8.8
```

检查。

`Server: dns.google` / `8.8.8.8` 表示查询的是 Google 公共 DNS，而不是只看本机缓存。

---

# 四、从输入域名到找到服务器

假设用户在浏览器输入：

```text
https://bantmetor.com
```

发生顺序大致是：

```text
1. 浏览器检查本机与浏览器自己的 DNS 缓存
2. 没有缓存就询问系统配置的递归 DNS
3. 递归 DNS 查询根域、.com 和权威名称服务器
4. 最终询问 DNSPod
5. DNSPod 返回 43.128.47.72
6. 浏览器向 43.128.47.72:443 发起连接
```

整个过程里，DNS 只负责“找到地址”，不负责传输网页。

找地址和送快递是两件事：

```text
DNS：告诉你目的地在哪
HTTPS：真正建立到目的地的安全连接
```

---

# 五、服务器防火墙与端口在做什么

服务器上有程序监听端口，不代表互联网一定能访问。

需要同时满足：

```text
1. 云平台防火墙允许该端口
2. 服务器内有程序监听该端口
3. DNS 指向这台服务器
```

## 1. 端口 80

用途：

- 普通 HTTP；
- 把用户跳转到 HTTPS；
- Let’s Encrypt 的 HTTP-01 验证可能使用它。

当前由 Caddy 监听。

## 2. 端口 443

用途：

- HTTPS；
- TLS 握手；
- 证书身份验证；
- 正式网页传输；
- Let’s Encrypt 的 TLS-ALPN-01 验证可能使用它。

当前由 Caddy 监听。

## 3. 端口 3000

Node 应用监听：

```text
127.0.0.1:3000
```

`127.0.0.1` 表示只接受服务器内部连接。

完整链路：

```text
公网用户
  -> 43.128.47.72:443
  -> Caddy
  -> 127.0.0.1:3000
  -> Node
```

公网用户不能直接访问 `http://43.128.47.72:3000`。

这是有意的安全设计：Caddy 统一处理 TLS、域名和响应头，Node 只处理应用。

## 4. 如何检查端口

服务器：

```bash
sudo ss -ltnp | grep -E ':(80|443|3000)'
```

预期：

```text
Caddy: *:80
Caddy: *:443
Node/PM2: 127.0.0.1:3000
```

---

# 六、Caddy 的双域名配置到底在表达什么

当前配置：

```text
bantmetor.com, www.bantmetor.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000

	header {
		X-Content-Type-Options "nosniff"
		X-Frame-Options "DENY"
		Referrer-Policy "strict-origin-when-cross-origin"
		-Server
	}
}
```

## 1. 第一行是两个站点地址

```text
bantmetor.com, www.bantmetor.com
```

意思是 Caddy 愿意为这两个 Host 提供服务。

它们不是两张网页，也不是两个 Node 实例。

两个域名最终都进入同一个：

```text
127.0.0.1:3000
```

## 2. Caddy 如何知道用户访问的是哪个域名

HTTPS 握手时浏览器发送 SNI：

```text
我要访问 bantmetor.com
```

或：

```text
我要访问 www.bantmetor.com
```

Caddy 根据 SNI 和 HTTP Host 选择对应站点与证书。

## 3. `encode zstd gzip`

对响应启用压缩，支持时使用 zstd 或 gzip，减少文字资源传输大小。

这不是加密；加密由 TLS 完成。

## 4. `reverse_proxy`

Caddy 接收外部请求后，再作为客户端访问：

```text
http://127.0.0.1:3000
```

这个内部跳转发生在同一台服务器，不经过公网。

## 5. `header`

Caddy 在代理层再添加浏览器安全响应头：

- 禁止内容类型猜测；
- 禁止被其他网站嵌入；
- 限制 Referer；
- 尝试隐藏 Caddy Server 标识。

应用本身还会设置 CSP 和其他安全头。代理层与应用层共同防御。

---

# 七、HTTP 为什么自动跳到 HTTPS

访问：

```text
http://bantmetor.com
```

得到：

```text
HTTP/1.1 308 Permanent Redirect
Location: https://bantmetor.com/
```

## 1. 308 是什么

`308` 表示永久重定向，并保持原请求方法和请求体语义。

浏览器看到后会自动打开：

```text
https://bantmetor.com/
```

## 2. 为什么会自动产生

Caddy 为域名提供 HTTPS 时，会同时管理对应的 HTTP 入口，并把普通 HTTP 导向 HTTPS。

因此不需要在 Node 中手写：

```js
if (!request.secure) redirect(...)
```

## 3. 为什么两个域名各自跳回自己

```text
http://bantmetor.com -> https://bantmetor.com
http://www.bantmetor.com -> https://www.bantmetor.com
```

当前没有把 `www` 统一跳转到根域，也没有反向统一。

也就是两个正式地址都直接提供 200。

如果以后希望只有一个规范地址，可以减少重复内容或品牌混乱，例如：

```text
www.bantmetor.com -> https://bantmetor.com
```

但现在两者同时可用。

---

# 八、Let’s Encrypt 证书是怎样签发的

## 1. 证书解决什么

HTTP 是明文传输。HTTPS 用 TLS 提供：

```text
加密
服务器身份验证
完整性保护
```

证书的作用是把你连接的服务器与域名绑定起来。

## 2. 谁能签发

Let’s Encrypt 是公共证书颁发机构，提供免费、短周期证书。

当前证书有效期为：

```text
2026-12-08 至 2027-03-08
```

约 90 天。

## 3. 为什么证书这么短

短周期可以：

- 降低泄露证书长期被滥用的风险；
- 推动自动续期；
- 更快淘汰不再使用的域名。

代价是必须有可靠的自动续期。

## 4. ACME 是什么

Let’s Encrypt 使用 ACME 协议自动完成：

```text
证明你控制这个域名
  -> 提交证书签名请求
  -> 获得证书
  -> 后续自动续期
```

## 5. 域名验证的常见方式

### HTTP-01

Let’s Encrypt 访问：

```text
http://域名/.well-known/acme-challenge/...
```

预期拿到指定验证值。

因此 DNS 必须指向服务器，80 端口必须可达。

### TLS-ALPN-01

通过 443 的 TLS 握手完成验证。

因此 DNS 正确、443 可达同样重要。

具体使用哪种挑战由客户端流程决定。Caddy 会尝试可行的自动方案。

## 6. 签发成功需要什么

```text
DNS 已指向当前服务器
80/443 至少一条验证路径可达
Caddy 能监听相应端口
域名配置没有拼错
不存在阻止 ACME 的额外代理或防火墙
```

## 7. 当前为什么是两张证书

`bantmetor.com` 的证书 SAN 是：

```text
DNS:bantmetor.com
```

`www.bantmetor.com` 的证书 SAN 是：

```text
DNS:www.bantmetor.com
```

这与“一个多域名证书”不同。

浏览器访问哪个域名，就选择包含该 DNS 名的证书。

## 8. 自动续期

Caddy 会在证书到期前自动尝试续期。

要保证续期成功：

- Caddy 持续运行；
- 80/443 没有被误关；
- DNS 仍然正确；
- 系统时间正确；
- 证书存储目录可写。

不要在证书快过期时才第一次检查自动续期。

---

# 九、浏览器看到的“安全”具体检查了什么

浏览器连接 443 后：

1. 服务器出示证书链；
2. 浏览器验证证书是否由受信 CA 签发；
3. 验证当前域名是否在证书 SAN 中；
4. 验证当前时间是否在有效期内；
5. 验证服务器是否拥有对应私钥；
6. 协商 TLS 加密参数。

当前两条 HTTPS 连接都满足这些条件，因此：

- 无证书警告；
- 地址栏显示安全连接；
- TLS 版本为 1.3。

HTTPS 安全不等于网站所有业务都安全。账号密码、CSRF、权限和数据备份仍然要由应用负责。

---

# 十、Alt-Svc 与 HTTP/3

当前 HTTPS 响应包含：

```text
Alt-Svc: h3=":443"; ma=2592000
```

意思：

```text
服务器告诉浏览器：443 端口还支持 HTTP/3
浏览器以后可以尝试使用 h3 协议
这个提示可缓存约 30 天
```

HTTP/3 基于 QUIC，是传输层优化。

它不是证书，也不是 DNS 记录，不影响“网页内容从哪来”的业务逻辑。

---

# 十一、为什么在 HTTPS 环境下 Cookie 会变成 Secure

项目根据：

```js
request.secure
```

为 Cookie 决定是否添加 Secure。

Caddy 通过本机反向代理把真实协议信息传给 Express，`trust proxy` 让 Express 能正确识别。

当前线上收到的 CSRF Cookie 包含：

```text
HttpOnly
Secure
SameSite=Lax
```

这意味着：

- JavaScript 不能读取；
- 浏览器只在 HTTPS 下发送；
- 跨站自动携带受到限制。

这也是为什么 HTTPS 不是只给地址栏加锁，而是应用安全功能的一部分。

---

# 十二、DNS、Caddy 与证书排错顺序

域名打不开时，不要同时改所有东西。

## 第一步：DNS 是否指向正确服务器

```powershell
nslookup bantmetor.com 8.8.8.8
nslookup www.bantmetor.com 8.8.8.8
```

预期：

```text
43.128.47.72
```

错误时检查 DNSPod：

- 记录是否存在；
- 主机记录 `@` / `www` 是否正确；
- 类型是否 A；
- 值是否为服务器 IP；
- 记录是否停用；
- 域名 NS 是否确实指向 DNSPod。

## 第二步：80/443 是否可达

```powershell
Test-NetConnection bantmetor.com -Port 80
Test-NetConnection bantmetor.com -Port 443
```

检查云防火墙和服务器监听。

## 第三步：Caddy 是否正常

```bash
systemctl is-active caddy
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl status caddy --no-pager
sudo journalctl -u caddy --no-pager -n 100
```

## 第四步：证书是否正常

```powershell
curl.exe -vI https://bantmetor.com/
```

查看：

- 证书主题；
- SAN；
- 签发者；
- 有效期；
- TLS 错误。

## 第五步：Node 是否正常

```bash
pm2 status
curl http://127.0.0.1:3000/healthz
```

如果 HTTPS 能握手但页面 502，问题更可能在 Caddy 到 Node，而不是证书。

---

# 十三、常见误区

## “DNSPod 就是云服务器”

不是。它只提供 DNS 解析，不运行 Node 或数据库。

## “DNS 改了，全世界立刻生效”

不是。TTL 和各级缓存会让变化逐步传播。

## “有域名就有 HTTPS”

不是。域名只是名字。还要 Caddy 监听端口、证书签发、DNS 正确和安全组开放。

## “Caddy 配置了两个域名，就自动有两个网站”

当前两个域名都反代到同一个 Node，只是两个入口。

## “80 端口只用来跳转，所以不需要开放”

不能这样假设。80 当前用于跳转，也可能参与证书验证。

## “443 更安全，所以只开 443”

当前 Caddy 双端口工作正常，不应随意关闭 80。

## “3000 端口关闭等于 Node 停止”

不是。Node 仍在 `127.0.0.1:3000`；只是公网不能直接访问。

## “证书一年有效”

当前 Let’s Encrypt 证书约 90 天，依靠自动续期。

## “HTTPS 后所有输入都安全”

HTTPS 只保护传输。XSS、CSRF、权限、弱密码和数据保护仍由应用负责。

## “修改 DNS 后直接重签证书就行”

证书失败往往还有 DNS 传播、80/443、Caddy 配置或 NS 委派问题。按顺序排查。

---

# 十四、以后更换服务器 IP 的流程

假设从旧 IP 换到新 IP：

```text
1. 新服务器部署并内部健康检查
2. 新服务器 Caddy 能访问 Node
3. 安全组开放 80/443
4. 将 DNSPod 的 @ 和 www A 记录改到新 IP
5. 等待 TTL 与缓存传播
6. 检查两个域名的 A 记录
7. 检查 HTTP 跳转和 HTTPS 证书
8. 保留旧服务器一段时间
9. 确认无流量后关闭旧服务器
```

不要先删旧服务器，再修改 DNS。

否则传播期会出现直接不可用。

---

# 十五、当前完整请求链

```text
用户输入 bantmetor.com
  |
  v
递归 DNS
  |
  v
DNSPod 权威服务器
  arcturus.dnspod.net / nurse.dnspod.net
  |
  v
A 记录：43.128.47.72
  |
  v
服务器云防火墙：80 / 443 放行
  |
  v
Caddy
  |-- 80 -> 308 -> HTTPS
  |-- 443 -> TLS + 证书
  |
  v
127.0.0.1:3000
  |
  v
Node / Express / EJS / SQLite
  |
  v
HTTPS 响应回到浏览器
```

# 一句话总结

DNSPod 负责把域名指向服务器，云防火墙负责让 80/443 到达服务器，Caddy 负责识别域名、申请和续期证书、把 HTTP 导向 HTTPS，并把请求转发给只监听本机 3000 端口的 Node 应用。
