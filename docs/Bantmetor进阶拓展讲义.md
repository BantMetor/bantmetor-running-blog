# Bantmetor 全站进阶拓展讲义

这份讲义以当前项目代码和线上站点为依据，不重复原九课的基础内容。

先明确课程边界：

```text
已经掌握：
Node.js、Express、EJS、HTTP、SQLite 基础
Linux、SSH、PM2、Caddy、域名和备份基础

本讲义专注：
全站架构
内容渲染系统
认证与社区状态
前后端交互与缓存
AI 服务代理
测试、归档发布和生产维护
```

线上核验时间：2026-12-08。

已确认：

```text
https://bantmetor.com 返回 200
http://bantmetor.com 返回 308 并跳转到 HTTPS
bantmetor.com 和 www 均解析到 43.128.47.72
关键页面 /、/blog、/archive、/about、/login、/register、/healthz 均返回 200
```

交接说明仍然写着“只有 HTTP、域名未配置”，这部分已经过期。本讲义以 DNS 和 HTTPS 实际响应为准。

---

# 进阶第 1 课：全站架构与请求生命周期

## 1. 当前站点不是单一任务清单

Bantmetor 包含六个主要子系统：

```text
1. 入口体验
   Canvas 黑洞、主题、进入按钮

2. 内容系统
   Markdown 文章、标签、归档、目录、KaTeX、Bilibili

3. 身份系统
   注册、登录、退出、会话

4. 社区互动
   点赞、评论、本人删除、管理员删除

5. AI 分身
   DeepSeek 代理、API Key Cookie、标签页聊天

6. 发布运维
   测试、归档、PM2、Caddy、数据库备份和回滚
```

所有子系统最终都通过同一个 Express 应用提供服务。

## 2. 线上请求路径

```text
浏览器
  -> DNS: bantmetor.com -> 43.128.47.72
  -> Caddy:80
  -> Caddy:443 / TLS
  -> 127.0.0.1:3000
  -> Express
  -> EJS / SQLite / DeepSeek
  -> 浏览器
```

Caddy 自动处理 HTTPS 证书。HTTP 请求会永久跳转到 HTTPS。

Express 仍只监听回环地址：

```text
127.0.0.1:3000
```

公网不能直接访问 Node 端口。

## 3. Express 中间件顺序

请求进入 `src/app.js` 后依次经过：

```text
1. 安全响应头
2. 静态文件
3. JSON 与 URL 编码请求体解析
4. 站点公共变量、CSRF Cookie、当前用户
5. 状态修改请求的 CSRF 校验
6. /api/ai 路由
7. 页面与社区业务路由
8. 404
9. 错误处理
```

这个顺序不是代码风格问题，而是安全边界。

例如：

- 静态文件不需要会话和 CSRF；
- AI 路由必须在进入业务路由前独立挂载；
- CSRF 检查必须在所有 POST/DELETE 之前；
- 当前用户必须在页面渲染前放入 `response.locals`；
- 错误处理必须注册在最后。

## 4. 公共模板结构

页面通过 `views/partials/` 共享：

- `<head>` 公共元信息、样式和早期主题脚本；
- 站点导航；
- 页脚；
- AI 分身组件。

页面级模板：

```text
index.ejs    黑洞入口
blog.ejs     博客首页
post.ejs     文章详情
archive.ejs  归档
about.ejs    关于
auth.ejs     登录/注册
error.ejs    错误页
```

模板不是简单 HTML 拼接。它们依赖 Express 中间件准备的：

```text
currentUser
csrfToken
currentPath
stylesVersion
aiCompanionVersion
aiTransportSecure
aiTransportAllowed
```

## 5. 页面请求与 API 请求

页面请求返回 HTML：

```text
GET /blog/:slug -> EJS
```

AI 请求返回 JSON：

```text
GET    /api/ai/status
POST   /api/ai/key
DELETE /api/ai/key
POST   /api/ai/chat
```

同一个 Express 应用同时承担页面服务和小型 API。

---

# 进阶第 2 课：博客内容系统

## 1. 文章数据来源

文章不是从 SQLite 读取，而是从文件系统读取：

```text
content/posts/*.md
```

