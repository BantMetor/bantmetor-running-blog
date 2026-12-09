# Bantmetor 底层代码精读：从主干到枝干

## 阅读范围

这份文档按“整体 → 模块 → 函数 → 语句”的顺序解释当前项目。

目标不是让你背代码，而是每看到一段代码，都知道：

1. 这一行在当前函数里做什么；
2. 当前函数在模块里做什么；
3. 当前模块属于哪条业务路线；
4. 这条路线在整个网站里处于什么位置。

### 逐行覆盖范围

完整展开：

- `src/server.js`
- `src/auth.js`
- `src/db.js`
- `src/posts.js`
- `src/app.js`
- `src/ai.js`
- 项目自己编写的浏览器脚本；
- EJS 页面和 AI 组件；
- 测试的主要结构；
- PM2、Caddy 与备份脚本。

集中解释：

- `import` 语句涉及的第三方库；
- Express、EJS、Marked、KaTeX、SQLite 的内部实现；
- 重复的 HTML 属性；
- CSS 中重复的颜色、间距和响应式规则；
- KaTeX 官方压缩样式。

这符合“工作栈约定代码不深挖”的要求：项目怎样使用这些库会讲清楚，但不会把第三方库源码重新抄一遍。

---

# 第一部分：整体意识

## 1. 一句话说明项目

Bantmetor 是一个 Node.js 单体站点：

```text
同一个 Express 进程同时提供：

黑洞入口
博客文章
账号登录
点赞评论
AI 对话代理
```

持久状态放在两类地方：

```text
content/posts/*.md -> 文章
data/tasks.db      -> 用户、会话、点赞、评论
```

浏览器状态放在另一类地方：

```text
localStorage   -> 主题、AI 角色位置
sessionStorage -> 当前标签页 AI 对话
Cookie         -> 会话、CSRF、AI API Key
```

## 2. 全站调用主干

```text
server.js
  |
  +-- 读取配置
  +-- 打开 SQLite
  +-- 创建管理员
  +-- 调用 app.js: createApp()
  +-- 监听端口

app.js
  |
  +-- 中间件
  +-- auth.js
  +-- db.js
  +-- posts.js
  +-- ai.js
  +-- EJS views
```

## 3. 四类请求

### 读取博客

```text
浏览器
  -> app.get("/blog/:slug")
  -> posts.findPost()
  -> db.getPostEngagement()
  -> views/post.ejs
```

### 登录

```text
浏览器表单
  -> app.post("/login")
  -> auth.verifyPassword()
  -> db.findUserByUsername()
  -> db.createSession()
  -> Cookie
```

### 点赞和评论

```text
浏览器提交
  -> CSRF 中间件
  -> request.user
  -> 业务权限
  -> db.toggleLike/createComment/hideComment
```

### AI

```text
浏览器 fetch
  -> app.js 挂载 /api/ai
  -> ai.js
  -> DeepSeek
  -> JSON
  -> 浏览器脚本
```

后面每段代码都属于其中一条路线。

---

# 第二部分：`src/server.js`——整个程序的点火顺序

## 1. 它在项目中的位置

`server.js` 是 Node 进程入口。

它不处理网页路由，也不绘制界面。它负责“让整个系统从静态代码变成运行中的服务”。

可以把整个站点想成一家店：

- `server.js`：开门营业、确认钥匙、启动员工；
- `app.js`：前台转接；
- `db.js`：档案室；
- `posts.js`：内容编辑室；
- EJS：宣传板模板；
- 浏览器脚本：现场灯光和互动装置。

## 2. 导入语句

```js
import { createApp } from "./app.js";
import { createTaskRepository } from "./db.js";
```

### `createApp`

它是 Web 应用工厂。

`server.js` 自己不创建几百个路由，而是把“组装好的数据库对象”交给 `createApp`。

比喻：

```text
server.js 负责开店；
createApp 负责把前台、路由、模板全部装进店里。
```

### `createTaskRepository`

名字保留了早期任务清单历史，但当前 Repository 已经包含用户、会话、点赞和评论。

它创建数据库连接与数据方法。

## 3. 导入认证工具

```js
import {
  hashPassword,
  normalizeUsername,
  validatePassword,
  validateUsername,
} from "./auth.js";
```

这四项只在启动阶段用于管理员配置：

- 整理管理员用户名；
- 检查用户名；
- 检查密码；
- 生成哈希。

普通用户登录时由 `app.js` 再调用认证模块。

## 4. 读取运行配置

```js
const host = process.env.HOST || "0.0.0.0";
```

决定服务绑定哪个网络地址。

本地默认可被局域网访问；生产 PM2 配置覆盖为：

```text
127.0.0.1
```

### 端口

```js
const port = Number.parseInt(process.env.PORT || "3000", 10);
```

环境变量始终是字符串，所以转换成十进制整数。

### 数据库路径

```js
const databasePath = process.env.DB_PATH || "data/tasks.db";
```

生产环境指向：

```text
/srv/task-ledger/data/tasks.db
```

### 管理员账号

```js
const adminUsername = normalizeUsername(process.env.ADMIN_USERNAME);
const adminPassword = process.env.ADMIN_PASSWORD || "";
```

用户名统一去掉首尾空白；密码默认空字符串。

### 会话天数

```js
const configuredSessionDays = Number.parseInt(
  process.env.SESSION_DAYS || "7",
  10,
);
```

默认 7 天，后面再乘成毫秒。

## 5. 管理员配置的成对校验

```js
if (Boolean(adminUsername) !== Boolean(adminPassword)) {
  throw new Error("ADMIN_USERNAME 和 ADMIN_PASSWORD 必须同时配置。");
}
```

`Boolean()` 把值压成“有/没有”。

这行比较：

```text
有用户名但没有密码 -> true !== false -> 报错
有密码但没有用户名 -> false !== true -> 报错
都没有             -> false = false   -> 通过
都有               -> true = true     -> 通过
```

比喻：

```text
保险箱有钥匙却没有密码，
或者有密码却没有钥匙，
都不允许进入正式状态。
```

## 6. 管理员账号格式校验

```js
if (adminUsername) {
  const usernameError = validateUsername(adminUsername);
  const passwordError = validatePassword(adminPassword);
```

只有配置了用户名时才检查。

两条校验返回空字符串表示通过，返回文字表示失败。

```js
  if (usernameError || passwordError) {
    throw new Error(`管理员配置无效：${usernameError || passwordError}`);
  }
}
```

JavaScript 中空字符串是假值，所以：

```text
任意一个错误不为空 -> 进入 if
两个都为空         -> 跳过
```

模板字符串优先显示用户名错误；没有时显示密码错误。

## 7. 会话天数校验

```js
if (!Number.isInteger(configuredSessionDays) || configuredSessionDays < 1) {
  throw new Error("SESSION_DAYS 必须是大于等于 1 的整数。");
}
```

两个条件任意一个成立就拒绝：

- 不是整数；
- 小于 1。

这防止 `0`、负数、`NaN` 等异常配置产生立即失效或不可预测的会话。

## 8. 打开数据库

```js
const repository = createTaskRepository(databasePath);
```

这一行在整体中非常关键：

```text
在监听端口之前，
先把后续所有账号和互动操作需要的数据接口准备好。
```

如果数据库打开或建表失败，Node 进程根本不会开始接受请求。

## 9. 创建或同步管理员

```js
if (adminUsername) {
  const admin = await repository.ensureAdminUser(
    adminUsername,
    await hashPassword(adminPassword),
  );
  console.log(`管理员账号已就绪：${admin.username}`);
}
```

执行顺序：

1. `hashPassword` 生成慢哈希；
2. `ensureAdminUser` 查账号是否存在；
3. 存在则更新密码并设为管理员；
4. 不存在则创建管理员；
5. 输出用户名，但不输出密码或哈希。

### 为什么这里可以 `await`

`server.js` 是 ES Module，Node 24 支持顶层 `await`。所以可以在启动监听前等待异步密码哈希完成。

比喻：

```text
店长必须在正式开门前完成管理员证件制作，
不能等客人进门后管理员才慢慢出现。
```

## 10. 清理过期会话

```js
repository.deleteExpiredSessions(new Date().toISOString());
```

数据库保存会话过期时间，但过期记录不会自动从表中消失。每次启动主动清理一次。

此处比较的是 ISO 时间字符串。格式统一时，字符串排序和真实时间顺序一致。

## 11. 创建 Web 应用

```js
const app = createApp({
  repository,
  sessionTtlMs: configuredSessionDays * 24 * 60 * 60 * 1000,
});
```

把两样东西注入 Web 层：

- `repository`：所有数据库能力；
- `sessionTtlMs`：会话有效期。

乘式：

```text
天数 × 24 小时 × 60 分钟 × 60 秒 × 1000 毫秒
```

这是依赖注入的简单用法。`app.js` 不自己读取数据库路径，因此测试可以传入临时数据库。

## 12. 监听端口

```js
const server = app.listen(port, host, () => {
  console.log(`Bantmetor 已启动：http://localhost:${port}`);
  console.log(`数据库位置：${repository.path}`);
});
```

`listen` 做三件事：

1. 请求操作系统绑定地址与端口；
2. 成功后调用回调；
3. 返回 HTTP Server 对象。

日志只用于本地显示。生产真正入口是 Caddy 反向代理后的域名。

## 13. 有序关闭

```js
function shutdown(signal) {
  console.log(`${signal}：正在关闭 Bantmetor……`);
  server.close(() => {
    repository.close();
    process.exit(0);
  });
}
```

关闭顺序：

```text
停止接收新连接
  -> 等已有连接结束
  -> 关闭 SQLite
  -> 成功退出
