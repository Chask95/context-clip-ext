import type { ExtractedPage } from "./types.js";

const NOISE_SELECTORS = [
  "script",
  "style",
  "noscript",
  "nav",
  "aside",
  "footer",
  "iframe",
  "svg",
  "[role='banner']",
  "[role='navigation']",
  "[aria-hidden='true']"
].join(",");

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function getInlineText(node: Node): string {
  if (node.nodeType === 3) {
    return node.textContent ?? "";
  }
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === "code" && el.parentElement?.tagName.toLowerCase() !== "pre") {
    return `\`${cleanText(el.textContent ?? "")}\``;
  }
  if (tag === "a") {
    const label = cleanText(el.textContent ?? "");
    const href = el.getAttribute("href");
    if (href && /^https?:\/\//i.test(href) && label) {
      return `[${label}](${href})`;
    }
    return label;
  }
  if (tag === "strong" || tag === "b") {
    const inner = cleanText(el.textContent ?? "");
    return inner ? `**${inner}**` : "";
  }
  return Array.from(el.childNodes).map(getInlineText).join("");
}

function selectContentRoot(doc: Document): Element {
  const article = doc.querySelector("article");
  if (article && cleanText(article.textContent ?? "").length >= 60) return article;
  const main = doc.querySelector("main, [role='main']");
  if (main && cleanText(main.textContent ?? "").length >= 60) return main;
  return doc.body;
}

function nodeToMarkdown(el: Element, headings: string[], blocks: string[]): void {
  const tag = el.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.charAt(1));
    const text = cleanText(el.textContent ?? "");
    if (text) {
      headings.push(text);
      blocks.push(`${"#".repeat(Math.min(level, 4))} ${text}`);
    }
    return;
  }

  if (tag === "pre") {
    const codeEl = el.querySelector("code");
    const className = codeEl?.getAttribute("class") ?? "";
    const langMatch = /language-([a-z0-9_+-]+)/i.exec(className);
    const lang = langMatch?.[1] ?? "";
    const code = (codeEl?.textContent ?? el.textContent ?? "").replace(/\n+$/, "");
    if (code.trim()) {
      blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
    }
    return;
  }

  if (tag === "ul" || tag === "ol") {
    const items = Array.from(el.children).filter((child) => child.tagName.toLowerCase() === "li");
    const lines: string[] = [];
    items.forEach((li, idx) => {
      const text = cleanText(getInlineText(li));
      if (text) {
        lines.push(tag === "ol" ? `${idx + 1}. ${text}` : `- ${text}`);
      }
    });
    if (lines.length > 0) blocks.push(lines.join("\n"));
    return;
  }

  if (tag === "p" || tag === "blockquote") {
    const text = cleanText(getInlineText(el));
    if (text) {
      blocks.push(tag === "blockquote" ? `> ${text}` : text);
    }
    return;
  }

  for (const child of Array.from(el.children)) {
    nodeToMarkdown(child, headings, blocks);
  }
}

/**
 * Extract clean structured Markdown and metadata from a DOM Document.
 * Operates purely on the passed Document so it is deterministic under jsdom unit tests.
 */
export function extractPageFromDocument(doc: Document, fallbackUrl: string): ExtractedPage {
  const clone = doc.cloneNode(true) as Document;
  clone.querySelectorAll(NOISE_SELECTORS).forEach((el) => el.remove());

  const canonical =
    clone.querySelector("link[rel='canonical']")?.getAttribute("href")?.trim() || fallbackUrl;
  const ogTitle = clone.querySelector("meta[property='og:title']")?.getAttribute("content")?.trim();
  const h1Text = cleanText(clone.querySelector("h1")?.textContent ?? "");
  const title = ogTitle || h1Text || cleanText(clone.title) || fallbackUrl;
  const author =
    clone.querySelector("meta[name='author']")?.getAttribute("content")?.trim() || undefined;

  const root = selectContentRoot(clone);
  const headings: string[] = [];
  const blocks: string[] = [];
  if (root) {
    nodeToMarkdown(root, headings, blocks);
  }

  const markdown = blocks.join("\n\n").trim();
  const wordCount = markdown
    ? markdown
        .replace(/```[\s\S]*?```/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 0).length
    : 0;

  return {
    url: canonical,
    title,
    author,
    wordCount,
    headings,
    markdown
  };
}
