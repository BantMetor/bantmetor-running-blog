# Bantmetor 全站进阶框架导读

这份导读不再讲原来的九课基础。它假设你已经理解 Node.js、Express、EJS、SQLite、Linux、PM2、Caddy 和 HTTPS。

当前任务是看懂一个已经上线的复杂单体应用，并在不破坏数据的前提下继续修改和发布。

正式站点：

```text
https://bantmetor.com
```

---

# 第一部分：全站总地图

## 1. 一张图看懂 Bantmetor

```text
用户浏览器
  |
  | HTTPS
  v
Caddy:443
  |  反向代理
  v
Express:127.0.0.1:3000
  |
  +--> 页面路由
  |      |
  |      +--> EJS 模板
  |      +--> Markdown 文章渲染
  |
  +--> 账号与社区路由
  |      |
  |      +--> 会话/Cookie
  |      +--> 点赞/评论 SQLite
  |
  +--> /api/ai
         |
         +--> 用户 Key Cookie
         +--> DeepSeek

静态资源：public/
文章源：content/posts/
持久数据：data/tasks.db
```

## 2. 全站有五类状态

理解复杂应用最重要的不是函数数量，而是先分清状态放在哪里。

| 状态 | 存储位置 | 生命周期 |
| --- | --- | --- |
| 文章 | Markdown 文件 | 发布文件后立即生效 |
| 账号、会话、点赞、评论 | SQLite | 持久保存 |
| 主题 | `localStorage` | 同浏览器长期保存 |
| AI 角色位置 | `localStorage` | 同浏览器长期保存 |
| AI 对话 | `sessionStorage` | 当前标签页 |
| AI API Key | HttpOnly Cookie | 最长 7 天，只在 `/api/ai` 发送 |

这张表能回答很多产品问题：

```text
为什么换设备后主题消失？
为什么关闭标签页后 AI 对话消失？
为什么换浏览器后还需要重新填 Key？
为什么文章不需要重启就更新？
为什么点赞和评论重启后还在？
```

## 3. 全站有四条主请求路线

### 读取文章

```text
GET /blog/:slug
  -> Caddy
  -> Express
  -> findPost()
  -> Markdown/KaTeX/B站渲染
  -> SQLite 读取互动
  -> EJS
```

### 登录

```text
POST /login
  -> CSRF
  -> 限流
  -> scrypt 校验
  -> 创建服务器会话
  -> 设置 HttpOnly Cookie
```

### 社区互动

```text
POST 点赞/评论/隐藏
  -> CSRF
  -> 当前用户
  -> 业务权限
  -> SQLite
  -> 303 回文章
```

### AI 对话

```text
POST /api/ai/chat
  -> CSRF
  -> 当前用户
  -> HTTPS
  -> Key Cookie
  -> 本站代理 DeepSeek
  -> JSON 回复
```

九讲内容全部围绕这四条路线展开。

## 4. 五个安全边界

```text
边界一：用户输入 -> HTML 输出
  评论与用户名必须转义

边界二：用户输入 -> SQL
  用户值必须参数化

边界三：浏览器 -> AI Key
  Key 只进 HttpOnly 路径受限 Cookie

边界四：普通用户 -> 管理操作
  服务端检查本人或管理员

边界五：发布归档 -> 生产目录
  不覆盖数据库、备份和 .env
```

---

# 第二部分：九讲的整体位置

| 进阶课 | 在全站中的位置 | 核心问题 |
| --- | --- | --- |
| 1 | 系统总架构 | 请求经过谁，状态放在哪里 |
| 2 | 内容源 | Markdown 怎样成为博客 |
| 3 | 内容渲染 | Markdown/公式/视频怎样安全生成 HTML |
| 4 | 持久化模型 | 用户和互动怎样组织在 SQLite |
| 5 | 身份层 | 登录状态怎样被安全建立和验证 |
| 6 | 授权层 | 谁能点赞、评论和删除评论 |
| 7 | 表现与交互层 | 主题、Canvas、缓存和浏览器脚本怎样协作 |
| 8 | 外部服务层 | AI Key 和对话怎样经过本站代理 |
| 9 | 工程交付层 | 新版本怎样测试、发布、验证和回滚 |