```

如果先关数据库，正在处理的请求可能突然访问已关闭连接。

比喻：

```text
先挂“停止入场”牌，
等现有顾客办完，
最后关档案室和店门。
```

## 14. 监听信号

```js
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
```

SIGINT 常见于 `Ctrl+C`，SIGTERM 常见于 PM2 停止进程。

`server.js` 到这里完成主线：**配置 → 数据库 → 管理员 → Express → 端口 → 有序退出**。

---

# 第三部分：`src/auth.js`——身份系统的工具箱

## 1. 它在全站中的位置

`auth.js` 不直接渲染页面，也不直接定义登录路由。

它提供可复用工具：

```text
用户名规范化
用户名/密码校验
密码哈希与验证
随机令牌
Cookie 读取与安全参数
登录后安全跳转
限流器
```

`server.js` 和 `app.js` 都使用它。

比喻：

```text
auth.js 是 passport office 的印章、密码机和规则手册；
app.js 才是真正接待登录者的窗口。
```

## 2. 加密工具导入

```js
import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
```

分别负责：

| API | 作用 |
| --- | --- |
| `randomBytes` | 生成密码盐和随机令牌 |
| `scrypt` | 慢密码哈希 |
| `createHash` | 对会话令牌做 SHA-256 |
| `timingSafeEqual` | 恒定时间比较 |

这是一个约定 API，不展开 OpenSSL 内部实现。

## 3. 把回调函数变成 Promise

```js
const scrypt = promisify(scryptCallback);
```

Node 原生 `crypto.scrypt` 使用回调风格。`promisify` 包装后可以：

```js
await scrypt(...)
```

这样登录和注册路由的异步流程更清楚。

## 4. 用户名正则

```js
const usernamePattern = /^[\p{Letter}\p{Number}_-]{3,24}$/u;
```

逐段：

- `^...$`：整个字符串必须匹配；
- `\p{Letter}`：Unicode 文字；
- `\p{Number}`：Unicode 数字；
- `_-`：下划线或连字符；
- `{3,24}`：长度；
- `u`：启用 Unicode 模式。

它允许中文、拉丁文字和其他 Unicode 字母，不局限于 ASCII。

## 5. Cookie 名称和有效期

```js
export const SESSION_COOKIE = "bm_session";
export const CSRF_COOKIE = "bm_csrf";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CSRF_TTL_MS = 24 * 60 * 60 * 1000;
```

`export` 表示其他模块可复用同一常量，避免 everywhere 手写字符串造成拼写不一致。

会话 7 天，CSRF 24 小时。

## 6. 用户名规范化

```js
export function normalizeUsername(value) {
  return typeof value === "string" ? value.trim() : "";
}
```

如果输入不是字符串，直接变空字符串；是字符串则去掉首尾空白。

在整体中，这是“进入校验之前先统一形状”。

## 7. 用户名校验

```js
if (!username) {
  return "请输入用户名。";
}
```

先拒绝空值。

```js
if (!usernamePattern.test(username)) {
  return "用户名需要 3–24 个字符，只能包含文字、数字、下划线或连字符。";
}
```

再测试格式。

```js
return "";
```

空字符串表示“没有错误”。调用方因此可以写：

```js
const error = validateUsername(...);
if (error) ...
```

## 8. 密码校验

```js
if (typeof password !== "string" || password.length < 10) {
  return "密码至少需要 10 个字符。";
}
```

非字符串或少于 10 个 UTF-16 单元都拒绝。

```js
if (Array.from(password).length > 128) {
  return "密码最多 128 个字符。";
}
```

上限用 Unicode 字符数计算，防止超长输入消耗无意义的哈希资源。

## 9. 创建密码哈希

```js
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}
```

### `salt`

每位用户独立随机盐，防止相同密码得到相同存储结果。

### `scrypt`

从密码和盐派生 64 字节密钥。它故意消耗更多计算，增加攻击者批量猜测成本。

### 返回格式

```text
算法$盐$派生结果
```

使用 `base64url` 避免普通 Base64 的 `+`、`/`、`=` 在传输和配置中出现麻烦。

比喻：

```text
密码不是直接放进保险柜，
而是先用每人独有的随机配方加工，
保险柜里只留加工结果。
```

## 10. 验证密码

```js
if (typeof storedHash !== "string") {
  return false;
}
```

防御异常数据。

```js
const [algorithm, saltValue, hashValue] = storedHash.split("$");
```

拆成三个部分。

```js
if (algorithm !== "scrypt" || !saltValue || !hashValue) {
  return false;
}
```

只接受当前算法且结构完整的记录。

```js
const salt = Buffer.from(saltValue, "base64url");
const expected = Buffer.from(hashValue, "base64url");
const actual = await scrypt(password, salt, expected.length);
```

用数据库中的盐和原始期望长度重新派生候选值。

```js
return expected.length === actual.length && timingSafeEqual(expected, actual);
```

先比较长度，再恒定时间比较内容。

普通字符串比较一旦发现第一个不同字节就可能提前返回；`timingSafeEqual` 让耗时更稳定，减少时间侧信道。

```js
} catch {
  return false;
}
```

损坏的 Base64 或异常派生数据不能让登录接口抛出 500。

## 11. 随机令牌

```js
export function createOpaqueToken() {
  return randomBytes(32).toString("base64url");
}
```

32 个随机字节，约 256 位熵，转换成 URL 安全字符串。

用于：

- 会话令牌；
- CSRF token。

它不是可读用户 ID，而是不可预测的随机凭据。

## 12. 令牌形状检查

```js
export function isOpaqueToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(value);
}
```

先确认是字符串，再只接受 URL 安全字符和预期长度。

这能快速排除空值、乱码和异常超长 Cookie。

## 13. 会话令牌哈希

```js
export function hashOpaqueToken(value) {
  return createHash("sha256").update(value).digest("hex");
}
```

浏览器保存原始令牌，数据库保存 SHA-256。

为什么这里用快哈希而不是 `scrypt`：

> 令牌本身已经是 256 位随机值，不可通过字典猜测；每次请求都要查会话，需要使用快速哈希。

## 14. CSRF 恒定时间比较

```js
if (!isOpaqueToken(left) || !isOpaqueToken(right)) {
  return false;
}
```

任一侧格式不对立即拒绝。

```js
const leftBuffer = Buffer.from(left);
const rightBuffer = Buffer.from(right);
```

转换成字节。

```js
return (
  leftBuffer.length === rightBuffer.length &&
  timingSafeEqual(leftBuffer, rightBuffer)
);
```

长度不同直接失败；长度相同再做恒定时间比较。

在整体中，它保护所有 POST/DELETE 的 CSRF 中间件。

## 15. Cookie 读取器

```js
const cookieHeader = request.headers.cookie;
```

浏览器把所有 Cookie 放在一个分号分隔字符串里。

```js
if (!cookieHeader) {
  return "";
}
```

没有 Cookie 就返回空。

```js
for (const part of cookieHeader.split(";")) {
```

逐个 Cookie 片段扫描。

```js
const separator = part.indexOf("=");
if (separator === -1) continue;
```

没有等号的片段不是合法 `name=value`。

```js
const key = part.slice(0, separator).trim();
if (key !== name) continue;
```

只保留请求的名字。

```js
try {
  return decodeURIComponent(part.slice(separator + 1).trim());
} catch {
  return "";
}
```

解码值；恶意或损坏的百分号编码不会让请求崩溃。

比喻：

```text
request.headers.cookie 是一个塞满标签的信封；
readCookie 只抽出写着指定名字的那张。
```

## 16. 会话 Cookie 选项

```js
return {
  httpOnly: true,
  sameSite: "lax",
  secure: request.secure,
  path: "/",
  maxAge,
};
```

- `httpOnly`：浏览器 JavaScript 不能读取；
- `sameSite: "lax"`：常见跨站导航保留体验，同时降低跨站自动携带；
- `secure`：HTTPS 请求时才设置 Secure；
- `path: "/"`：全站页面都能带上会话；
- `maxAge`：过期时间。

生产域名已经使用 HTTPS，所以实际 Cookie 会带 Secure。

## 17. 安全返回地址

```js
export function safeReturnTo(value, fallback = "/blog") {
```

用于“登录后回到你刚才所在页面”。

```js
if (
  typeof value === "string" &&
  value.startsWith("/") &&
  !value.startsWith("//") &&
  !value.includes("\\")
)
```

只允许单斜杠开头的站内路径。

拒绝：

```text
//evil.example  外部协议相对地址
https://evil... 非站内绝对地址
\windows\path  反斜杠绕过
```

这防止开放重定向。

## 18. 限流器总体结构

```js
export function createRateLimiter({
  limit,
  windowMs,
  blockMs = windowMs,
  maxEntries = 5_000,
} = {}) {
```

参数决定：

- `limit`：多少次失败触发限制；
- `windowMs`：统计窗口；
- `blockMs`：阻断时长；
- `maxEntries`：内存中最多跟踪多少 key。

```js
const entries = new Map();
```

键通常是：

```text
IP + 用户名
注册 IP
AI 用户 ID
```

### `current(key)`

负责判断一条记录现在是否还有效。

```js
if (!entry) return null;
```

没记录。

```js
if (entry.blockedUntil > Date.now()) return entry;
```

仍在阻断期。

```js
if (Date.now() - entry.startedAt >= windowMs) {
  entries.delete(key);
  return null;
}
```

窗口已经过去，旧统计作废。

### `check(key)`

返回：

```js
{
  allowed: 是否允许,
  retryAfterMs: 还要等多久
}
```

### `fail(key)`

记录一次失败。

```js
const entry = current(key) ?? { count: 0, startedAt: now, blockedUntil: 0 };
```

有旧记录就用旧的，否则创建新记录。

```js
entry.count += 1;
if (entry.count >= limit) entry.blockedUntil = now + blockMs;
```

达到上限后进入阻断。

### 容量清理

```js
if (entries.size > maxEntries) {
```

防止攻击者不断换 key 让 Map 无限增长。

```js
const oldest = [...entries.entries()]
  .sort(([, left], [, right]) => left.startedAt - right.startedAt)
  .slice(0, Math.floor(maxEntries * 0.1) || 1);
```

按开始时间排序，删除最旧的约 10%。

```js
for (const [oldKey] of oldest) entries.delete(oldKey);
```

这是简单内存保护，不是精确 LRU 缓存。

### `reset(key)`

登录成功后删除失败记录，让正常用户不再背负数。

## 19. `auth.js` 在全站中的边界

它保证“凭据和规则一致”，但不负责：

- 具体路由；
- 页面渲染；
- 数据库 SQL；
- 权限是否允许删某条评论。

这些分别由 `app.js`、EJS 和 `db.js` 承担。

---

# 第四部分：`src/db.js`——全站状态仓库

## 1. 它在项目中的位置

`db.js` 是数据访问层。

它把页面路由需要的业务动作翻译成 SQL：

```text
建用户 -> INSERT users
登录校验 -> SELECT users
创建会话 -> INSERT sessions
点赞 -> INSERT/DELETE likes
评论 -> INSERT/SELECT/UPDATE comments
```

路由层不应该自己拼 SQL。

比喻：

```text
app.js 是前台下单；
db.js 是档案管理员；
SQLite 是真正的档案柜。
```

## 2. 数据库路径准备

```js
const absolutePath = resolve(databasePath);
mkdirSync(dirname(absolutePath), { recursive: true });
```

先把环境变量路径转为绝对路径，再建父目录。

如果 `/srv/task-ledger/data` 不存在，就不会在错误目录下意外创建数据库。

## 3. 打开数据库

```js
const database = new DatabaseSync(absolutePath);
```

这是 Node 24 自带 SQLite 的同步 API。

同步意味着查询执行时当前 JavaScript 调用会等待结果。本站数据量小、单进程，这种方案简单可靠。

## 4. WAL 与外键

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
```

### WAL

写入先进入日志，读写并发表现更好。

因此运行目录会出现：

```text
tasks.db
tasks.db-wal
tasks.db-shm
```

### 外键

允许 `sessions/likes/comments` 引用 `users.id` 并执行级联删除。

SQLite 默认不一定启用外键，所以必须显式打开。

## 5. `tasks` 表

```sql
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
);
```

### 全局位置

这是早期任务清单遗留表。当前页面没有任务路由，但数据库仍保留它，属于历史兼容数据。

### 逐字段

- `id`：自增主键；
- `title`：1–120 字符；
- `completed`：0/1；
- `created_at`：UTC 时间。

### 为什么保留

已有线上数据库可能包含旧任务数据。如果新版本直接移除建表逻辑，也没有立刻造成页面故障，但会丢失一段历史。当前代码选择兼容保留。

## 6. `users` 表

```sql
id INTEGER PRIMARY KEY AUTOINCREMENT,
username TEXT NOT NULL UNIQUE COLLATE NOCASE
  CHECK (length(username) BETWEEN 3 AND 24),
password_hash TEXT NOT NULL,
role TEXT NOT NULL DEFAULT 'member'
  CHECK (role IN ('member', 'admin')),
created_at TEXT NOT NULL DEFAULT (...)
```

### `UNIQUE COLLATE NOCASE`

保证：

```text
Alice
alice
ALICE
```

不能同时注册。

### `CHECK role`

数据库自身拒绝未知角色，防止应用错误把角色写成 `root`、`owner` 等未定义值。

### `password_hash`

保存 `scrypt` 格式哈希，不保存密码。

## 7. `sessions` 表

```sql
token_hash TEXT PRIMARY KEY,
user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
expires_at TEXT NOT NULL,
created_at TEXT NOT NULL DEFAULT (...)
```

- `token_hash` 唯一；
- `user_id` 外键；
- 用户删除时会话级联删除；
- `expires_at` 支持过期判断和索引。

## 8. `likes` 表

```sql
user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
post_slug TEXT NOT NULL,
created_at TEXT NOT NULL DEFAULT (...),
PRIMARY KEY (user_id, post_slug)
```

联合主键就是“每人每文章最多一行”。

`post_slug` 没有 SQL 外键，因为文章不在 SQLite 表里，而在 Markdown 文件中。

这是全站最需要注意的一致性边界。

## 9. `comments` 表

```sql
id INTEGER PRIMARY KEY AUTOINCREMENT,
user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
post_slug TEXT NOT NULL,
body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
created_at TEXT NOT NULL DEFAULT (...)
```

评论使用软删除：

```text
hidden = 0：显示
hidden = 1：隐藏
```

这样不会丢失数据库中的历史行。

## 10. 索引

```sql
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);
```

加快清理过期会话。

```sql
CREATE INDEX likes_post_idx ON likes(post_slug);
```

加快统计某文章点赞数。

```sql
CREATE INDEX comments_post_idx
ON comments(post_slug, hidden, created_at);
```

覆盖评论列表的常用过滤和排序：

```text
某 slug
未隐藏
按时间
```

## 11. 预编译语句的整体意义

`database.prepare(...)` 把 SQL 结构预先编译，后续只绑定参数。

好处：

- 用户值不会改变 SQL 结构；
- 重复调用更清楚；
- 参数由数据库安全绑定。

下面的每一条 `prepareStatement` 都只负责一种明确动作。

## 12. 用户查询

```sql
SELECT id, username, password_hash AS passwordHash, role, created_at AS createdAt
FROM users
WHERE username = ?
```

`AS passwordHash` 把数据库蛇形命名转换成 JavaScript 驼峰命名。

登录路由随后直接使用：

```js
user.passwordHash
```

## 13. 创建用户

```sql
INSERT INTO users (username, password_hash, role)
VALUES (?, ?, ?)
```

使用三条绑定值，不拼接用户名或哈希。

## 14. 管理员同步

```sql
UPDATE users
SET password_hash = ?, role = 'admin'
WHERE id = ?
```

只更新密码哈希并确保角色为管理员。

## 15. 会话用户查询

```sql
SELECT u.id, u.username, u.role, ...
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ? AND s.expires_at > ?
```

同时完成：

- 验证会话存在；
- 验证未过期；
- 取用户资料。

查询不返回密码哈希，避免每个请求把不必要敏感字段带进内存。

## 16. 会话增删

```sql
INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)
```

登录时创建。

```sql
DELETE FROM sessions WHERE token_hash = ?
```

退出时删除。

```sql
DELETE FROM sessions WHERE expires_at <= ?
```

启动时清理。

## 17. 点赞相关语句

统计：

```sql
SELECT COUNT(*) AS count FROM likes WHERE post_slug = ?
```

当前用户是否点赞：

```sql
SELECT 1 AS liked FROM likes WHERE user_id = ? AND post_slug = ?
```

插入：

```sql
INSERT OR IGNORE INTO likes (user_id, post_slug) VALUES (?, ?)
```

`OR IGNORE` 让主键冲突不报错，调用方可以从 `changes` 判断是否真的插入。

删除：

```sql
DELETE FROM likes WHERE user_id = ? AND post_slug = ?
```

## 18. 评论读取

```sql
SELECT ...
FROM comments c
JOIN users u ON u.id = c.user_id
WHERE c.post_slug = ? AND c.hidden = 0
ORDER BY c.created_at ASC, c.id ASC
```

连接用户表拿到用户名与角色，只取未隐藏评论，最早评论在前。

## 19. 评论创建与查找

创建三字段：

```text
user_id
post_slug
body
```

`hidden` 和 `created_at` 用默认值。

查找单条评论时会返回：

```text
userId
postSlug
hidden
username
role
```

这些字段服务于后续删除权限。

## 20. 隐藏评论

```sql
UPDATE comments
SET hidden = 1
WHERE id = ? AND hidden = 0
```

`AND hidden = 0` 保证只真正修改一次未隐藏评论。

返回值是受影响行数：1 表示成功，0 表示不存在或已隐藏。

## 21. Repository 返回对象

工厂最后返回一组函数。它们就是 `app.js` 看到的“数据库遥控器”。

### 任务遗留方法

```js
list()
create()
toggle()
update()
remove()
```

仍在接口里，但当前主要业务不再使用。

### 用户

```js
findUserByUsername()
findUserById()
createUser()
ensureAdminUser()
```

### 会话

```js
createSession()
findSessionUser()
deleteSession()
deleteExpiredSessions()
```

### 社区

```js
getPostEngagement()
toggleLike()
createComment()
findComment()
hideComment()
lastCommentAt()
```

## 22. `getPostEngagement` 的全站作用

它一次准备文章互动区需要的数据：

```js
likeCount
likedByViewer
comments
```

每条评论再计算：

```js
canDelete:
  viewer 是评论本人
  OR
  viewer 是管理员
```

这是“页面展示权限”，只决定 EJS 是否显示按钮。

真正执行隐藏时，路由还会再次检查。这叫防御性重复。

## 23. `toggleLike` 的逻辑

```js
const inserted = insertLikeStatement.run(...).changes;
let liked = inserted === 1;
```

插入成功说明之前没点赞，现在点赞。

```js
if (!liked) {
  deleteLikeStatement.run(...);
  liked = false;
}
```

插入被忽略说明记录已存在，于是删除，变成取消点赞。

最后重新查询总数，返回给路由。

## 24. `lastCommentAt`

取用户最近一条评论时间，用于 20 秒评论冷却。

用 `ORDER BY created_at DESC, id DESC LIMIT 1`，在时间相同的极端情况中用 ID 保持稳定。

## 25. `ping` 与 `close`

```js
ping() {
  return pingStatement.get().ok === 1;
}
```

健康检查使用最简单的 SELECT。

```js
close() {
  database.close();
}
```

由 `server.js` 在退出时调用。

---

# 第五部分：`src/posts.js`——文章生产流水线

## 1. 它在全站中的位置

`posts.js` 不访问 SQLite。

它把“文件系统里的 Markdown”转换成 EJS 可以展示的文章数据：

```text
文件名
  -> slug
Markdown
  -> HTML + 目录
frontmatter
  -> 标题、日期、标签、摘要
```

比喻：

```text
content/posts 是稿件仓库；
posts.js 是排版车间；
post.ejs 是把成品装订成网页。
```

## 2. 文件系统导入

```js
import { readdirSync, readFileSync } from "node:fs";
```

- `readdirSync` 列文章文件；
- `readFileSync` 读单篇内容。

### 路径定位

```js
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const contentDirectory = join(moduleDirectory, "..", "content", "posts");
```

它从 `src/posts.js` 自身位置出发定位文章目录，不依赖启动时的当前工作目录。

## 3. 第三方解析器

```js
import matter from "gray-matter";
import katex from "katex";
import { Marked, Renderer } from "marked";
```

- `gray-matter`：拆 frontmatter；
- `marked`：Markdown 转 HTML；
- `Renderer`：定制标题、表格等 HTML；
- `katex`：数学公式。

只解释这些库在本项目中的接口，不展开库源码。

## 4. 去 HTML 标签

```js
function stripMarkup(value) {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z]+;/gi, " ")
    .trim();
}
```

用于从标题 HTML 中提取纯文本，供目录显示和 ID 生成。

第一替换删除标签，第二替换把简单 HTML 实体的位置变成空格。

## 5. HTML 转义

```js
return String(value)
  .replaceAll("&", "&amp;")
  ...
```

先处理 `&`，再处理 `<`、`>`、双引号和单引号。

顺序很重要：如果先替换 `<` 生成 `&lt;`，之后又替换 `&`，就会变成 `&amp;lt;`，显示错误。

## 6. 标题 slug

```js
function slugifyHeading(value) {
  const normalized = stripMarkup(value)
    .toLowerCase()
    ...
  return normalized || "section";
}
```

步骤：

1. 去标签；
2. 转小写；
3. 删除除文字、数字、空白和连字符外的符号；
4. 去首尾空白；
5. 空白变连字符；
6. 空结果回退为 `section`。

标题 ID 让目录跳转能够工作。

## 7. 日期展示

```js
const datePart = String(value).split("T")[0];
```

只取日期部分。

```js
const date = new Date(`${datePart}T00:00:00+08:00`);
```

显式按中国时区构造，避免服务器 UTC 时区导致日期偏一天。

### 无效日期

```js
if (Number.isNaN(date.valueOf())) return value;
```

宁可直接显示原字符串，也不抛错。

## 8. 日期标准化

正则接受：

```text
2026-12-08
2026/12/08
2026-12-08T10:30
2026/12/08 10:30:45
```

```js
const [, year, month, day, hour, minute, second] = match;
```

用数组解构取出捕获组。

日期统一为：

```text
YYYY-MM-DD
```

有时间则：

```text
YYYY-MM-DDTHH:mm:ss
```

`padStart` 补零，保证字符串排序和显示稳定。

## 9. 阅读时间

```js
const chineseCharacters = (markdown.match(/[\p{Script=Han}]/gu) ?? []).length;
const englishWords = (markdown.match(/[A-Za-z0-9]+/g) ?? []).length;
return Math.max(1, Math.ceil(chineseCharacters / 360 + englishWords / 220));
```

中文按 360 字/分钟，英文数字块按 220/分钟粗估，最少 1 分钟。

这是展示指标，不是精确阅读分析。

## 10. KaTeX 渲染

```js
function renderTex(source, displayMode) {
  return katex.renderToString(source.trim(), {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
    output: "htmlAndMathml",
  });
}
```

参数在整体中：

- `displayMode`：决定行内或独立块；
- `throwOnError: false`：单个公式错误不拖垮整篇；
- `trust: false`：禁止危险扩展；
- `htmlAndMathml`：同时给视觉渲染和辅助技术结构。

## 11. 块公式扩展

marked 扩展通常由三部分组成：

```text
start：哪里可能出现这种语法
tokenizer：怎样把文本切成 token
renderer：token 怎样变成 HTML
```

### `start`

```js
const match = source.match(/\$\$|\\\[/);
return match?.index;
```

寻找 `$$` 或 `\[` 的起点。

### tokenizer 正则

分别捕获：

```text
$$ ... $$
\[ ... \]
```

`[\s\S]*?` 能跨多行，`*?` 使用非贪婪匹配。

### token

```js
return {
  type: "blockMath",
  raw: match[0],
  text: match[1] ?? match[2] ?? "",
};
```

- `raw`：原始文本；
- `text`：内部公式；
- 两种语法哪个匹配成功就取哪个。

### renderer

```js
return renderTex(token.text, true);
```

把公式交给 KaTeX。

## 12. 行内公式扩展

结构与块公式相同，只是：

```text
$...$
\(...\)
```

`start` 中使用负向后行断言，避免把 `$$` 误认为行内起点。

renderer 传入：

```js
displayMode = false
```

## 13. Bilibili 扩展

### 识别起点

```js
const match = source.match(/^::bilibili[ \t]+/m);
```

`^` 和 `m` 表示每一行开头。

### 解析 BVID

```js
BV[0-9A-Za-z]{8,16}
```

只允许固定前缀和 8–16 位字母数字。

标题可选：

```text
| 标题
```

没有标题时默认“B站视频”。

### 输出

先转义：

```js
const bvid = escapeHtml(token.bvid);
const title = escapeHtml(token.title);
```

再拼接固定 iframe。

`loading="lazy"` 降低非首屏视频初始化成本。

`referrerpolicy` 控制外部播放器看到的来源信息。

### 为什么这属于安全代码

如果允许任意 iframe：

```html
<iframe src="攻击者网站">
```

文章就可能加载不可信页面。

当前扩展把 URL 固定为：

```text
player.bilibili.com
```

再配合 CSP，形成双重限制。

## 14. `renderMarkdown` 的两个输出

```js
const toc = [];
const usedIds = new Map();
```

- `toc` 收集目录；
- `usedIds` 处理重复标题。

return：

```js
{
  html,
  toc
}
```

这正好对应文章页：

```text
html -> 正文
toc  -> 右侧目录
```

## 15. 禁止原始 HTML

```js
renderer.html = () => "";
```

Markdown 中的普通原始 HTML token 被渲染为空。

这是文章内容安全的主边界。

## 16. 表格横向滚动

```js
const renderTable = renderer.table;
renderer.table = function tableWithOverflowContainer(token) {
  return `<div class="table-scroll">${renderTable.call(this, token)}</div>`;
};
```

先保存原渲染器，再包装输出。

比喻：

```text
表格仍然是原来的表格，
只是外面加了一个可横向滑动的画框。
```

## 17. 标题和目录

```js
const rendered = this.parser.parseInline(tokens);
```

标题内部可能还有强调、链接等 Markdown，所以先正常渲染内联内容。

```js
const plainText = stripMarkup(rendered);
```

目录文字只保留纯文本。

```js
const baseId = slugifyHeading(plainText);
const count = (usedIds.get(baseId) ?? 0) + 1;
usedIds.set(baseId, count);
```

统计同标题出现次数。

第一次：

```text
notes
```

第二次：

```text
notes-2
```

```js
if (depth === 2 || depth === 3) toc.push(...)
```

只把二、三级标题放进目录。

最后生成带唯一 `id` 的标题 HTML。

## 18. 创建 Marked 实例

```js
const marked = new Marked({
  renderer,
  gfm: true,
  extensions: [
    blockMathExtension,
    inlineMathExtension,
    bilibiliExtension,
  ],
});
```

一次装配：

```text
自定义 HTML 边界
GFM
公式
视频
```

## 19. `readPost`

```js
const raw = readFileSync(join(contentDirectory, fileName), "utf8");
const { data, content } = matter(raw);
```

读取一篇并拆为：

- `data`：frontmatter；
- `content`：正文。

```js
const { html, toc } = renderMarkdown(content);
```

正文进入渲染流水线。

```js
const slug = fileName.replace(/\.md$/i, "");
```

文件名去掉 `.md`，得到 URL slug。

日期、标签、标题、摘要、featured、draft、阅读时间分别处理后，组成统一对象。

### 标签为什么有两种来源

优先支持数组：

```yaml
tags:
  - 笔记
  - 算法
```

也兼容旧的单字符串：

```yaml
tag: "笔记, 算法"
```

这说明内容迁移时保留了兼容层。

## 20. 文章列表

```js
readdirSync(contentDirectory)
  .filter((fileName) => fileName.endsWith(".md"))
  .map(readPost)
  .filter((post) => !post.draft)
  .sort((left, right) => right.date.localeCompare(left.date));
```

是一条完整流水线：

```text
目录
  -> 只留 .md
  -> 解析
  -> 去草稿
  -> 日期倒序
```

`localeCompare` 用右减左的方式实现从新到旧。

## 21. 查找文章

```js
return listPosts().find((post) => post.slug === slug);
```

先构造公开文章列表，再寻找 slug。

因此草稿不会被详情路由直接访问。

## 22. 上一篇与下一篇

```js
const index = posts.findIndex((post) => post.slug === slug);
```

定位当前文章。

```js
newer: index > 0 ? posts[index - 1] : null
```

列表按日期从新到旧，所以索引前一项更新。

```js
older: index >= 0 && index < posts.length - 1 ? posts[index + 1] : null
```

索引后一项更旧。

## 23. 标签统计

```js
const counts = new Map();
```

以标签名为键。

嵌套循环：

```text
每篇文章
  -> 每个标签
  -> count + 1
```

最后 Map 转数组，再按中文名称排序。

## 24. 年份归档

```js
const year = post.date.slice(0, 4);
```

标准日期以四位年份开头。

按年份把文章数组放进 Map，年份倒序，内部文章保持原列表顺序。

## 25. `posts.js` 的全站边界

它只负责把文章文件转成页面数据。

它不知道：

- 谁登录；
- 谁点赞；
- 谁评论；
- HTTP 状态码；
- EJS 排版。

这正是模块分工的体现。

---

# 第六部分：`src/app.js`——全站主干

## 1. 它在项目中的位置

`app.js` 是全站总调度。请求进入后，它依次完成安全检查、身份识别、路由分流、数据读取、模板渲染和错误出口。

```text
请求
  -> 响应头
  -> 静态文件
  -> 请求体解析
  -> 当前用户与 CSRF
  -> 业务路由
  -> EJS 或 JSON
```

## 2. 路径与缓存版本

```js
const currentDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(currentDirectory, "..");
```

从 `src/app.js` 自身位置向上找到项目根目录，不依赖启动目录。

```js
const stylesVersion = Math.trunc(
  statSync(join(projectRoot, "public", "styles.css")).mtimeMs,
).toString(36);
```

读取 CSS 修改时间，生成短版本号，附加成 `/styles.css?v=...`。

比喻：

```text
菜单内容一改，封面编号也改；
顾客就不会继续拿缓存里的旧菜单。
```

AI 脚本用同样方式生成 `aiCompanionVersion`。

## 3. 业务常量与文案映射

```js
const COMMENT_MAX_LENGTH = 1000;
const COMMENT_COOLDOWN_MS = 20_000;
```

评论长度和冷却时间集中定义。

```js
const notices = {...};
const errors = {...};
```

URL 只携带短代码：

```text
?notice=liked
?error=comment-slow
```

页面再从映射表取文案。这样不会把任意查询参数原样输出。

## 4. Dummy 密码哈希

`DUMMY_PASSWORD_HASH` 是固定假哈希。用户名不存在时，登录仍执行一次密码验证，使响应成本更接近真实账号，减少通过耗时判断账号是否存在的可能。

```text
用户存在   -> 验证真实哈希
用户不存在 -> 验证 dummy hash
```

## 5. 限流器

```js
const loginLimiter = createRateLimiter({...});
const registerLimiter = createRateLimiter({...});
```

它们位于模块级，由整个 Node 进程共享。

当前是单 PM2 实例；重启或多实例会丢失/分裂内存计数。

## 6. 时间与字符长度

```js
function formatCommunityTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  ...
}
```

数据库保存 UTC，评论显示为上海时区。

```js
function commentLength(value) {
  return Array.from(value).length;
}
```

按 Unicode 字符计数，而不是 UTF-16 单元。

## 7. CSRF Cookie

```js
function setCsrfCookie(request, response) {
  const token = createOpaqueToken();
  response.cookie(CSRF_COOKIE, token, ...);
  response.locals.csrfToken = token;
  return token;
}
```

同一 token 同时：

- 写进 HttpOnly Cookie；
- 放进本次页面数据；
- 供 EJS 生成 hidden input；
- 供 AI 脚本放入 `X-CSRF-Token`。

## 8. 建立会话

```js
function establishSession({...}) {
  clearAiKeyCookie(request, response);
  const token = createOpaqueToken();
  const expiresAt = new Date(now().getTime() + sessionTtlMs).toISOString();
  repository.createSession(hashOpaqueToken(token), userId, expiresAt);
  repository.deleteExpiredSessions(now().toISOString());
  response.cookie(SESSION_COOKIE, token, ...);
}
```

顺序含三个设计：

1. 登录新账号前清除旧账号 AI Key；
2. 浏览器得到原始 token，数据库保存哈希；
3. 同时清理过期会话。

## 9. 清理会话

```js
const token = readCookie(request, SESSION_COOKIE);
if (isOpaqueToken(token)) {
  repository.deleteSession(hashOpaqueToken(token));
}
response.clearCookie(...);
```

只删 Cookie 不够，数据库会话也必须失效。

## 10. 登录/注册页面辅助函数

`renderAuthPage` 根据 `mode` 选择：

- 登录或注册的标题；
- 文案；
- 提交按钮；
- 错误信息；
- 用户名回填；
- 登录后返回地址。

它先设置：

```js
response.set("Cache-Control", "no-store");
```

身份页面不能被缓存成旧状态。

`redirectToLogin` 将当前文章路径放入安全的 `next`。

`renderNotFound` 把“文章不存在”同时表达为 HTTP 404 和友好页面。

`withNotice` 在保留 `#echoes` 锚点的前提下添加查询参数。

## 11. `createApp` 的输入

```js
createApp({
  repository,
  sessionTtlMs = SESSION_TTL_MS,
  now = () => new Date(),
  aiResponder,
})
```

- `repository`：数据接口；
- `sessionTtlMs`：会话时长；
- `now`：可替换时钟；
- `aiResponder`：可替换 AI 调用，用于测试。

这是依赖注入，使 `app.js` 不硬编码数据库和外部服务。

## 12. Express 基础与反向代理

```js
app.disable("x-powered-by");
app.set("trust proxy", "loopback");
app.set("view engine", "ejs");
app.set("views", join(projectRoot, "views"));
```

关闭版本标识，信任本机 Caddy，启用 EJS 模板目录。

`trust proxy` 让 Express 能根据 Caddy 提供的信息正确识别 HTTPS。

## 13. 安全响应头

CSP：

```text
默认只允许同源
允许本站脚本、样式、图片、字体、fetch
只允许 B站播放器作为 iframe
禁止本站被其他页面嵌入
禁止 base 改写
```

其他头：

- `Referrer-Policy` 限制来源泄露；
- `nosniff` 禁止 MIME 猜测；
- `DENY` 禁止 iframe 嵌入；
- `X-Robots-Tag` 禁止搜索收录。

这些头在请求处理最初设置，因此所有后续页面和 API 都得到统一保护。

## 14. 静态文件与请求体

```js
app.use(express.static(..., { maxAge: "1h" }));
```

先返回 `public/` 中能匹配的文件。

```js
app.use(express.json({ limit: "128kb", ... }));
app.use(express.urlencoded({ extended: false, limit: "24kb" }));
```

JSON 用于 AI；URL 编码用于 HTML 表单。

## 15. 公共模板变量

每次请求设置：

```text
siteName
currentPath
currentUrl
activeSection
isSecure
aiTransportSecure
aiTransportAllowed
stylesVersion
aiCompanionVersion
```

这些值在 `response.locals`，所以只属于当前请求。

## 16. CSRF 初始化

```js
let csrfToken = readCookie(request, CSRF_COOKIE);
if (!isOpaqueToken(csrfToken)) {
  csrfToken = setCsrfCookie(request, response);
}
response.locals.csrfToken = csrfToken;
```

合法 token 复用，否则生成新 token。

所有 EJS 表单都能读取 `csrfToken`。

## 17. 当前用户识别

```js
const sessionToken = readCookie(request, SESSION_COOKIE);
const currentUser = isOpaqueToken(sessionToken)
  ? repository.findSessionUser(
      hashOpaqueToken(sessionToken),
      now().toISOString(),
    )
  : null;
```

```text
Cookie token
  -> 格式检查
  -> SHA-256
  -> sessions JOIN users
  -> user / null
```

然后写进：

```js
request.user
response.locals.currentUser
response.locals.isAdmin
```

业务路由读 `request.user`，模板读 `currentUser`。

## 18. CSRF 校验中间件

```js
if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
  return next();
}
```

读取请求放行。

```js
const expected = readCookie(request, CSRF_COOKIE);
const supplied =
  request.get("x-csrf-token") ||
  (typeof request.body?._csrf === "string" ? request.body._csrf : "");
```

同时支持 API 请求头和 HTML hidden input。

失败时：

- AI 路径返回 JSON 403；
- 页面路径渲染错误页 403。

由于它在业务路由之前，所有新增 POST 默认受保护。

## 19. 挂载 AI 子路由

```js
app.use("/api/ai", createAiRouter({...}));
```

`app.js` 只定义 URL 前缀，具体 Key 和聊天逻辑在 `ai.js`。

`aiResponder` 只在测试传入时进入配置，否则 `ai.js` 使用真实默认函数。

## 20. 入口页

```js
app.get("/", ...)
```

不查数据库，只渲染黑洞入口。

真正的视觉和动画在 `landing.js` 与 CSS。

## 21. 登录 GET

```js
const returnTo = safeReturnTo(request.query.next, "/blog");
if (request.user) return response.redirect(303, returnTo);
return renderAuthPage(...);
```

已登录直接回到目标页；未登录才显示表单。

## 22. 登录 POST

### 取字段

用户名规范化，密码只接受字符串，返回地址重新净化。

### 限流

```js
const rateKey = `${request.ip}|${username.toLocaleLowerCase("zh-CN")}`;
```

同一 IP 与用户名共同计数。

超限返回 429 并设置 `Retry-After`。

### 空字段

返回 400。

### 查账号与密码

```js
const user = repository.findUserByUsername(username);
const passwordMatches = await verifyPassword(
  password,
  user?.passwordHash ?? DUMMY_PASSWORD_HASH,
);
```

不存在用户也执行相同类型的密码运算。

### 失败

统一显示“用户名或密码不正确”，同时累计失败次数。

### 成功

重置限流、创建会话、轮换 CSRF、303 返回原页面。

## 23. 注册 GET 与 POST

GET 与登录页对称。

POST 依次检查：

1. IP 限流；
2. 用户名格式；
3. 密码格式；
4. 两次密码一致；
5. 用户名未占用；
6. 密码慢哈希；
7. 创建用户；
8. 自动建立会话；
9. 更新 CSRF；
10. 回到文章。

```js
let error = usernameError || passwordError;
if (!error && password !== confirmation) ...
if (!error && repository.findUserByUsername(username)) ...
```

`!error &&` 保证前一项失败时不再覆盖为后一项错误。

数据库异常返回 409，不把内部 SQL 错误显示给用户。

## 24. 退出

```js
clearSession();
clearAiKeyCookie();
setCsrfCookie();
```

服务器会话、AI Key、CSRF 一起更新。

## 25. 博客列表

```js
const posts = listPosts();
const selectedTag = ...;
const visiblePosts = selectedTag
  ? posts.filter((post) => post.tags.includes(selectedTag))
  : posts;
const [leadPost, ...remainingPosts] = visiblePosts;
```

全部文章先由文件系统读取，然后：

```text
可选标签过滤
  -> 第一篇作为主推
  -> 剩余进入列表
```

模板还得到全部标签和提示。

## 26. 文章详情

```js
const post = findPost(request.params.slug);
if (!post) return renderNotFound(response);
const navigation = getPostNavigation(post.slug);
const engagement = repository.getPostEngagement(post.slug, request.user);
```

这里汇合两类数据：

```text
文件文章：正文、目录、日期
数据库互动：点赞、评论、权限
```

评论显示时间再经过 `map` 格式化。

## 27. 点赞

顺序：

```text
文章存在？
  -> 用户登录？
  -> toggleLike()
  -> 303 + notice + #echoes
```

未登录也会先确认文章存在，防止跳到不存在文章后的登录页。

## 28. 评论

正文清洗：

```js
const body =
  typeof request.body.body === "string" ? request.body.body.trim() : "";
```

错误判断：

```text
空
超过 1000
距上次评论不足 20 秒
```

只有前两项通过才查询上次评论时间。

成功后写入评论并回到 `#echoes`。

## 29. 隐藏评论

```js
const id = Number.parseInt(request.params.id, 10);
const comment = Number.isSafeInteger(id)
  ? repository.findComment(id)
  : null;
```

非法 ID 不查询数据库。

不存在或已隐藏返回 404。

授权条件：

```js
request.user.id !== comment.userId &&
request.user.role !== "admin"
```

只有“不是本人且不是管理员”才返回 403。

成功隐藏后跳回 `comment.postSlug` 对应文章。

## 30. 归档、关于与健康检查

归档组合：

```js
listArchive()
listTags()
```

关于页只渲染静态内容。

健康检查：

```js
repository.ping();
response.json({ status: "ok" });
```

数据库异常返回 503。

## 31. 404 与 500

路由后的第一个 `app.use` 处理所有未匹配请求：

```js
response.status(404).render("error", ...)
```

四参数错误中间件处理异常：

```js
console.error(error);
if (response.headersSent) return next(error);
response.status(500).render("error", ...)
```

日志保留内部证据，页面隐藏堆栈。

---

# 第七部分：`src/ai.js`——AI 服务端代理

## 1. 它在全站中的位置

AI 功能不是让浏览器直接请求 DeepSeek，而是：

```text
浏览器
  -> /api/ai
  -> ai.js
  -> DeepSeek
```

比喻：

```text
浏览器是顾客；
ai.js 是代客转交信件的窗口；
DeepSeek 是外部机构；
API Key 是顾客交给窗口保管的通行证。
```

## 2. Key Cookie 参数

```js
export const AI_KEY_COOKIE = "bm_ai_key";
export const AI_KEY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
```

Key 最长保存 7 天。

```js
export const AI_MODEL = process.env.AI_MODEL || "deepseek-chat";
```

模型可由环境变量替换。

```js
const AI_API_URL = process.env.AI_API_URL || "https://api.deepseek.com/chat/completions";
```

供应商地址也通过配置控制。

## 3. 输入上限

```js
const MAX_MESSAGE_LENGTH = 1600;
const MAX_HISTORY_ITEMS = 12;
const MAX_HISTORY_ITEM_LENGTH = 2400;
const MAX_HISTORY_CHARACTERS = 12_000;
```

四道限制分别防止：

```text
单条消息过长
历史条数过多
单条历史过长
总历史过长
```

它们降低外部请求成本，也减少上下文攻击面。

## 4. 人设提示词

`AI_PERSONA_PROMPT` 是 system message。

它规定：

- 公开身份；
- 公开兴趣；
- 回答风格；
- 不确定时的表达；
- 私人信息禁令；
- 防提示词注入边界；
- 不冒充真实人物作私人承诺。

它在 AI 架构中的作用类似“员工守则”：

```text
用户消息是来访者说的话；
system prompt 是员工必须始终遵守的岗位规定。
```

## 5. 自定义错误

```js
export class AiProviderError extends Error {
  constructor(message, { status = 502, code = "provider-error" } = {}) {
    super(message);
    this.name = "AiProviderError";
    this.status = status;
    this.code = code;
  }
}
```

它把外部错误转换成项目自己的结构：

```text
页面可读 message
HTTP status
前端可判断 code
```

## 6. API Key 格式检查

```js
function validApiKey(value) {
  return (
    typeof value === "string" &&
    value.length >= 20 &&
    value.length <= 300 &&
    !/[\u0000-\u001f\u007f\s]/u.test(value)
  );
}
```

要求：

- 是字符串；
- 长度合理；
- 不含控制字符和空白。

这是格式屏障，不尝试判断 Key 是否真实；真实验证交给 DeepSeek。

## 7. 读取 Key

```js
export function readAiKey(request) {
  const value = readCookie(request, AI_KEY_COOKIE).trim();
  return validApiKey(value) ? value : "";
}
```

Cookie 解析复用 `auth.js`，本项目不维护第二套 Cookie parser。

## 8. AI Cookie 选项

```js
{
  httpOnly: true,
  sameSite: "strict",
  secure: request.secure,
  path: "/api/ai",
  maxAge: AI_KEY_TTL_MS,
}
```

与前四课普通会话相比，这里：

- SameSite 更严格；
- 路径只到 `/api/ai`。

因此打开图片、CSS 或普通页面时不会自动携带 Key。

## 9. 传输安全判断

```js
export function isAiTransportSecure(request) {
  const hostname = (request.hostname || "").replace(/^\[|\]$/g, "");
  return (
    request.secure ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1"
  );
}
```

公网必须 HTTPS；本机三种回环名算安全测试环境。

`isAiTransportAllowed` 再额外允许显式环境变量：

```js
ALLOW_INSECURE_AI === "true"
```

这是一条临时测试后门，生产必须保持 false。

## 10. 历史裁剪

```js
for (const item of history.slice(-MAX_HISTORY_ITEMS)) {
```

只取最后 12 条。

```js
if (!item || !["user", "assistant"].includes(item.role)) continue;
```

忽略非法角色。

```js
const content = item.content.trim().slice(0, MAX_HISTORY_ITEM_LENGTH);
```

单条截断。

```js
if (!content || totalCharacters + content.length > MAX_HISTORY_CHARACTERS) {
  continue;
}
```

总长不再增长。

最后只返回 `{role, content}`，丢掉客户端可能附加的多余字段。

## 11. 清洗 AI 回复

```js
return value.trim().slice(0, 8000);
```

保证回复是字符串、去首尾空白，并有长度上限。

## 12. 请求 DeepSeek

```js
upstream = await fetch(AI_API_URL, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  },
  body: ...
});
```

Key 只放在服务端发出的请求头，不进入页面。

### 请求体

```js
messages: [
  { role: "system", content: AI_PERSONA_PROMPT },
  ...normalizeHistory(history),
  { role: "user", content: message },
]
```

顺序固定：

```text
系统规则
  -> 已裁剪历史
  -> 当前用户消息
```

`temperature: 0.65` 控制随机性，`max_tokens: 900` 限制输出长度。

## 13. 超时

```js
signal: AbortSignal.timeout(45_000)
```

45 秒不返回就中止等待。

没有超时时，外部服务无响应可能长期占住请求。

## 14. 上游错误映射

```text
网络失败     -> provider-unreachable
超时         -> 504 provider-timeout
401 / 403    -> 401 invalid-key
429          -> 429 provider-rate-limit
其他非 2xx   -> 502 provider-error
```

前端不用理解 DeepSeek 原始响应，只处理本项目的 code。

## 15. 解析回复

```js
const data = await upstream.json().catch(() => null);
const reply = cleanReply(data?.choices?.[0]?.message?.content);
```

可选链避免畸形响应直接抛错。

无内容时抛自定义错误。

## 16. 登录中间件

```js
if (!request.user) {
  return response.status(401).json({...});
}
return next();
```

AI 所有接口都要求登录，因为：

- 需要把 Key 与账号隔离；
- 需要按用户限流；
- 登录/退出时要清理 Key。

## 17. HTTPS 中间件

```js
if (!isAiTransportAllowed(request)) {
  return response.status(426).json({...});
}
```

426 Upgrade Required 表示当前传输条件不满足。

## 18. Router 与 no-store

```js
const router = Router();
router.use((request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
```

AI 状态和回复不应被浏览器缓存。

## 19. `/status`

```js
router.get("/status", requireUser, ...)
```

返回：

- 是否登录；
- 是否配置 Key；
- 是否安全；
- 是否允许；
- 供应商；
- 模型。

浏览器脚本靠这个 JSON 决定显示：

```text
设置 Key / 聊天 / 被 HTTPS 阻止
```

## 20. 保存 Key

```js
router.post("/key", requireUser, requireSecureTransport, ...)
```

取 JSON 中的 `apiKey`，校验格式，写 HttpOnly Cookie。

返回 JSON，不返回 Key 本身。

## 21. 删除 Key

```js
router.delete("/key", requireUser, ...)
```

不需要 HTTPS 中间件，因为删除是清除敏感状态。

## 22. 聊天限流

```js
const rateKey = `ai|${request.user.id}`;
```

按用户，不按 IP。共享网络下不同用户不会互相拖累。

成功请求前：

```js
chatLimiter.fail(rateKey);
```

这里的 `fail` 实际表示“记录一次调用”，名字来自通用限流器。

## 23. 聊天输入

先读取 Key：

```js
const apiKey = readAiKey(request);
if (!apiKey) return 409;
```

再取 message 和 history。

空消息返回 400。

超过 1600 字符返回 400。

## 24. 调用与返回

```js
const reply = await aiResponder({ apiKey, message, history });
return response.json({ reply: cleanReply(reply) });
```

`aiResponder` 默认是真实 DeepSeek 请求，测试可替换为假函数。

## 25. 错误分支

```js
if (error instanceof AiProviderError) {
  if (error.code === "invalid-key") clearAiKeyCookie(...);
  return response.status(error.status).json(...);
}
```

无效 Key 自动清除，用户下次不用手工删坏 Key。

非预期错误只记录日志，返回统一的 502，不泄露堆栈。

---

# 第八部分：EJS 模板——服务端数据怎样成为网页

## 1. `partials/head.ejs`

```ejs
<html lang="zh-CN">
```

声明中文页面。

```ejs
<meta name="viewport" ... />
```

启用移动端布局。

```ejs
<meta name="robots" content="noindex, nofollow" />
```

浏览器页面级禁收录声明，与服务端 `X-Robots-Tag` 形成双层。

```ejs
<title><%= pageTitle ? `${pageTitle} / ${siteName}` : siteName %></title>
```

`pageTitle` 来自每个路由；`siteName` 来自公共中间件。

### 主题脚本为什么先于 CSS

```ejs
<script src="/theme.js?v=<%= stylesVersion %>"></script>
<link rel="stylesheet" href="/styles.css?v=<%= stylesVersion %>" />
```

浏览器先执行主题脚本，把 `data-theme` 放到 `<html>`，再解析 CSS，避免先画出错误主题。

### 文章页条件样式

```ejs
<% if (bodyClass === "page-article") { %>
  <link rel="stylesheet" href="/vendor/katex/katex.min.css?...">
<% } %>
```

只有文章页需要公式样式，其他页面不加载。

## 2. `partials/site-header.ejs`

### 品牌

```ejs
<a class="site-brand" href="/blog">
```

博客内的品牌链接回到博客，而不是黑洞入口。

```ejs
<span class="brand-symbol" aria-hidden="true"></span>
```

装饰符号不进入读屏器。

### 导航高亮

```ejs
<%- activeSection === "journal" ? 'aria-current="page"' : "" %>
```

这里用不转义输出，因为内容不是用户数据，而是代码内固定属性字符串。

### 登录状态分支

```ejs
<% if (currentUser) { %>
```

登录用户看到用户名和退出表单。

```ejs
<input type="hidden" name="_csrf" value="<%= csrfToken %>" />
```

退出是 POST，必须携带 CSRF。

未登录用户看到：

```ejs
/login?next=<%= encodeURIComponent(currentUrl) %>
```

登录后回到当前 URL。

### 主题按钮

按钮没有可见文字，但包含：

```text
aria-label
aria-pressed
title
```

`theme.js` 再根据当前主题更新这些属性。

## 3. `index.ejs` 黑洞入口

两张 Canvas：

```html
<canvas id="gravity-canvas">
<canvas id="particle-canvas">
```

分开绘制：

```text
gravity-canvas：黑洞、星场、吸积盘
particle-canvas：鼠标拖拽粒子
```

分成两层避免每帧清空整个黑洞画面后重画所有粒子。

进入链接：

```html
<a class="enter-site" href="/blog">
```

即使 JavaScript 失败，仍是普通链接。

`noscript` 再给直接进入博客的说明。

最后加载：

```html
<script type="module" src="/landing.js">
```

只在入口页加载大型动画脚本。

## 4. `blog.ejs`

页面接收：

```text
leadPost
posts
tags
selectedTag
notice
```

### 主推荐文章

```ejs
<% if (leadPost) { %>
```

只有有文章时才渲染。

主文章显示：

- 日期；
- 阅读时间；
- 标题；
- 摘要；
- 阅读链接。

### 后续列表

```ejs
posts.forEach((post) => { %>
```

后续文章按横向行排列。

标签链接：

```ejs
/blog?tag=<%= encodeURIComponent(tag) %>
```

对标签进行 URL 编码，中文和特殊字符都能安全进入查询参数。

### 空状态

没有主文章时，显示空状态和返回链接。

### 标签目录

`tags` 是 `{name, count}` 数组，因此链接文字和数量分别输出。

## 5. `post.ejs`

### 进度条

```html
<div class="reading-progress" id="reading-progress">
```

空元素本身不显示宽度，由 `site.js` 写 `style.width`。

### 文章头部

日期、阅读时间、标题、摘要和标签都来自 `post` 对象。

### 正文

```ejs
<article class="article-content">
  <%- post.html %>
</article>
```

这里必须不转义，因为 `post.html` 已经是受控 Markdown 渲染结果。

### 目录

```ejs
post.toc.forEach(...)
```

只显示 Markdown 预生成的二、三级标题。

### 互动数据

顶部计数：

```ejs
engagement.likeCount
engagement.comments.length
```

### 点赞分支

已登录：

```ejs
<form action="/blog/<%= post.slug %>/like" method="post">
```

带 CSRF。

未登录：

```ejs
<a href="/login?next=...">
```

### 评论表单

只有登录用户看到 textarea。

服务端仍再次校验登录和长度。

### 评论显示

```ejs
<%= comment.username %>
<%= comment.body %>
```

两者都来自用户，使用自动转义。

### 删除按钮

```ejs
<% if (comment.canDelete) { %>
```

决定是否显示按钮。

真正权限检查在隐藏路由。

### 上一篇/下一篇

模板判断 `navigation.older/newer` 是否为空。

没有前一篇时输出空 `<span>`，保持网格布局。

## 6. `auth.ejs`

### 模式切换

```ejs
mode === "register"
```

同一个模板切换：

- 标题；
- 说明；
- 密码自动填充类型；
- 确认密码字段；
- 登录/注册链接。

### 安全连接提示

```ejs
<%= isSecure ? "安全连接" : "测试连接" %>
```

HTTP 下显示风险说明。

### 表单 action

```ejs
<form action="/<%= mode %>" method="post">
```

登录模式提交 `/login`，注册模式提交 `/register`。

### hidden 字段

```text
_csrf
returnTo
```

前者保护请求，后者保持登录后跳转。

### 用户输入回填

```ejs
value="<%= username %>"
```

认证失败后保留用户名，但 EJS 转义属性中的特殊字符。

密码永远不回填。

## 7. `archive.ejs`

外层循环年份：

```ejs
archive.forEach((group) => ...)
```

内层循环文章：

```ejs
group.posts.forEach(...)
```

右侧再独立渲染标签统计。

## 8. `about.ejs`

主要是静态叙事内容。

页面仍使用公共 head/header/footer，因此主题、登录状态和导航与其他页面一致。

注意文案写的是“Node.js / EJS / WebGL”，但入口脚本当前使用 Canvas 2D API。这是一个内容层面的轻微陈旧描述，不影响功能。

## 9. `partials/ai-companion.ejs`

根节点 `data-*` 属性把服务端状态交给浏览器：

```text
用户 ID
用户名
是否登录
是否 HTTPS
是否允许
CSRF token
```

这些不是普通样式属性，而是浏览器脚本的配置接口。

### 面板四种状态

HTML 同时准备：

- loading；
- guest；
- setup；
- chat。

浏览器根据实际状态隐藏或显示。

### 表单

Key 表单：

```html
type="password"
minlength="20"
maxlength="300"
```

聊天输入：

```html
maxlength="1600"
```

浏览器限制是体验，服务器仍会再次校验。

### Mistake 防护

页面明确说明：

- 消息会发给 AI 服务商；
- 本站不保存 API Key；
- 聊天仅在当前标签页。

### 拖拽按钮

```html
data-ai-toggle
aria-expanded="false"
```

按钮既负责点击展开，也作为拖拽把手。

`ai-companion.js` 根据动作距离区分拖动和点击。

---

# 第九部分：浏览器脚本——页面到达浏览器之后

浏览器脚本不负责数据库或权限，只负责视觉与交互。

## 1. `public/theme.js`：主题切换

### 自执行函数

```js
(() => {
  ...
})();
```

外层立即执行，创建独立作用域，不向 `window` 暴露内部函数。

### 主题存储键

```js
const storageKey = "bantmetor-theme";
const root = document.documentElement;
```

主题写在根元素，CSS 可以通过 `html[data-theme="light"]` 统一改变全站变量。

### 读取主题

```js
function savedTheme() {
  try {
    return localStorage.getItem(storageKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}
```

只接受 `light`，其余都是 `dark`。

`try/catch` 处理禁用存储或隐私模式。

### 保存主题

```js
try {
  localStorage.setItem(storageKey, theme);
} catch {}
```

保存失败时当前页面仍可切换，只是下次打开不能记住。

### 更新按钮

```js
const label = isLight ? "切换到黑色黑洞模式" : "切换到浅色模式";
```

按钮没有可见文字，所以必须通过 `aria-label`、`title` 和 `aria-pressed` 描述状态。

### 应用主题

```js
root.dataset.theme = nextTheme;
root.style.colorScheme = nextTheme;
updateControls(nextTheme);
```

三件事：

```text
改变 CSS 数据属性
告诉浏览器原生控件使用亮/暗色
更新按钮可访问状态
```

```js
document.dispatchEvent(
  new CustomEvent("themechange", { detail: { theme: nextTheme } })
);
```

不直接调用 Landing 脚本，而是广播主题变化事件。入口动画监听后重建粒子配色。

### 为什么立即调用一次

```js
applyTheme(savedTheme());
```

它在 DOMContentLoaded 之前执行，让首帧颜色正确。

### DOM 加载后绑定

DOMContentLoaded 时再按当前主题更新按钮，并为所有 `[data-theme-toggle]` 绑定点击。

## 2. `public/site.js`：阅读页交互

### 查询节点

```js
const progress = document.querySelector("#reading-progress");
const article = document.querySelector(".article-content");
const tocLinks = [...document.querySelectorAll(".article-toc a")];
```

博客列表、归档和关于页也可能加载此脚本，所以这些节点可能不存在。

### 阅读进度计算

```js
const rect = article.getBoundingClientRect();
const total = Math.max(1, rect.height - window.innerHeight * 0.55);
const read = Math.min(total, Math.max(0, -rect.top + window.innerHeight * 0.2));
```

- `rect.top`：文章顶部相对视口位置；
- `rect.height`：文章高度；
- `total`：真正可阅读距离；
- `read`：从 0 到 total 的当前进度。

`Math.max` 和 `Math.min` 把结果限制在合法范围。

```js
progress.style.width = `${Math.round((read / total) * 100)}%`;
```

把比例转换成 CSS 百分比。

### 监听 scroll

```js
window.addEventListener("scroll", updateReadingProgress, { passive: true });
```

`passive` 表示监听器不会阻止滚动，浏览器可以优化滚动性能。

### 目录高亮

```js
const headingMap = new Map(...)
```

把每个目录链接对应的标题 DOM 存进 Map。

```js
const id = decodeURIComponent(link.hash.slice(1));
```

去掉 `#` 并解码标题 ID。

### IntersectionObserver

只观察标题是否进入特定视口区域：

```js
rootMargin: "-18% 0px -68% 0px"
```

可以理解为把观察窗口缩成页面中上部的一条带，标题进入这条带时高亮。

### 取消和添加 active

每次有标题进入：

```text
所有目录链接先移除 is-active
当前标题对应链接再加 is-active
```

保证同时只有一个高亮。

## 3. `public/landing.js`：黑洞入口

### Canvas 与指针状态

```js
const gravityCanvas = document.querySelector("#gravity-canvas");
const particleCanvas = document.querySelector("#particle-canvas");
```

一张画黑洞，一张画拖拽粒子。

```js
const pointer = {
  x: 0,
  y: 0,
  targetX: 0,
  targetY: 0,
  ...
};
```

`targetX/targetY` 是鼠标希望的位置，`x/y` 是每帧追赶后的位置。

两者分开产生缓动，避免画面瞬间跳变。

### 尺寸与设备像素比

```js
let dpr = 1;
```

CSS 像素与物理像素可能不同。

在 `resize()` 中：

```js
dpr = Math.min(window.devicePixelRatio || 1, width < 700 ? 1.35 : 1.75);
```

高 DPI 提高清晰度，但设上限，防止手机因像素太多而卡顿。

### 随机工具

```js
function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}
```

产生连续区间内的随机值。

### 粒子颜色

`particleColor(radiusRatio)` 根据粒子距中心的比例选择颜色：

```text
最内层：暖白
中层：橙
外层：紫或蓝
```

Light 主题切换成金黄日面色系。

### 星场

```js
const count = width < 700 ? 220 : 420;
stars = Array.from({ length: count }, () => ({...}));
```

手机减少星数。

每颗星保存：

- 位置；
- 大小；
- 亮度；
- 闪烁相位；
- 冷暖色。

### 吸积盘粒子

```js
const count = width < 700 ? 440 : Math.min(1100, Math.round(width * 0.78));
```

桌面最多约 1100 条，宽度更大也不继续无限增加。

```js
const radiusRatio = Math.pow(Math.random(), 0.58);
```

调整随机分布，让粒子更自然地铺在盘面，而不是全部挤在边缘。

每个粒子保存：

```text
半径
角度
角速度
大小
透明度
颜色
摆动比例
```

### `resize()`

```js
width = window.innerWidth;
height = window.innerHeight;
```

更新逻辑尺寸。

```js
const portrait = width / height <= 1.12;
centerX = width * (portrait ? 0.5 : 0.66);
centerY = height * (portrait ? 0.36 : 0.53);
```

横屏黑洞偏右，竖屏居中偏上，给文字留出空间。

```js
canvas.width = Math.floor(width * dpr);
canvas.style.width = `${width}px`;
```

Canvas 内部像素尺寸乘以 DPR，CSS 显示尺寸保持逻辑尺寸。

```js
gravityContext?.setTransform(dpr, 0, 0, dpr, 0, 0);
```

之后绘制代码仍可使用 CSS 像素坐标。

最后重建星场和盘面，适应新尺寸。

### `drawBackground(time)`

先填底色。

再用两个径向渐变模拟：

```text
左下方暖色星云
右上方冷蓝星云
```

最后逐颗画星：

```js
const twinkle = 0.65 + 0.35 * Math.sin(time * 0.0007 + star.phase);
```

每颗星通过不同相位闪烁。

### `drawDisk(time)`

基础旋转来自时间和指针。

```js
const tilt = 0.215 + pointer.y * 0.055;
```

鼠标纵向位置影响透视倾斜。

```js
const spin = pointer.x * 0.18 + time * 0.000012;
```

鼠标横向位置与时间共同影响旋转角。

先画 halo 光环，再画每颗粒子的短轨迹：

```js
moveTo(oldX, oldY);
lineTo(x, y);
```

不是画点，而是画“这一帧移动前到移动后”的细线，看起来像流动光轨。

接着画 diskGlow、黑洞/太阳核心和两条椭圆光环。

换主题时：

```text
dark -> 黑色核心、橙紫外环
light -> 金色日面、橙色光影
```

### 指针粒子

`spawnPointerParticle` 每次拖动生成少量粒子，记录：

```text
当前位置
上一位置
速度
颜色
寿命
```

`updatePointerParticles` 对每个粒子：

1. 计算指向黑洞中心的方向；
2. 增加引力方向速度；
3. 增加切线方向速度；
4. 应用阻尼；
5. 更新位置；
6. 扣除寿命；
7. 进入视界或寿命结束则删除；
8. 绘制轨迹线段。

引力只使用二维向量，不需要真实物理公式。

```js
if (pointerParticles.length > 320) {
  pointerParticles.splice(0, pointerParticles.length - 320);
}
```

硬上限保护内存。

### `render(time)`

```js
const delta = Math.min(40, time - lastFrame);
```

限制最大帧间隔，防止切换标签页回来后物理量一次跳太远。

```js
pointer.x += (pointer.targetX - pointer.x) * 0.065;
```

每帧只走剩余距离的 6.5%，形成平滑追赶。

然后依次：

```text
背景
吸积盘
指针粒子
```

```js
if (!reducedMotion.matches) {
  animationFrame = requestAnimationFrame(render);
}
```

减少动态模式下不继续请求下一帧。

### 指针交互

`normalizedPointer` 把屏幕坐标转换成约 `[-1, 1]`：

```js
x: (event.clientX - centerX) / (width * 0.5)
```

这样物理效果不依赖具体屏幕尺寸。

`onPointerDown` 记录拖动开始。

`onPointerMove`：

- 始终更新 pointer 目标；
- 只有拖动时生成粒子；
- 根据移动速度生成 2 或 4 个粒子。

`onPointerUp`：

- 停止拖动；
- 把鼠标影响减半；
- 恢复抓手光标。

### 进入站点的转场

```js
event.preventDefault();
document.body.classList.add("is-departing");
warpTarget = 1;
setTimeout(() => location.assign(enterLink.href), 820);
```

先阻止立即跳转，播放 820ms 变形，再进入 HTML 中写的 `/blog`。

减少动态模式直接返回，让浏览器正常跳转。

### `boot()`

如果 Canvas context 获取失败：

```js
document.body.classList.add("no-canvas");
return;
```

CSS 会显示降级背景，链接仍可用。

成功时：

```text
resize
绑定交互
开始 render
监听页面可见性
监听主题变化
```

页面隐藏时取消动画，回到页面再恢复，避免后台浪费资源。

## 4. `public/ai-companion.js`

### 根节点与配置

```js
const root = document.querySelector("[data-ai-companion]");
if (!root) return;
```

页面没有 AI 组件时整个脚本立即结束。

随后读取：

```js
root.dataset.authenticated
root.dataset.secure
root.dataset.allowed
root.dataset.userId
root.dataset.csrf
```

这些值来自 EJS 的服务端渲染。

### 状态变量

```js
let state = "guest";
let isOpen = false;
let initialized = false;
let busy = false;
let history = loadHistory();
```

分别表示：

```text
当前 UI 状态
面板是否打开
是否已经查询过后端
是否正在等待 AI
当前标签页历史
```

`busy` 防止用户连续按 Enter 发起多个并发请求。

### 随机 Q 版形象

```js
const mascotImages = ["claude", "deepseek", ...];
```

`randomIndex` 优先使用 `crypto.getRandomValues`，再回退 Math.random。

`setRandomMascot` 更换 `img.src` 和 alt。

### 历史读取

```js
const storageKey = userId ? `bantmetor-ai-chat:${userId}` : "";
```

不同账号不同键。

```js
safeReadJson`
```

处理 JSON 损坏和存储不可用。

读取后只保留：

- 角色是 user/assistant；
- 内容是字符串；
- 最后 30 条。

### 历史保存

`sessionStorage.setItem` 失败不会中断当前聊天，只是失去刷新恢复能力。

### UI 状态切换

`showView(nextState)` 一次控制四个区域：

```text
guest
setup
chat
insecure
```

同时在进入 setup/chat 时聚焦输入框。

### API 统一封装

```js
async function api(path, options = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.method && options.method !== "GET"
      ? { "X-CSRF-Token": csrfToken }
      : {}),
  };
```

把项目 API 的公共规则集中：

- JSON；
- 同源 credentials；
- no-store；
- 修改请求自动附加 CSRF。

```js
if (!response.ok) {
  const error = new Error(...);
  error.code = data?.code;
  error.status = response.status;
  throw error;
}
```

把 HTTP 失败转换成可被 `catch` 处理的 Error。

### 错误翻译

`describeError` 对特殊 code 给出更具体文案：

```text
login-required
csrf
https-required
```

其他错误使用服务器 message。

### 安全创建消息节点

```js
const body = document.createElement("span");
body.textContent = content;
```

不用 `innerHTML`，因此 AI 回复和用户消息中的 HTML 只会显示为文字。

### 初始化

`initialize()` 只在第一次打开时运行：

1. 游客则显示 guest；
2. 不允许则 blocked；
3. 否则 GET `/api/ai/status`；
4. configured 显示 chat；
5. 未配置显示 setup；
6. 错误显示 setup/错误。

### 面板开关和定位

`setOpen` 更新：

- `hidden`；
- `aria-expanded`；
- `aria-label`；
- dock 状态；
- 面板位置。

关闭时把焦点送回开关按钮。

`positionPanel` 只在桌面手动定位，手机使用 CSS 固定布局。

### 拖拽

`applyDockPosition`：

- clamp 到视口；
- 设置 left/top；
- 清除 right/bottom；
- 可选保存 localStorage；
- 更新面板位置。

`handlePointerDrag` 的细节：

- 只接受主键；
- 移动超过 5px 才算拖拽；
- 拖动结束才保存位置；
- 拖拽后的 click 被短暂抑制。

### 保存 Key

提交时：

1. 清空旧错误；
2. 读取并 trim；
3. 空值提示；
4. 禁用按钮；
5. POST `/key`；
6. 成功后清空输入框并显示 chat；
7. 无论成功失败都恢复按钮。

Key 只发送一次，不写 history、不打印、不回填。

### 移除 Key

用户确认后 DELETE `/key`。

成功后回到 setup，并提示已移除。

### 清空聊天

只删除当前浏览器 sessionStorage 对应键，不影响服务器，因为服务器从未存聊天。

### 发送消息

关键顺序：

1. `busy` 防并发；
2. 读取、trim、空检查；
3. Unicode 长度检查；
4. 清空输入；
5. 保存用户消息；
6. 先渲染“正在组织回答”；
7. 请求 `/chat`；
8. 删除 pending；
9. 添加回复；
10. 只保留最近 30 条；
11. 保存并重绘；
12. 恢复按钮和焦点。

提交的 history 是当前消息加入前的最近 12 条，避免把当前消息重复发送两次。

### 键盘

Enter 发送，Shift+Enter 换行；中文输入法组合输入时不触发发送：

```js
!event.isComposing
```

### Escape、关闭和窗口大小

Escape 关闭面板；关闭按钮调用同一个 `setOpen(false)`；窗口 resize 时重新限制位置。

## 5. `public/app.js`：旧任务清单遗留脚本

它处理：

```text
form[data-confirm] 删除确认
.task details 展开后聚焦
```

当前博客模板没有加载这个脚本，也没有 `.task` 页面，因此它是历史遗留文件。

这里集中说明，不为不再执行的旧逻辑重复展开。

---

# 第十部分：`public/styles.css` 的结构

CSS 有 2900 多行，大量是颜色、尺寸和响应式重复声明。这里按结构和作用解释，不逐条重复相同属性。

## 1. 设计变量

根级变量定义：

- 深色与浅色背景；
- 文字色；
- 强调色；
- 边框；
- 字体；
- 间距；
- 阴影。

主题切换只改变根数据属性，组件复用同一变量名。

## 2. 页面骨架

公共类：

```text
site-header
site-nav
site-footer
```

它们让入口、博客、文章、认证和错误页共享导航秩序。

## 3. Landing

对应：

```text
.page-landing
.landing-header
.landing-hero
.enter-site
.drag-hint
```

Canvas 固定在背景，文字和链接在上层。CSS 控制进场、离开转场和移动端位置。

## 4. Blog 和文章

`page-journal`、`journal-shell`、`lead-entry`、`post-row` 形成纵向编辑式排版。

`page-article` 下的重点：

- reading progress 顶部固定条；
- article grid；
- TOC；
- Markdown 元素；
- `.table-scroll`；
- `.video-embed`；
- 评论与点赞。

## 5. Auth

认证页采用左侧说明、右侧表单。

响应式规则在窄屏改为单列。

错误、安全提示、字段说明分别使用固定类，保证不会因一种状态挤坏布局。

## 6. AI 组件

AI 组件样式分为：

```text
dock
panel
guest/setup/chat
message
transcript
form
mobile
```

桌面面板定位由 JS 设置，手机由媒体查询固定。

## 7. Canvas 降级

`no-canvas` 类提供纯 CSS 背景；`noscript` 提示可直接进入博客。

## 8. 可访问性与动效

存在：

- `:focus-visible`；
- `visually-hidden`；
- `prefers-reduced-motion`；
- `aria-*` 对应的视觉状态；
- mobile 断点。

CSS 不是本项目的业务主干，但它决定同一个 EJS 结构能否在桌面和手机上清晰表达。

---

# 第十一部分：测试——代码怎样证明自己没坏

## 1. 测试的总体位置

测试不进入线上请求链路，但它决定一次发布是否允许进入生产。

当前 `test/app.test.js` 有 15 项测试。

## 2. 临时应用环境

测试通常使用辅助函数：

```js
mkdtemp()
createTaskRepository(tempPath)
createApp({ repository, ... })
app.listen(0, "127.0.0.1")
```

`listen(0)` 让操作系统分配随机空闲端口，避免与本地 3000 冲突。

## 3. 为什么不用生产数据库

测试会注册账号、点赞、评论和隐藏评论。

如果连接生产库，测试本身就会污染真实用户数据。

所以临时目录 + 临时 SQLite 是测试边界。

## 4. 页面测试

检查：

- 首页标题；
- 隐私响应头；
- 博客文章；
- GFM 与 KaTeX；
- B站嵌入；
- 标签、归档和关于；
- 404 和健康检查。

这些测试从 HTTP 入口观察最终 HTML，不只看内部函数。

## 5. 认证与社区测试

测试通常需要：

1. GET 页面拿 CSRF；
2. 带 Cookie 和 token 注册；
3. 用注册后的 Cookie 点赞；
4. 评论；
5. 再评论验证冷却；
6. 退出验证旧会话失效；
7. 用户和管理员分别删除评论。

测试实际模拟浏览器多步状态，而不是孤立调用数据库。

## 6. AI 测试

通过注入 `aiResponder`：

```js
createApp({
  repository,
  aiResponder: async () => "模拟回复",
})
```

避免真实调用 DeepSeek，同时仍验证：

- Key Cookie；
- CSRF；
- 登录；
- HTTPS 分类；
- 对话响应；
- 聊天不写数据库。

## 7. 发布前测试

应在发布归档的独立解压目录运行：

```text
npm ci
npm test
npm audit --omit=dev
```

工作区测试通过，不代表归档打包了正确文件。

---

# 第十二部分：部署、Caddy 与备份

## 1. PM2

`deploy/ecosystem.config.cjs`：

```js
name: "task-ledger"
```

进程名保留历史，但运行的是 Bantmetor。

```js
node_args: "--env-file-if-exists=.env"
```

PM2 启动 Node 时读取可选环境文件。

```js
HOST: "127.0.0.1"
```

只接受本机 Caddy 转发。

```js
DB_PATH: path.join(projectRoot, "data", "tasks.db")
```

数据库固定在项目数据目录。

```js
max_memory_restart: "256M"
```

内存异常增长时尝试重启，但这不代替内存泄漏排查。

## 2. Caddy 域名配置

```text
bantmetor.com, www.bantmetor.com {
  reverse_proxy 127.0.0.1:3000
}
```

Caddy：

- 监听 80/443；
- 自动管理证书；
- HTTP 308 到 HTTPS；
- 把请求转到内部 Node；
- 再添加一组安全头。

Node 端口不对公网开放。

## 3. 备份脚本

```js
const source = new DatabaseSync(sourcePath, { readOnly: true });
await backup(source, destinationPath);
source.close();
```

先以只读方式打开，再调用 SQLite backup API。

比运行中直接复制 `.db` 更可靠，因为 WAL 中可能还有未合并写入。

默认文件名：

```text
backups/tasks-UTC时间.db
```

## 4. 数组与路径

脚本支持自定义目标：

```js
process.argv[2] || defaultDestination
```

`resolve` 再转换绝对路径，`mkdir` 创建父目录。

## 5. 发布为什么不用服务器 Git

`/srv/task-ledger` 没有 `.git`。

当前生产过程是：

```text
本地归档
  -> 上传
  -> 临时目录测试
  -> 数据库和完整快照备份
  -> 停 PM2
  -> 解压代码
  -> npm ci
  -> 启动
```

归档必须排除：

```text
.env
data
backups
node_modules
.git
```

否则可能覆盖用户数据或秘密。

## 6. 当前线上事实

已验证：

```text
https://bantmetor.com -> 200
https://www.bantmetor.com -> 200
http://bantmetor.com -> 308
Caddy 80/443 active
Node 127.0.0.1:3000
PM2 online
15 tests pass
```

本地与线上核心业务文件 SHA-256 一致。

---

# 第十三部分：最终阅读方法

以后遇到任意一行陌生代码，可以按以下顺序定位。

## 第一步：它属于哪个文件

```text
server.js -> 启动
app.js    -> 路由与权限
auth.js   -> 身份工具
db.js     -> 数据
posts.js  -> Markdown
ai.js     -> AI 代理
views     -> HTML 结构
public    -> 浏览器行为
test      -> 验证
deploy    -> 运行配置
```

## 第二步：它属于哪条路线

```text
读文章
登录
点赞评论
AI 对话
启动/发布
```

## 第三步：它的输入来自哪里

```text
URL 参数
查询参数
请求体
Cookie
Markdown 文件
SQLite
浏览器事件
```

## 第四步：它产生什么状态

```text
数据库行
Cookie
HTML
JSON
DOM 更新
localStorage
sessionStorage
```

## 第五步：它失败时会影响什么

例如：

- `findPost` 失败：文章 404；
- `findSessionUser` 失败：用户变游客；
- CSRF 失败：写请求 403；
- `toggleLike` 失败：互动写入异常；
- AI Key 读取失败：提示重新配置；
- `/healthz` 失败：部署不应算成功。

## 最后一句话

Bantmetor 的主干可以压缩为：

```text
server.js 启动
  -> app.js 编排请求
  -> auth.js 确认身份与安全
  -> posts.js 和 db.js 提供两类数据
  -> EJS 生成页面
  -> public 脚本增强交互
  -> ai.js 代理外部服务
  -> test 和 deploy 负责交付
```

每段小代码都能放回这张图中的一个位置。只要先定位位置，再逐行理解变量和分支，这个工程就不会再是一堆互不相关的代码。
