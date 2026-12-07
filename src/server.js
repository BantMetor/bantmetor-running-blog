import { createApp } from "./app.js";
import { createTaskRepository } from "./db.js";

const host = process.env.HOST || "0.0.0.0";
const port = Number.parseInt(process.env.PORT || "3000", 10);
const databasePath = process.env.DB_PATH || "data/tasks.db";

const repository = createTaskRepository(databasePath);
const app = createApp({ repository });
const server = app.listen(port, host, () => {
  console.log(`Bantmetor 已启动：http://localhost:${port}`);
  console.log(`数据库位置：${repository.path}`);
});

function shutdown(signal) {
  console.log(`${signal}：正在关闭 Bantmetor……`);
  server.close(() => {
    repository.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
