# Bantmetor

一座带交互黑洞入口的个人记录站。首页使用 Canvas 绘制吸积盘、光子环、星场和鼠标粒子拖尾；点击“进入观测站”后过渡到统一深色配色的博客。

![黑洞入口](artifacts/blog-redesign/landing-canvas2d.png)

![博客首页](artifacts/blog-redesign/blog-desktop.png)

## 页面

- `/`：交互黑洞入口
- `/blog`：文章列表与标签筛选
- `/blog/:slug`：Markdown 文章、目录和阅读进度
- `/archive`：按年份与标签归档
- `/about`：站点介绍
- `/healthz`：服务健康检查

## 本地运行

```powershell
cd C:\Users\Admin\Desktop\研讨课论文要求\node-task-app
npm install
npm run dev
```

浏览器打开 <http://localhost:3000>。入口动画位于首页，博客正文可直接通过 `/blog` 访问。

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

测试覆盖入口、博客列表、文章、标签、归档、关于页、404、健康检查和隐私响应头。

## 搜索与访问

页面返回 `X-Robots-Tag: noindex, nofollow`，并提供禁止抓取的 `robots.txt`。这只能降低被搜索引擎收录的概率，不能限制知道 IP 的人访问。当前没有登录系统，不能存放隐私内容。

生产配置位于 `deploy/`，云服务器操作见 [部署手册](docs/部署手册.md)。
