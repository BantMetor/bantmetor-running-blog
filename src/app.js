import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  findPost,
  getPostNavigation,
  listArchive,
  listPosts,
  listTags,
} from "./posts.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(currentDirectory, "..");

export function createApp({ repository }) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.set("view engine", "ejs");
  app.set("views", join(projectRoot, "views"));

  app.use((request, response, next) => {
    response.set({
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex, nofollow",
    });
    next();
  });

  app.use(express.static(join(projectRoot, "public"), { maxAge: "1h" }));

  app.use((request, response, next) => {
    response.locals.siteName = "Bantmetor";
    response.locals.currentPath = request.path;
    response.locals.activeSection = "";
    next();
  });

  app.get("/", (request, response) => {
    response.render("index", {
      pageTitle: "越过事件视界",
      pageDescription:
        "Bantmetor 的个人记录站。穿过黑洞入口，阅读文章、笔记与正在生长的项目。",
      bodyClass: "page-landing",
    });
  });

  app.get("/blog", (request, response) => {
    const posts = listPosts();
    const selectedTag = typeof request.query.tag === "string" ? request.query.tag : "";
    const visiblePosts = selectedTag
      ? posts.filter((post) => post.tags.includes(selectedTag))
      : posts;
    const [leadPost, ...remainingPosts] = visiblePosts;

    response.render("blog", {
      pageTitle: selectedTag ? `标签：${selectedTag}` : "记录",
      pageDescription:
        "关于设计、代码、系统与日常观察的长文和短记。来自事件视界之后的个人记录站。",
      bodyClass: "page-journal",
      activeSection: "journal",
      leadPost,
      posts: remainingPosts,
      selectedTag,
      tags: listTags(),
    });
  });

  app.get("/blog/:slug", (request, response) => {
    const post = findPost(request.params.slug);

    if (!post) {
      return response.status(404).render("error", {
        pageTitle: "找不到文章",
        pageDescription: "这篇文章不在当前记录中。",
        bodyClass: "page-journal",
        title: "没有这篇记录",
        message: "地址可能已经改变，或者文章仍停留在事件视界另一侧。",
      });
    }

    const navigation = getPostNavigation(post.slug);
    return response.render("post", {
      pageTitle: post.title,
      pageDescription: post.description,
      bodyClass: "page-article",
      activeSection: "journal",
      post,
      navigation,
    });
  });

  app.get("/archive", (request, response) => {
    response.render("archive", {
      pageTitle: "归档",
      pageDescription: "按年份和标签浏览 Bantmetor 的全部记录。",
      bodyClass: "page-journal",
      activeSection: "archive",
      archive: listArchive(),
      tags: listTags(),
    });
  });

  app.get("/about", (request, response) => {
    response.render("about", {
      pageTitle: "关于",
      pageDescription: "关于 Bantmetor 和这座仍在生长的观测站。",
      bodyClass: "page-journal",
      activeSection: "about",
    });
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
      pageTitle: "找不到页面",
      pageDescription: "这个地址没有对应页面。",
      bodyClass: "page-journal",
      title: "信号中断",
      message: "这个地址没有对应的页面。",
    });
  });

  app.use((error, request, response, next) => {
    console.error(error);

    if (response.headersSent) {
      return next(error);
    }

    return response.status(500).render("error", {
      pageTitle: "服务器暂时出错",
      pageDescription: "请求暂时无法完成。",
      bodyClass: "page-journal",
      title: "观测暂时中断",
      message: "服务器遇到了一点问题，稍后刷新再试。",
    });
  });

  return app;
}