文件名决定 slug：

```text
content/posts/tree.md -> /blog/tree
```

读取入口是：

```js
listPosts();
findPost(slug);
listTags();
listArchive();
getPostNavigation(slug);
```

## 2. 每次请求都会读取文件

当前 `listPosts()` 每次调用都会：

1. 扫描 `content/posts`；
2. 读取每个 Markdown 文件；
3. 解析 frontmatter；
4. 渲染正文；
5. 计算阅读时间；
6. 过滤草稿；
7. 按日期倒序排序。

因此新增或修改一篇文章通常不需要重启 PM2。

这是当前站点的设计选择：

```text
文章数量不大、更新频率不高
文件系统作为内容源简单直观
每次读取保证改动立即生效
```

未来文章数量很大时，可以增加缓存、构建索引或内容数据库，但当前没有必要。

## 3. frontmatter

标准格式：

```markdown
---
title: "文章标题"
date: "2026-12-08"
description: "列表摘要"
tags:
  - 笔记
featured: false
draft: false
---
```

字段作用：

| 字段 | 作用 |
| --- | --- |
| `title` | 标题页与列表标题 |
| `date` | 排序、归档和展示 |
| `description` | 页面摘要 |
| `tags` | 标签筛选与归档 |
| `featured` | 当前可保留的内容标记 |
| `draft` | 为真时完全不进入公开列表 |

`draft` 过滤在 `listPosts()` 中完成，因此详情查找也会找不到草稿。

## 4. 日期处理

日期支持：

```text
2026-12-08
2026/12/08
2026-12-08 10:30
```

标准化后会保留日期或精确时间，再按字符串倒序排序。

当前内容使用 `YYYY-MM-DD` 或同类可比较格式，因此倒序字符串排序能够代表时间倒序。

如果未来混用无法比较的格式，排序会出问题。

## 5. 标签和归档

### 标签

`listTags()` 遍历所有公开文章：

```text
统计每个标签出现次数
按中文名称排序
```

标签页不是独立数据库记录，只是对文章 frontmatter 的聚合。

### 归档

`listArchive()`：

```text
取日期前四位作为年份
按年份分组文章
年份倒序
组内文章保持发布日期倒序
```

## 6. 导航和阅读时间

文章导航：

```text
newer：发布日期更近的一篇
older：发布日期更早的一篇
```

阅读时间粗略计算：

```text
汉字数 / 360 + 英文词数 / 220
```

它不是精确阅读行为统计，而是页面提示。

## 7. 当前内容系统的边界

优点：

- 文件可版本控制；
- 写作和渲染简单；
- 不需要文章编辑后台；
- 新增文章风险低。

限制：

- 每个请求重复读取和渲染；
- 文章量大后开销增加；
- 没有在线编辑；
- 文章与数据库互动通过 slug 松关联，没有数据库外键。

---

# 进阶第 3 课：Markdown 渲染与内容安全

## 1. 三套工具的分工

```text
gray-matter：解析 frontmatter
marked：把 Markdown 变成 HTML
KaTeX：把 TeX 公式变成 HTML 和 MathML
```

`src/posts.js` 负责组合这三套工具。

处理链路：

```text
.md 文件
  -> gray-matter 分离元数据和正文
  -> marked + 自定义扩展
  -> HTML
  -> EJS 不转义文章 HTML
  -> 浏览器显示
```

文章正文本身是受信任的项目内容，但仍不能允许任意原始 HTML 或任意 iframe。

## 2. GFM

`marked` 开启：

```js
gfm: true
```

因此支持：

- 表格；
- 删除线；
- 自动链接；
- 围栏代码块；
- 任务列表等常见 Markdown 扩展。

表格渲染器额外包裹：

```html
<div class="table-scroll">...</div>
```

这样宽表格只在局部横向滚动，不会撑宽整页。

## 3. 目录生成

标题渲染时：

1. 从标题内联内容中去掉 HTML；
2. 生成稳定 slug；
3. 对重复 ID 添加 `-2`、`-3`；
4. 把二级和三级标题加入 `toc`。

标题 ID 让目录链接和浏览器滚动定位对应。

