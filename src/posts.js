import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { Marked, Renderer } from "marked";

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const contentDirectory = join(moduleDirectory, "..", "content", "posts");

function stripMarkup(value) {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z]+;/gi, " ")
    .trim();
}

function slugifyHeading(value) {
  const normalized = stripMarkup(value)
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

  return normalized || "section";
}

function formatDate(value) {
  const date = new Date(`${value}T00:00:00+08:00`);

  if (Number.isNaN(date.valueOf())) {
    return value;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function estimateReadingMinutes(markdown) {
  const chineseCharacters = (markdown.match(/[\p{Script=Han}]/gu) ?? []).length;
  const englishWords = (markdown.match(/[A-Za-z0-9]+/g) ?? []).length;
  return Math.max(1, Math.ceil(chineseCharacters / 360 + englishWords / 220));
}

function renderMarkdown(markdown) {
  const toc = [];
  const usedIds = new Map();
  const renderer = new Renderer();

  renderer.html = () => "";
  renderer.heading = function heading({ tokens, depth }) {
    const rendered = this.parser.parseInline(tokens);
    const plainText = stripMarkup(rendered);
    const baseId = slugifyHeading(plainText);
    const count = (usedIds.get(baseId) ?? 0) + 1;
    usedIds.set(baseId, count);
    const id = count === 1 ? baseId : `${baseId}-${count}`;

    if (depth === 2 || depth === 3) {
      toc.push({ id, text: plainText, depth });
    }

    return `<h${depth} id="${id}">${rendered}</h${depth}>`;
  };

  const marked = new Marked({ renderer, gfm: true });
  return { html: marked.parse(markdown), toc };
}

function readPost(fileName) {
  const raw = readFileSync(join(contentDirectory, fileName), "utf8");
  const { data, content } = matter(raw);
  const { html, toc } = renderMarkdown(content);
  const slug = fileName.replace(/\.md$/i, "");
  const date = String(data.date ?? "");

  return {
    slug,
    title: String(data.title ?? slug),
    date,
    displayDate: formatDate(date),
    description: String(data.description ?? ""),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    featured: Boolean(data.featured),
    draft: Boolean(data.draft),
    readingMinutes: estimateReadingMinutes(content),
    html,
    toc,
  };
}

export function listPosts() {
  return readdirSync(contentDirectory)
    .filter((fileName) => fileName.endsWith(".md"))
    .map(readPost)
    .filter((post) => !post.draft)
    .sort((left, right) => right.date.localeCompare(left.date));
}

export function findPost(slug) {
  return listPosts().find((post) => post.slug === slug);
}

export function getPostNavigation(slug) {
  const posts = listPosts();
  const index = posts.findIndex((post) => post.slug === slug);

  return {
    newer: index > 0 ? posts[index - 1] : null,
    older: index >= 0 && index < posts.length - 1 ? posts[index + 1] : null,
  };
}

export function listTags() {
  const counts = new Map();

  for (const post of listPosts()) {
    for (const tag of post.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));
}

export function listArchive() {
  const groups = new Map();

  for (const post of listPosts()) {
    const year = post.date.slice(0, 4);
    const posts = groups.get(year) ?? [];
    posts.push(post);
    groups.set(year, posts);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([year, posts]) => ({ year, posts }));
}
