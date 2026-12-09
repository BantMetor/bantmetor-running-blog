# Bantmetor

一座带交互天体入口的个人记录站。默认使用黑色黑洞，也可以切换为暖白浅色与橙黄日面；首页使用 Canvas 绘制吸积盘、光子环、星场和鼠标粒子拖尾。游客可以阅读全部公开记录，注册用户可以对文章点赞、评论并使用站内 AI 分身“御姐”。

![黑洞入口](artifacts/blog-redesign/landing-canvas2d.png)

![博客首页](artifacts/blog-redesign/blog-desktop.png)

## 页面

- `/`：交互黑洞入口
- `/blog`：文章列表与标签筛选
- `/blog/:slug`：GFM Markdown、KaTeX 公式、目录和阅读进度
- `/archive`：按年份与标签归档
- `/about`：站点介绍
- `/login`：登录
- `/register`：公开注册
- `/healthz`：服务健康检查

## 账号与互动

- 未登录：阅读全部文章，不显示评论输入框和点赞按钮。
- 已登录：每篇文章可点赞或取消点赞，每篇每账号只计一次。
- 已登录：可发表最长 1000 个字符的评论，并移除自己的评论。
- 管理员：可移除任何用户的评论，但没有文章编辑后台。
- 游客注册后可立即使用，无需邮件验证。

## 御姐 AI 分身

博客内页包含一个可自由拖动、随机选用 Q 版形象的 AI 对话入口。点击角色后才展开面板；成员需要登录并填入自己的 DeepSeek API Key。

- API Key 保存在 `HttpOnly`、`SameSite=Strict`、路径为 `/api/ai` 的 Cookie 中，前端 JavaScript 读不到。
- 聊天记录只保存在当前账号、当前标签页的 `sessionStorage`，不写入本站数据库。
- API Key 和聊天内容不会进入共享页面；退出登录、重新登录都会清除 Key Cookie。
- 公网 HTTP 页面禁止设置 Key，正式使用前必须先配置 HTTPS。
- 如需短暂测试，可在服务端临时设置 `ALLOW_INSECURE_AI=true`；页面会显示明文传输警告，测试后应立即恢复为 `false` 并移除浏览器中的 Key。
- 消息会发送给配置的 AI 服务商。默认接口为 DeepSeek，可通过 `AI_API_URL`、`AI_MODEL` 调整。
- 人设只使用整理后的公开兴趣、表达风格和隐私禁令，不加载人物画像原始文件。
- Q 版素材可通过 `python scripts/prepare-ai-mascots.py` 从指定截帧目录重新生成透明 WebP。

文章内容仍来自 `content/posts/*.md`。Markdown 支持 GFM 表格与代码块，LaTeX 支持 `$...$`、`$$...$$`、`\(...\)` 和 `\[...\]`；互动数据保存在 SQLite。

## 配置管理员

复制配置：

```powershell
Copy-Item .env.example .env
```

在 `.env` 中设置：

```text
ADMIN_USERNAME=你的管理员用户名
ADMIN_PASSWORD=至少十个字符的强密码
SESSION_DAYS=7
```

应用启动时会创建管理员，或者同步该管理员的最新密码。密码使用 Node.js `scrypt` 哈希后存入数据库，`.env` 不提交 Git。

如果未配置管理员，普通注册、点赞和评论仍可使用，但没有人能跨账号移除评论。

> 当前线上入口仍是 HTTP。HTTP 只能用于内部测试；不要在未启用 HTTPS 时公开邀请他人注册或使用常用密码。

## 本地运行

```powershell
cd C:\Users\Admin\Desktop\研讨课论文要求\node-task-app
npm install
npm run dev
```

浏览器打开 <http://localhost:3000>。入口动画位于首页，博客正文可直接通过 `/blog` 访问。

注册一个账号后即可测试点赞和评论。会话 Cookie 为 HttpOnly、SameSite=Lax，在 HTTPS 下会自动添加 Secure 标记。

## 添加文章

在 `content/posts/` 新建 `.md` 文件，文件名会成为 URL：

```text
content/posts/my-note.md -> /blog/my-note
```

文件头格式：

```markdown
---
title: "文章标题"
date: "2026-12-08"
description: "列表页摘要"
tags:
  - 笔记
featured: false
draft: false
---

从这里开始写正文。
```

标题、日期、摘要、标签和正文会自动进入列表、归档、文章目录与阅读时间计算。草稿设置 `draft: true` 后不会显示。

## 视觉与交互

- 入口和博客共用深色、暖金色、冷蓝色和细线体系
- 页面区块不使用圆角卡片，只有确实需要的元素使用小圆角
- 文章列表采用纵向编排与横线分隔，不使用卡片网格
- 手机降低粒子数量并调整黑洞位置
- 支持键盘进入、`prefers-reduced-motion` 和直接访问 `/blog`
- Canvas 不可用时仍有可读的深色 CSS 背景和进入链接

## 测试

```powershell
npm test
```

测试覆盖入口、博客列表、文章、标签、归档、关于页、404、健康检查、隐私响应头、AI Key Cookie 隔离、CSRF 和模拟对话。

## 搜索与访问

页面返回 `X-Robots-Tag: noindex, nofollow`，并提供禁止抓取的 `robots.txt`。这只能降低被搜索引擎收录的概率，不能限制知道 IP 的人访问。

认证与互动已包含：

- 密码哈希；
- 数据库会话；
- HttpOnly Cookie；
- CSRF 表单令牌；
- 登录失败次数限制；
- 评论长度和发送频率限制；
- EJS 自动转义和参数化 SQL；
- 本人/管理员评论移除权限。

生产配置位于 `deploy/`。新 Agent 接手发布时，先阅读
[新 Agent 部署交接说明](docs/新Agent部署交接说明.md)；云服务器背景操作见
[部署手册](docs/部署手册.md)。

已经掌握原九课、希望进一步理解当前全站实现时，从
[Bantmetor 全站进阶课程大纲](docs/Bantmetor进阶课程大纲.md)开始，配套材料包括：

- [进阶拓展讲义](docs/Bantmetor进阶拓展讲义.md)
- [进阶通俗讲义](docs/Bantmetor进阶通俗讲义.md)
- [进阶框架导读](docs/Bantmetor进阶框架导读.md)
- [底层代码精读](docs/Bantmetor底层代码精读.md)
- [域名与 HTTPS 上线细节](docs/域名与HTTPS上线细节.md)