重复标题必须去重，否则两个 `<h2 id="notes">` 会让链接只定位到第一个。

## 4. KaTeX

支持：

```text
$行内公式$

$$
块公式
$$

\(行内\)
\[块\]
```

项目自定义两个 marked 扩展：

```text
inlineMath
blockMath
```

KaTeX 使用：

```js
trust: false
throwOnError: false
```

`trust: false` 禁止公式里使用可执行或危险命令。

`throwOnError: false` 让单个错误公式不至于使整篇文章渲染失败。

KaTeX CSS 与字体保存在本站 `/vendor/katex/`，不依赖外部 CDN。

## 5. Bilibili 嵌入扩展

作者写：

```text
::bilibili BVxxxxxxxx | 视频标题
```

扩展只接受：

```text
BV + 8 到 16 位字母数字
```

生成固定播放器：

```text
https://player.bilibili.com/player.html?bvid=...
```

标题和 BVID 都会经过 HTML 转义。

为什么不能直接允许：

```html
<iframe src="任意地址">
```

因为任意 iframe 可以加载钓鱼页面、外部跟踪代码或不可信内容。受控扩展将嵌入能力限制在明确域名和固定 URL 模板中。

## 6. CSP 的双层配合

服务端响应头：

```text
frame-src https://player.bilibili.com
```

只允许这一外部来源作为 frame。

渲染器内部：

```js
renderer.html = () => "";
```

默认丢弃 Markdown 中的原始 HTML。

两层边界：

```text
渲染器：不生成任意 iframe
CSP：即使页面中出现 frame，也只允许 B站播放器
```

## 7. 公式和嵌入怎样进入页面

EJS 文章页必须使用不转义输出来展示已经由渲染器生成的正文 HTML。

这要求更严格地区分：

```text
可信：项目 Markdown 渲染链的受控输出
不可信：评论、用户名、AI 回复
```

用户文本永远应使用 EJS 自动转义。不能因为文章正文用了不转义输出，就把评论也改成不转义。

---

# 进阶第 4 课：SQLite 领域模型与数据访问层

## 1. 数据模型

当前 SQLite 包含：

```text
tasks
users
sessions
likes
comments
```

`tasks` 是早期功能遗留表。当前站点核心社区数据是后四张表。

## 2. users

主要字段：

```text
id
username
password_hash
role
created_at
```

约束：

- `username` 唯一且大小写不敏感；
- 长度 3–24；
- `role` 只能是 `member` 或 `admin`。

密码字段保存的是 `scrypt` 派生结果，不是明文密码。

## 3. sessions

```text
token_hash      主键
user_id         指向 users.id
expires_at      过期时间
created_at      创建时间
```

浏览器 Cookie 保存原始会话令牌，数据库只保存令牌的 SHA-256 哈希。

这样数据库泄露时，攻击者不能直接把数据库中的值当 Cookie 使用。

用户删除时，对应会话通过外键级联删除。

## 4. likes

```text
user_id
post_slug
created_at
PRIMARY KEY (user_id, post_slug)
```

联合主键保证：

```text
同一用户对同一 slug 最多一条点赞记录
```

点赞切换：

```text
尝试 INSERT OR IGNORE
插入成功 -> 点赞
已经存在 -> 删除 -> 取消点赞
```

## 5. comments

```text
id
user_id
post_slug
body
hidden
created_at
```

约束：

- 正文 1–1000 字符；
- `hidden` 只能为 0/1；
- 用户必须存在。

删除评论不是物理 DELETE，而是：

```text
hidden = 1
```

这样保留评论历史和审计痕迹，同时公开页面不再显示。

## 6. 为什么 slug 不是数据库外键

文章存储在 Markdown 文件中，并不在 SQLite 表里。

所以：

```text
likes.post_slug
comments.post_slug
```

无法引用一个 SQL 文章表。

这是文件内容系统与数据库社区系统的边界。

结果：

- 删除某篇文章后，数据库旧互动数据可能保留；
- 重新创建同 slug 文章可能重新关联旧互动；
- 文章 slug 变更需要迁移 likes/comments 数据。

这是后续最值得注意的数据一致性风险。

## 7. 索引

索引：

