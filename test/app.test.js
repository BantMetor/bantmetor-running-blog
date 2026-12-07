import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createTaskRepository } from "../src/db.js";

async function withServer(run) {
  const directory = await mkdtemp(join(tmpdir(), "task-ledger-"));
  const databasePath = join(directory, "test.db");
  const repository = createTaskRepository(databasePath);
  const app = createApp({ repository });
  const server = app.listen(0, "127.0.0.1");

  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run({ baseUrl, repository, databasePath });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    repository.close();
    await rm(directory, { recursive: true, force: true });
  }
}

test("renders the empty task list and health endpoint", async () => {
  await withServer(async ({ baseUrl }) => {
    const page = await fetch(baseUrl);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      page.headers.get("content-security-policy"),
      /default-src 'self'/,
    );
    assert.match(await page.text(), /清单还是空的/);

    const health = await fetch(`${baseUrl}/healthz`);
    assert.deepEqual(await health.json(), { status: "ok" });
  });
});

test("creates, edits, toggles, and deletes a task", async () => {
  await withServer(async ({ baseUrl }) => {
    const create = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      body: new URLSearchParams({ title: "  完成服务器部署  " }),
      redirect: "manual",
    });
    assert.equal(create.status, 303);

    let page = await fetch(baseUrl);
    let html = await page.text();
    assert.match(html, /完成服务器部署/);
    assert.match(html, /1 项/);

    const edit = await fetch(`${baseUrl}/tasks/1/edit`, {
      method: "POST",
      body: new URLSearchParams({ title: "验证公网访问" }),
      redirect: "manual",
    });
    assert.equal(edit.status, 303);

    const toggle = await fetch(`${baseUrl}/tasks/1/toggle`, {
      method: "POST",
      redirect: "manual",
    });
    assert.equal(toggle.status, 303);

    page = await fetch(baseUrl);
    html = await page.text();
    assert.match(html, /验证公网访问/);
    assert.match(html, /100/);
    assert.match(html, /已完成/);

    const remove = await fetch(`${baseUrl}/tasks/1/delete`, {
      method: "POST",
      redirect: "manual",
    });
    assert.equal(remove.status, 303);

    page = await fetch(baseUrl);
    html = await page.text();
    assert.doesNotMatch(html, /验证公网访问/);
    assert.match(html, /清单还是空的/);
  });
});

test("validates titles and escapes task text", async () => {
  await withServer(async ({ baseUrl }) => {
    const empty = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      body: new URLSearchParams({ title: "   " }),
      redirect: "manual",
    });
    assert.equal(empty.status, 303);

    const long = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      body: new URLSearchParams({ title: "长".repeat(121) }),
      redirect: "manual",
    });
    assert.equal(long.status, 303);

    await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      body: new URLSearchParams({ title: "<script>alert(1)</script>" }),
      redirect: "manual",
    });

    const page = await fetch(baseUrl);
    const html = await page.text();
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  });
});

test("persists tasks after reopening the database", async () => {
  const directory = await mkdtemp(join(tmpdir(), "task-ledger-persist-"));
  const databasePath = join(directory, "persist.db");

  try {
    const first = createTaskRepository(databasePath);
    first.create("重启后仍然存在");
    first.close();

    const second = createTaskRepository(databasePath);
    assert.equal(second.list()[0].title, "重启后仍然存在");
    second.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