可以压缩成：

```text
第 1 课画地图
第 2–3 课看内容
第 4 课看数据
第 5–6 课看身份与权限
第 7 课看浏览器
第 8 课看外部服务
第 9 课把一切交付到生产
```

---

# 第三部分：进阶第 1 课的功能框架

## 功能：Express 接收全站请求

### 它在整体中负责什么

Express 是整个站点唯一统一的请求入口：

```text
页面请求
静态资源请求
登录注册请求
社区写入请求
AI JSON 请求
```

都先进入同一个应用。

### 中间件顺序

```text
安全响应头
  -> public 静态文件
  -> body 解析
  -> 公共站点变量与当前用户
  -> CSRF 检查
  -> AI 路由
  -> 页面业务路由
  -> 404
  -> 500
```

### 为什么“加载当前用户”在 CSRF 前

CSRF 中间件不需要用户身份也能比较 token，但后续业务和 AI 接口需要当前用户。

请求加载公共变量时会：

```text
读取会话 Cookie
  -> 哈希
  -> 查询 sessions + users
  -> request.user
```

### 输出

页面路由返回 HTML，AI 路由返回 JSON。

### 阅读方法

看到任何 URL，先判断：

```text
它是静态文件还是动态路由？
它是页面还是 JSON API？
它需要当前用户吗？
它会修改状态吗？
```

---

# 第四部分：进阶第 2、3 课的功能框架

## 功能：文章列表与详情

### 整体位置

文章系统位于 SQLite 之前：

```text
文件系统
  -> 解析
  -> 渲染
  -> EJS
```

社区数据库只提供互动，不保存文章正文。

### 入口

```text
GET /blog
GET /blog/:slug
GET /archive
GET /blog?tag=...
```

### 数据路线

```text
content/posts/*.md
  -> listPosts()
  -> frontmatter
  -> Markdown HTML
  -> 日期/标签/阅读时间
  -> blog/post/archive EJS
```

### 功能：Markdown 渲染

渲染路线：

```text
gray-matter 分离 frontmatter
  -> marked 解析 GFM
  -> 自定义公式扩展
  -> 自定义 Bilibili 扩展
  -> 标题 ID 与目录
  -> 安全 HTML
```

### 功能：KaTeX

```text
Markdown 公式
  -> 自定义 tokenizer
  -> katex.renderToString
  -> HTML + MathML
  -> 本地 KaTeX CSS/字体
```

### 功能：B站嵌入

```text
::bilibili BV号 | 标题
  -> 严格 BVID 校验
  -> 固定 player.bilibili.com URL
  -> iframe
  -> CSP frame-src 白名单
```

### 内容系统的关键边界

```text
frontmatter：由项目作者控制
Markdown 正文：项目内容，但原始 HTML 默认过滤
评论和用户名：用户文本，必须 EJS 转义
```

不能因为文章正文使用不转义 HTML 输出，就把用户评论也视为可信 HTML。

---

# 第五部分：进阶第 4 课的功能框架

## 功能：持久保存用户与互动

### 整体位置

```text
Express 业务路由
  -> Repository
  -> SQLite
```

路由负责规则，Repository 负责 SQL。

### 数据模型

```text
users
  |
  +-- sessions
  +-- likes
  +-- comments
```

文章只在 `likes/comments` 中通过 slug 字符串出现。

### users

保存身份：

```text
id
username
password_hash
role
```

### sessions

保存登录状态：

```text
token_hash
user_id
expires_at
```

数据库不保存浏览器原始令牌。

### likes

联合主键：

```text
(user_id, post_slug)
```

保证每用户每文章最多一次点赞。

### comments

保存评论、所属用户、所属文章、隐藏状态。

### 整体功能分工