```text
sessions(expires_at)
likes(post_slug)
comments(post_slug, hidden, created_at)
```

对应查询：

- 清理过期会话；
- 统计某文章点赞；
- 读取某文章未隐藏评论并按时间排序。

索引不是越多越好。它会增加写入成本，应围绕真实查询建立。

## 8. Repository 接口

数据层对业务层提供：

```text
用户读取与创建
管理员同步
会话创建、查找、删除
文章点赞统计与当前用户点赞状态
评论列表、创建、查找和隐藏
最后一次评论时间
```

业务路由不直接拼 SQL。

## 9. 事务和迁移

当前认证、点赞和评论的核心写操作大多是单条语句，因此没有显式事务。

如果未来增加：

```text
删除用户同时匿名化评论
建号同时创建默认设置
文章 slug 修改同时迁移点赞与评论
```

就必须使用事务保证整体成功或整体回滚。

当前也没有正式 schema migration 文件。新增字段时只能依靠 `CREATE TABLE IF NOT EXISTS`，它不会自动修改旧表结构。

因此任何 schema 变化都需要：

- 备份数据库；
- 明确迁移 SQL；
- 测试旧数据库升级；
- 准备回滚策略。

---

# 进阶第 5 课：认证、密码与会话

## 1. 注册

注册表单提交：

```text
username
password
confirmation
returnTo
_csrf
```

处理顺序：

```text
限流
  -> 规范化用户名
  -> 校验用户名
  -> 校验密码
  -> 检查两次密码
  -> 检查重复用户
  -> hashPassword
  -> createUser
  -> createSession
  -> Set-Cookie
  -> 303
```

## 2. 用户名

规范：

```text
3–24 个字符
只允许文字、数字、下划线和连字符
```

用户名先 `trim()`，数据库再使用 `COLLATE NOCASE` 防止仅大小写不同的重复账号。

## 3. 密码哈希

使用 Node `crypto.scrypt`：

```text
随机 16 字节 salt
scrypt 派生 64 字节
保存为 scrypt$salt$hash
```

验证时：

1. 解析算法、salt 和期望哈希；
2. 用提交密码重新派生；
3. 用 `timingSafeEqual` 比较。

为什么不直接 SHA-256：

> 密码需要慢哈希，`scrypt` 有意增加计算成本，降低离线暴力破解速度。

## 4. 登录时的 dummy hash

如果用户名不存在就立刻返回错误，响应速度可能泄露账号是否存在。

项目在用户不存在时仍验证一个固定 `DUMMY_PASSWORD_HASH`：

```text
用户存在：验证真实哈希
用户不存在：验证 dummy hash
```

让两条路径都有密码哈希成本。

## 5. 会话令牌

登录成功：

```js
createOpaqueToken(); // 32 个随机字节
```

浏览器 Cookie 得到原始令牌；

数据库只保存：

```text
SHA-256(原始令牌)
```

每次请求用 Cookie 令牌计算哈希，再查询会话表。

## 6. Cookie 安全属性

会话 Cookie：

```text
HttpOnly
SameSite=Lax
Secure（HTTPS 时）
Path=/
```

含义：

- JavaScript 不能读取；
- 降低跨站自动携带风险；
- HTTPS 下浏览器只在安全连接发送；
- 全站页面可识别会话。

AI Key Cookie 使用更严格的：

```text
HttpOnly
SameSite=Strict
Secure（HTTPS 时）
Path=/api/ai
```

浏览器只在 AI API 路径发送，普通页面资源请求不会携带它。

## 7. 退出

退出时：

1. 从 Cookie 读取令牌；
2. 计算哈希；
3. 删除数据库会话；
4. 清除浏览器会话 Cookie；
5. 清除 AI Key Cookie；
6. 重新生成 CSRF Cookie。

仅清除 Cookie 不足够，服务器会话也必须失效。

## 8. 限流

登录按：

```text
IP + 小写用户名
```

注册按 IP。

当前限流器存在进程内存：

```text
重启后会清空
多实例不能共享状态
```

对单 PM2 实例够用，但不是分布式限流。

## 9. 安全返回路径

登录后的 `returnTo` 只接受站内绝对路径：

```text
/blog/foo
```

