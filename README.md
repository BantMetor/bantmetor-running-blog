# 任务簿

一个用于学习 Node.js Web 部署的最小动态应用。它不使用 WordPress、模板站点或前端框架，代码完全属于这个项目。

![任务簿页面](artifacts/home-tasks-final.png)

## 当前功能

- 新增、编辑、完成和删除任务
- 使用 Node.js 内置 SQLite 持久保存数据
- Express + EJS 服务端渲染，无前端构建步骤
- 支持桌面与手机布局
- 提供健康检查、输入校验、HTML 转义和基础安全响应头
- 包含自动化测试、PM2 配置和 Caddy 部署配置

## 本地运行

需要 Node.js 24 或更高版本。

```powershell
cd C:\Users\Admin\Desktop\研讨课论文要求\node-task-app
npm install
npm run dev
```

浏览器打开 <http://localhost:3000>。

首次运行时会在 `data/tasks.db` 创建数据库。该文件不会提交到 Git。

## 常用命令

```powershell
npm run dev
npm start
npm test
node scripts/backup-db.mjs
```

`npm run dev` 会在代码变化后自动重启。按 `Ctrl+C` 停止。

## 环境配置

复制 `.env.example` 为 `.env` 后可修改：

```text
HOST=0.0.0.0
PORT=3000
DB_PATH=data/tasks.db
```

没有 `.env` 时也会使用上述默认值。

## 路由

| 方法与路径 | 作用 |
| --- | --- |
| `GET /` | 显示任务清单 |
| `POST /tasks` | 新增任务 |
| `POST /tasks/:id/toggle` | 切换完成状态 |
| `POST /tasks/:id/edit` | 修改任务 |
| `POST /tasks/:id/delete` | 删除任务 |
| `GET /healthz` | 返回服务健康状态 |

## 代码结构

- `src/server.js`：启动 HTTP 服务并处理退出
- `src/app.js`：路由、输入校验和页面渲染
- `src/db.js`：SQLite 初始化和数据操作
- `views/`：EJS 页面
- `public/`：样式和少量浏览器交互
- `deploy/`：Linux 上线配置
- `docs/学习指南.md`：九课逐步学习路线
- `docs/前四课框架导读.md`：先讲全局位置，再讲每个功能
- `docs/前四课通俗讲义.md`：用具体操作顺序重新讲解前四课
- `docs/前四课扩展讲义.md`：离线阅读的前四课基础原理扩展
- `docs/后五课框架导读.md`：从本地程序到线上服务的整体结构
- `docs/后五课通俗讲义.md`：用具体上线场景讲解第 5–9 课
- `docs/后五课扩展讲义.md`：安全、Linux、部署、HTTPS 与运维基础
- `docs/部署手册.md`：云服务器、域名、HTTPS 和备份

## 重要限制

第一版按学习计划不设置账号和登录。部署到公网后，任何知道地址的人都能查看和修改任务，因此不要先存入隐私或重要数据。上线后应先把它当作公开演示项目，再学习增加单管理员密码或多用户系统。

完整操作顺序见 [学习指南](docs/学习指南.md)，云服务器配置见 [部署手册](docs/部署手册.md)。