| 操作 | 路由规则 | 数据接口 | 数据变化 |
| --- | --- | --- | --- |
| 注册 | 校验/限流 | `createUser` | 新 users 行 |
| 登录 | 密码校验 | `createSession` | 新 sessions 行 |
| 点赞 | 登录/CSRF | `toggleLike` | likes 行增删 |
| 评论 | 长度/频率 | `createComment` | comments 行 |
| 删评论 | 本人/管理员 | `hideComment` | hidden 变 1 |

### 关键风险

文章 slug 不是数据库外键。修改 slug 时必须一起迁移互动数据。

---

# 第六部分：进阶第 5、6 课的功能框架

## 功能：注册

完整链路：

```text
POST /register
  -> CSRF
  -> 注册限流
  -> 用户名/密码校验
  -> 重复检查
  -> scrypt 哈希
  -> 写 users
  -> 写 sessions
  -> Set-Cookie
  -> 303
```

## 功能：登录

```text
POST /login
  -> CSRF
  -> 按 IP + 用户名限流
  -> 查找用户
  -> scrypt 验证或 dummy hash
  -> 创建会话
  -> 设置 Cookie
  -> 安全 returnTo
```

## 功能：每次请求识别当前用户

```text
bm_session Cookie
  -> SHA-256
  -> sessions.token_hash
  -> JOIN users
  -> request.user
```

## 功能：退出

```text
读取会话令牌
  -> 删除数据库会话
  -> 清 Cookie
  -> 清 AI Key
  -> 更新 CSRF
```

## 功能：CSRF 保护

```text
bm_csrf Cookie
  + _csrf 表单字段或 X-CSRF-Token 请求头
  -> 恒定时间比较
```

所有 POST/DELETE 都先通过这一层。

## 功能：评论权限

读取文章时：

```text
Repository 计算 canDelete
  -> 页面决定是否显示按钮
```

执行隐藏时：

```text
再次读取评论
  -> 当前用户是本人或管理员？
  -> 是：hidden = 1
  -> 否：403
```

### 身份与授权怎样放在全站图里

```text
认证：证明你是谁
  login -> session -> request.user

授权：决定你能不能做
  request.user + resource owner + role

CSRF：证明请求来自本站页面
  cookie token + request token
```

三者不能互相替代。

---

# 第七部分：进阶第 7 课的功能框架

## 功能：EJS 页面

```text
Express 数据
  -> views/页面模板
  -> views/partials/公共结构
  -> HTML
```

页面结构主要来自服务器，浏览器负责持续交互。

## 功能：Canvas 黑洞入口

```text
index.ejs
  -> landing.js
  -> Canvas
  -> requestAnimationFrame
```

没有 Canvas 时，仍有 CSS 和进入链接。

## 功能：双主题

```text
localStorage
  -> theme.js
  -> documentElement.dataset.theme
  -> CSS 变量
  -> Canvas 配色
```

主题脚本在 CSS 前执行，避免闪烁。

## 功能：阅读进度与目录

```text
文章 DOM
  -> site.js
  -> scroll 计算进度
  -> IntersectionObserver 高亮目录
```

## 功能：AI 角色拖动

```text
pointerdown
  -> pointermove
  -> 限制在视口内
  -> pointerup
  -> localStorage
```

## 功能：静态资源缓存更新

```text
styles.css mtime
  -> stylesVersion
  -> /styles.css?v=...
```

文件变化，版本变化，浏览器重新获取。

### 浏览器层的关键边界

```text
服务器输出：权限所需结构
浏览器脚本：增强交互
用户/AI 文本：使用 textContent，不拼 innerHTML
```

---

# 第八部分：进阶第 8 课的功能框架

## 功能：设置 AI Key

```text
浏览器 POST /api/ai/key
  -> CSRF
  -> 登录
  -> HTTPS
  -> Key 格式
  -> HttpOnly Cookie
```

Cookie 只在：

```text
/api/ai
```

发送。

## 功能：AI 对话

```text
浏览器 message + history
  -> /api/ai/chat
  -> 登录/HTTPS/CSRF
  -> 用户限流
  -> 读取 Key Cookie
  -> 裁剪历史
  -> 加入 system prompt
  -> DeepSeek
  -> JSON reply
```