拒绝：

```text
//evil.example
https://evil.example
\...
```

防止开放重定向。

---

# 进阶第 6 课：CSRF、授权与社区互动

## 1. CSRF 的完整机制

每位访问者得到：

```text
bm_csrf Cookie
```

表单或前端 API 请求还携带同一个值：

```text
表单：_csrf
API：X-CSRF-Token
```

中间件比较：

```text
Cookie 中的值
请求提交的值
```

不一致就拒绝。

## 2. 哪些请求要校验

```text
POST
PUT
PATCH
DELETE
```

GET 不改变状态，所以不要求 CSRF。

所有状态修改都应经过该中间件，不应允许某个新路由偷偷绕开。

## 3. 点赞

点赞流程：

```text
找到文章
  -> 没有找到：404
  -> 未登录：303 到登录页
  -> 已登录：切换 like
  -> 303 回到文章锚点
```

联合主键保证每用户每文章最多一条点赞。

## 4. 评论

评论限制：

```text
最多 1000 个 Unicode 字符
不能为空
同一用户两次评论至少间隔 20 秒
```

用户输入通过 EJS 转义显示，不能作为 HTML 执行。

## 5. 评论隐藏与权限

管理员或评论本人可以隐藏。

授权判断：

```text
request.user.id === comment.userId
OR
request.user.role === "admin"
```

如果都不是：

```text
403 无权操作
```

页面隐藏删除按钮只是体验设计。服务器仍必须重新检查权限。

## 6. 读取时怎样计算 canDelete

Repository 获取评论时可以接收当前用户：

```text
viewer = null -> 游客
viewer = member -> 只有自己的评论 canDelete
viewer = admin -> 所有评论 canDelete
```

这是展示权限，不等于写权限。真正执行隐藏时，服务器再次验证。

## 7. 403 与 404

评论不存在或已隐藏：

```text
404
```

评论存在但当前用户无权：

```text
403
```

区分两者要考虑是否泄露敏感资源存在性。当前评论是公开内容，因此这种区分可接受。

## 8. 限流和映射表

业务提示通过受控映射：

```js
errors["comment-long"]
```

而不是把 URL 查询参数原样显示。

这样提示文案集中、安全，也不会成为额外输入出口。

---

# 进阶第 7 课：前端系统、主题与缓存

## 1. 服务端模板与浏览器脚本分工

服务端 EJS 负责：

- 页面结构；
- 登录状态相关按钮；
- 文章 HTML；
- CSRF hidden input；
- 公共导航和页脚。

浏览器脚本负责：

- Canvas 动画；
- 主题切换；
- 阅读进度；
- 目录高亮；
- AI 面板与拖拽。

原则：

```text
首屏内容与权限结构优先由服务器生成
持续交互交给浏览器
```

## 2. 黑洞入口

入口是一个双模式页面：

```text
Canvas 可用 -> 绘制动态黑洞、吸积盘、星场和粒子
Canvas 不可用 -> 仍有 CSS 背景和进入按钮
```

这属于渐进增强。

性能考量：

- 手机减少粒子；
- 使用 `requestAnimationFrame`；
- `prefers-reduced-motion` 下终止或降低动画；
- 粒子数量有上限，不能无限增长。

## 3. 双主题

存储键：

```text
bantmetor-theme
```

默认：

```text
dark
```

支持：

```text
dark：黑色事件视界
light：暖白背景与橙黄日面
```

主题状态写在：

```text
document.documentElement.dataset.theme
```

CSS 根据该属性切换变量和 Canvas 配色。

## 4. 为什么主题脚本必须早执行

`theme.js` 在 CSS 前同步读取 `localStorage` 并设置主题属性。

如果等 DOMContentLoaded 再切换：

```text
浏览器先按默认深色绘制
脚本执行后变浅色
用户看到闪黑再变白
```

提前设置可避免错误主题闪烁。

脚本仍处理存储异常：隐私模式或禁用存储时，页面继续使用默认主题。

## 5. 阅读进度和目录

阅读进度：

```text
文章顶部位置
视口高度
文章高度
计算 0–100%
```

目录使用 `IntersectionObserver`：

