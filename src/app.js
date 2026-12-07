import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(currentDirectory, "..");

const errorMessages = {
  empty: "任务内容不能为空。",
  long: "任务内容最多 120 个字符。",
  missing: "这条任务已经不存在，请刷新页面。",
};

function cleanTitle(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().replace(/\s+/g, " ");
}

function titleLength(title) {
  return Array.from(title).length;
}

function parseTaskId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function formatCreatedAt(createdAt) {
  const date = new Date(createdAt);

  if (Number.isNaN(date.valueOf())) {
    return "";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function redirectWithMessage(response, key, value) {
  const search = new URLSearchParams({ [key]: value });
  return response.redirect(303, `/?${search}`);
}

export function createApp({ repository, now = () => new Date() }) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.set("view engine", "ejs");
  app.set("views", join(projectRoot, "views"));

  app.use((request, response, next) => {
    response.set({
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    });
    next();
  });

  app.use(express.static(join(projectRoot, "public"), { maxAge: "1h" }));
  app.use(express.urlencoded({ extended: false, limit: "16kb" }));

  app.use((request, response, next) => {
    const date = now();
    response.locals.currentDate = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    }).format(date);
    response.locals.currentDateShort = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      weekday: "long",
    }).format(date);
    next();
  });

  app.get("/", (request, response) => {
    const tasks = repository.list();
    const completed = tasks.filter((task) => task.completed).length;
    const total = tasks.length;
    const progress = total === 0 ? 0 : Math.round((completed / total) * 100);

    response.render("index", {
      tasks: tasks.map((task) => ({
        ...task,
        createdLabel: formatCreatedAt(task.createdAt),
      })),
      total,
      completed,
      remaining: total - completed,
      progress,
      error: errorMessages[request.query.error] ?? "",
      notice:
        request.query.notice === "deleted"
          ? "任务已删除。"
          : request.query.notice === "updated"
            ? "任务已更新。"
            : "",
    });
  });

  app.post("/tasks", (request, response) => {
    const title = cleanTitle(request.body.title);

    if (!title) {
      return redirectWithMessage(response, "error", "empty");
    }

    if (titleLength(title) > 120) {
      return redirectWithMessage(response, "error", "long");
    }

    repository.create(title);
    return response.redirect(303, "/");
  });

  app.post("/tasks/:id/toggle", (request, response) => {
    const id = parseTaskId(request.params.id);

    if (!id || repository.toggle(id) === 0) {
      return redirectWithMessage(response, "error", "missing");
    }

    return response.redirect(303, "/");
  });

  app.post("/tasks/:id/edit", (request, response) => {
    const id = parseTaskId(request.params.id);
    const title = cleanTitle(request.body.title);

    if (!title) {
      return redirectWithMessage(response, "error", "empty");
    }

    if (titleLength(title) > 120) {
      return redirectWithMessage(response, "error", "long");
    }

    if (!id || repository.update(id, title) === 0) {
      return redirectWithMessage(response, "error", "missing");
    }

    return redirectWithMessage(response, "notice", "updated");
  });

  app.post("/tasks/:id/delete", (request, response) => {
    const id = parseTaskId(request.params.id);

    if (!id || repository.remove(id) === 0) {
      return redirectWithMessage(response, "error", "missing");
    }

    return redirectWithMessage(response, "notice", "deleted");
  });

  app.get("/healthz", (request, response) => {
    try {
      repository.ping();
      response.json({ status: "ok" });
    } catch {
      response.status(503).json({ status: "unavailable" });
    }
  });

  app.use((request, response) => {
    response.status(404).render("error", {
      title: "找不到页面",
      message: "这个地址没有对应的页面。",
    });
  });

  app.use((error, request, response, next) => {
    console.error(error);

    if (response.headersSent) {
      return next(error);
    }

    return response.status(500).render("error", {
      title: "服务器暂时出错",
      message: "稍后刷新页面再试一次。",
    });
  });

  return app;
}
