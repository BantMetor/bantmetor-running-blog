import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createTaskRepository } from "../src/db.js";

async function withServer(run) {
  const directory = await mkdtemp(join(tmpdir(), "bantmetor-site-"));
  const databasePath = join(directory, "test.db");
  const repository = createTaskRepository(databasePath);
  const app = createApp({ repository });
  const server = app.listen(0, "127.0.0.1");

  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run({ baseUrl });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    repository.close();
    await rm(directory, { recursive: true, force: true });
  }
}

test("renders the interactive landing page with privacy headers", async () => {
  await withServer(async ({ baseUrl }) => {
    const page = await fetch(baseUrl);
    const html = await page.text();

    assert.equal(page.status, 200);
    assert.match(html, /越过/);
    assert.match(html, /事件视界/);
    assert.match(html, /landing\.js/);
    assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
    assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow");
  });
});

test("lists posts and renders a complete article", async () => {
  await withServer(async ({ baseUrl }) => {
    const blog = await fetch(`${baseUrl}/blog`);
    const blogHtml = await blog.text();

    assert.equal(blog.status, 200);
    assert.match(blogHtml, /第一束光/);
    assert.match(blogHtml, /更早的记录/);

    const article = await fetch(`${baseUrl}/blog/first-light`);
    const articleHtml = await article.text();

    assert.equal(article.status, 200);
    assert.match(articleHtml, /入口不是装饰/);
    assert.match(articleHtml, /本文目录/);
    assert.match(articleHtml, /article-content/);
  });
});

test("renders archive, about, and filtered tag pages", async () => {
  await withServer(async ({ baseUrl }) => {
    assert.equal((await fetch(`${baseUrl}/archive`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/about`)).status, 200);

    const tagPage = await fetch(`${baseUrl}/blog?tag=${encodeURIComponent("设计")}`);
    const tagHtml = await tagPage.text();
    assert.equal(tagPage.status, 200);
    assert.match(tagHtml, /标签：设计/);
    assert.match(tagHtml, /为什么入口是一颗黑洞/);
  });
});

test("returns health status and a useful 404 page", async () => {
  await withServer(async ({ baseUrl }) => {
    const health = await fetch(`${baseUrl}/healthz`);
    assert.deepEqual(await health.json(), { status: "ok" });

    const missing = await fetch(`${baseUrl}/blog/not-a-real-post`);
    const html = await missing.text();
    assert.equal(missing.status, 404);
    assert.match(html, /没有这篇记录/);

    const robots = await fetch(`${baseUrl}/robots.txt`);
    assert.match(await robots.text(), /Disallow: \//);
  });
});