```text
监听标题进入视口中央区域
给对应目录链接加激活样式
```

比每帧遍历全部标题便宜。

## 6. 静态资源缓存

Express 静态文件：

```text
Cache-Control: public, max-age=3600
```

浏览器一小时可能继续使用旧 CSS 或 JS。

项目用文件修改时间生成版本参数：

```text
/styles.css?v=mtime
/ai-companion.js?v=mtime
```

文件变化后 URL 变化，浏览器自然重新请求。

这比要求用户强制刷新可靠。

## 7. 移动端

已检查宽度：

```text
1160px
390px
320px
```

关键验收：

- 不横向溢出；
- AI 面板在手机上不超出视口；
- 导航可用；
- 主题切换按钮有可访问名称；
- 键盘焦点清楚。

## 8. AI 拖拽交互

AI 角色使用 Pointer Events：

```text
pointerdown
pointermove
pointerup
pointercancel
```

拖动距离小于 5px 仍视为点击。

位置保存在 `localStorage`，但每次应用前会根据当前视口重新 clamp，避免换屏幕后飘出可见区域。

浏览器端创建消息时必须用：

```js
textContent = content
```

不能使用 `innerHTML` 直接放 AI 回复。

---

# 进阶第 8 课：AI 分身端到端设计

## 1. 目标

AI 分身需要同时满足：

```text
读者能聊天
站点不承担用户 API 费用
API Key 不暴露给页面脚本
聊天不写入共享数据库
无 HTTPS 时不接受 Key
```

## 2. 前置条件

使用 AI：

1. 必须是登录用户；
2. 必须通过 HTTPS；
3. 必须提供自己的 DeepSeek API Key。

单条消息最多 1600 字符；历史最多发送 12 条，并限制总字符数。

## 3. API Key 路径

用户提交 Key：

```text
浏览器 POST /api/ai/key
  -> JSON body
  -> CSRF 校验
  -> 登录校验
  -> HTTPS 校验
  -> 格式校验
  -> Set-Cookie bm_ai_key
```

以后浏览器请求 `/api/ai/chat` 时自动携带 Cookie，但 JavaScript 读不到它。

Cookie：

```text
HttpOnly
SameSite=Strict
Secure
Path=/api/ai
Max-Age=7 days
```

普通页面脚本或图片请求不会携带该 Key。

## 4. 为什么不需要把 Key 放进 JS

`public/ai-companion.js` 只发送消息和 CSRF token。服务器从 Cookie 读取 Key，然后调用 AI 供应商。

因此：

```text
浏览器 JS 不知道 Key
本站数据库不保存 Key
共享 HTML 中没有 Key
```

## 5. 服务端 AI 代理

浏览器：

```text
POST /api/ai/chat
message + history
```

服务器：

```text
读取会话用户
读取 Key Cookie
校验 HTTPS
校验消息长度和频率
裁剪历史
加入 system prompt
调用 DeepSeek
返回 reply JSON
```

浏览器从不直接连接 DeepSeek，所以 CSP 可以保持：

```text
connect-src 'self'
```

## 6. 人设与隐私

系统提示词只包含：

- 公开兴趣；
- 公开表达风格；
- 对私人信息的拒绝规则；
- “不冒充真实人物作出私人承诺”的边界。

它不加载人物画像原始文件。

同时，发送给 AI 供应商的用户消息仍属于外部数据处理。页面应明确提示消息会发送给配置的 AI 服务商。

## 7. 聊天记录

记录存放：

```text
sessionStorage["bantmetor-ai-chat:<userId>"]
```

特点：

- 按账号区分；
- 只存在当前标签页；
- 关闭标签页通常清除；
- 页面刷新仍可能保留；
- 不写 SQLite；
- 不在其他账号页面显示。

退出或重新登录会清除 Key Cookie。客户端脚本也会根据用户 ID 使用不同历史键。

## 8. AI 请求限流

每用户 15 分钟最多 40 次，触发后短时阻断。

它保护：

- 本站服务器不被轻易刷爆；
- 不必要的外部调用；
- 用户误连点。

但当前限流器在单进程内存中，重启会清空。

## 9. 供应商错误

401/403：

```text
Key 无效，清除 Key Cookie
```