## 功能：聊天记录

```text
sessionStorage["bantmetor-ai-chat:用户ID"]
```

不进入本站数据库。

## 功能：安全状态

```text
未登录 -> guest
非 HTTPS -> blocked
无 Key -> setup
有 Key -> chat
```

### AI 在整体系统中的位置

```text
AI 是页面上的浏览器交互
AI 是本站服务器上的受保护代理
AI 是外部 DeepSeek 请求
AI 不是本站 SQLite 中保存的聊天记录
```

---

# 第九部分：进阶第 9 课的功能框架

## 功能：本地测试

```text
源码
  -> 临时 SQLite
  -> 随机端口
  -> HTTP 请求
  -> HTML/JSON 断言
```

当前 15 项测试覆盖内容、安全、互动、AI 和会话。

## 功能：制作发布归档

```text
代码、模板、文章、静态资源、配置模板
  -> tar.gz
  -> 敏感文件检查
  -> SHA-256
```

不能包含运行时状态：

```text
data
backups
.env
node_modules
.git
```

## 功能：服务器发布

```text
上线前检查
  -> 数据库备份
  -> 完整站点快照
  -> 上传归档
  -> 临时目录测试
  -> 停 PM2
  -> 覆盖代码
  -> npm ci
  -> 启动 PM2
```

## 功能：线上验收

```text
/healthz
  -> JSON ok

首页、博客、文章、登录、注册
  -> HTTP 200

浏览器
  -> 主题/Canvas/文章/AI/移动端
```

当前公网入口已验证：

```text
https://bantmetor.com
```

HTTP 请求自动 308 到 HTTPS。

## 功能：回滚

```text
代码回滚
  -> 使用发布前 tar.gz

数据库回滚
  -> 仅在明确需要时使用 SQLite 备份
```

两类回滚必须分开判断。

### 文档与现实的冲突

本次实际检查发现：

```text
交接文档写的是 HTTP/IP
线上实际为域名 + HTTPS

交接文档写 11/12 tests
当前源码为 15 tests
```

因此发布前应先验证现实，再更新交接文档。

---

# 第十部分：一张总表串起九课

| 用户看到的功能 | 浏览器负责 | 服务端负责 | 状态位置 |
| --- | --- | --- | --- |
| 黑洞入口 | Canvas/主题 | 返回入口模板 | 浏览器偏好 |
| 博客列表 | 无特殊交互 | 扫 Markdown/排序/过滤 | 文件 |
| 文章正文 | 阅读进度/目录 | Markdown/KaTeX/B站渲染 | 文件 |
| 注册登录 | 提交表单 | 限流/密码校验/会话 | SQLite + Cookie |
| 点赞 | 提交 POST | CSRF/登录/切换 | SQLite |
| 评论 | 提交 POST/删除按钮 | CSRF/长度/频率/授权 | SQLite |
| 主题 | localStorage/重绘 | 不参与 | 浏览器 |
| AI | 面板/拖拽/sessionStorage | Key Cookie/代理/限流 | Cookie + 浏览器 |
| 发布 | 无用户操作 | 归档/测试/PM2/验收 | 服务器文件 + SQLite |

# 最终框架

```text
页面入口：
Caddy -> Express -> 路由 -> EJS

内容入口：
Markdown -> Marked/KaTeX/扩展 -> HTML

身份入口：
表单 -> CSRF -> 密码校验 -> Session

社区入口：
Session -> 授权 -> SQLite

AI 入口：
Session -> CSRF -> HTTPS -> Key Cookie -> 本站代理 -> DeepSeek

交付入口：
测试 -> 归档 -> 临时验证 -> 备份 -> 发布 -> 公网验收
```

以后看任何新功能，只问五件事：

```text
它从哪里进入？
它位于哪条请求路线？
它信任哪些数据？
它把状态放在哪里？
它发布后怎样验证和回滚？
```

这五个问题能够把当前全站的所有模块放在同一张框架中。