429：

```text
供应商限流
```

45 秒超时：

```text
504
```

无有效回复：

```text
502
```

错误映射把供应商内部响应转换成站点可理解的信息，不把 Key 或原始请求写入日志。

## 10. 无 HTTPS 为什么禁用

Key 会从浏览器发送到本站服务器。没有 TLS 时，传输路径可能被读取。

本地 `localhost/127.0.0.1` 被视为安全测试环境。

`ALLOW_INSECURE_AI=true` 只能用于短暂测试，且页面必须显示明文警告；生产环境应保持：

```text
ALLOW_INSECURE_AI=false
```

---

# 进阶第 9 课：测试、发布与线上运维

## 1. 当前测试基线

源码有 15 项测试：

- 入口与隐私响应头；
- AI 组件加载；
- AI 传输安全分类；
- 博客列表与文章；
- GFM 与 KaTeX；
- Bilibili 嵌入和珂学文章；
- 标签、归档、关于；
- 健康检查与 404；
- 游客互动登录提示；
- 注册、评论、点赞；
- 评论转义和发送冷却；
- 登录与 CSRF；
- AI Key Cookie 和聊天不落库；
- 本人/管理员评论权限；
- 退出会话失效。

交接文档中的“11/12 tests”是历史快照，不是当前源码基线。

## 2. 测试隔离

测试通常：

1. 创建临时数据库；
2. 启动随机端口；
3. 发送真实 HTTP 请求；
4. 使用受控 AI 响应替代外部服务；
5. 检查 HTML 或 JSON；
6. 关闭服务器并删除临时数据。

不依赖线上数据库、不调用真实 DeepSeek、不污染开发数据。

## 3. 发布流程

服务器不是 Git 工作区，不能直接 `git pull`。

当前发布链：

```text
本地源码
  -> 制作 tar.gz 归档
  -> 检查敏感文件
  -> 本地独立目录测试
  -> 上传 /tmp
  -> 服务器临时目录测试
  -> 备份数据库和完整站点快照
  -> 停止 PM2
  -> 解压覆盖代码
  -> npm ci --omit=dev
  -> 重启 PM2
  -> 健康检查和公网验收
```

## 4. 归档不能包含什么

```text
.env
data/*.db
data/*.db-wal
data/*.db-shm
backups/
node_modules/
.git/
ssh private key
API key
```

归档应保留：

```text
src/
views/
public/
content/posts/
deploy/
test/
package.json
package-lock.json
```

## 5. 为什么先停止 PM2

归档覆盖代码时，如果 Node 仍在运行，请求可能读到：

```text
新路由 + 旧模板
旧模块 + 新静态资源
部分覆盖的依赖
```

停止进程可以让文件更新窗口更一致。

当前单实例部署会有短暂停机，这是可接受取舍。

## 6. 数据库与环境变量必须保留

发布归档不包含：

```text
/srv/task-ledger/data/
/srv/task-ledger/.env
```

所以解压覆盖代码不会影响：

- 注册用户；
- 密码哈希；
- 会话；
- 点赞；
- 评论；
- 管理员配置。

但仍必须发布前使用：

```bash
npm run backup
```

并记录完整代码快照路径。

## 7. 哈希和归档检查

本地：

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath $archive
```

归档清单：

```powershell
tar -tzf $archive
```

检查：

- 无绝对路径；
- 无 `../`；
- 无数据库；
- 无 `.env`；
- 无私钥；
- 无 `node_modules`；
- package 脚本没有未知安装钩子。

## 8. 服务器临时目录测试

不要直接在线上目录解压未测试版本。

先：

```bash
rm -rf /tmp/bantmetor-release-test
mkdir -p /tmp/bantmetor-release-test
tar -xzf /tmp/bantmetor-release.tar.gz -C /tmp/bantmetor-release-test
cd /tmp/bantmetor-release-test
npm ci --omit=dev
npm test
```

临时目录使用临时数据库，不会碰线上数据。

## 9. 线上验收

至少检查：

```text
PM2 online
/healthz -> ok
首页 200
/blog 200
文章详情 200
/login 200
/register 200
静态样式为新版本
AI 路由正常返回安全状态
公网 HTTPS 正常
Node 只监听 127.0.0.1:3000
```

还要用浏览器检查：

- 无 JavaScript 控制台错误；
- 双主题；
- Canvas；
- 文章公式和视频；
- 移动端无横向滚动。

## 10. 备份与回滚

数据库备份：

```bash
cd /srv/task-ledger
npm run backup
```

完整代码快照：

```bash
stamp=$(date +%Y%m%d-%H%M%S)
mkdir -p /home/ubuntu/bantmetor-backups
tar \
  --exclude=task-ledger/node_modules \
  --exclude=task-ledger/.git \
  -czf "/home/ubuntu/bantmetor-backups/bantmetor-before-$stamp.tar.gz" \
  -C /srv task-ledger
```

回滚代码时：

1. 再备份当前数据库；
2. 停止 PM2；
3. 解压旧快照到临时目录；
4. 只替换被版本管理的代码；
5. 保留当前 `data/` 和 `.env`；
6. 安装依赖；
7. 启动并验收。

代码回滚和数据库回滚必须分开决定。

## 11. 当前线上已确认状态

已验证：

```text
https://bantmetor.com -> 200
http://bantmetor.com -> 308 -> https://bantmetor.com
Caddy 在 80/443 提供服务
Node 仍为内部 127.0.0.1:3000
关键页面全部 200
HTTPS 下 CSRF Cookie 带 Secure
```

当前还需要注意：

```text
接力文档中“无 HTTPS/无域名”已过期
实际响应未观察到 Strict-Transport-Security
站点仍使用 noindex, nofollow
服务器位于香港，不走大陆 ICP 备案流程
```

最后一点不要理解为“没有其他合规要求”，而是说它与大陆服务器 ICP 前置路径不同。

## 12. 交接文档漂移

高级工程质量的一部分是判断文档是否仍可信。

本次出现了：

```text
文档：仅 HTTP，域名和 HTTPS 未配置
现实：域名解析正常，HTTP 308 跳转 HTTPS
文档：11/12 tests
现实：当前源码 15 tests
```

处理原则：

1. 生产状态以实时 DNS、HTTP 和服务器检查为准；
2. 仍保留交接文档作为操作风险和发布流程依据；
3. 新发布前更新文档；
4. 不要把过期状态继续复制到新指南。

---

# 全站关键边界总结

## 信任边界

```text
用户评论和用户名：不可信，必须转义
AI 用户消息和历史：不可信
Markdown 原始 HTML：默认过滤
Bilibili：受控语法与域名白名单
API Key：HttpOnly Cookie，只发送到 /api/ai
管理员角色：必须服务端检查
```

## 状态边界

```text
文章：文件系统
账号/会话/互动：SQLite
主题：localStorage
AI 对话：sessionStorage
AI Key：HttpOnly Cookie
发布版本：tar.gz
```

## 运行边界

```text
Caddy：公网 TLS 与反向代理
Node：仅本机 3000
SQLite：单进程文件数据库
DeepSeek：通过服务端代理调用
```

## 发布边界

```text
可以覆盖：代码、模板、静态资源、文章
必须保留：data、backups、.env
必须测试：归档、临时目录、线上关键路径
必须记录：归档哈希、备份路径、验收结果
```

# 自测

1. 为什么文章修改通常不需要重启 PM2？
2. Markdown 原始 HTML 被过滤后，Bilibili 为什么仍能嵌入？
3. CSP 的 `frame-src` 与渲染器过滤分别防什么？
4. 点赞联合主键解决什么问题？
5. 评论为什么使用隐藏而不是物理删除？
6. 为什么数据库只存会话令牌哈希？
7. AI Key Cookie 为什么限制路径为 `/api/ai`？
8. AI 聊天为什么不写入站点数据库？
9. 主题脚本为什么要在 CSS 前执行？
10. 静态资源版本参数解决什么故障？
11. 服务器为什么不能直接 `git pull`？
12. 为什么发布归档不能包含 `.env` 和 `data/`？
13. 为什么代码回滚不能顺带覆盖数据库？
14. 当前线上 HTTPS 已启用后，交接文档还要怎样维护？
