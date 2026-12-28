import { BackendClient } from "./apiClient.js";
import { extractPageFromDocument } from "./extractor.js";
import { distillLocally } from "./localDistiller.js";
import { ClipStorage } from "./storage.js";
import type { DistillMode, SavedClip } from "./types.js";

const storage = new ClipStorage();
let activeTag: string | undefined;

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function setStatus(text: string): void {
  el("status").textContent = text;
}

function downloadText(filename: string, text: string, mimeType: string): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function renderClips(): Promise<void> {
  const query = el<HTMLInputElement>("search").value;
  const clips = await storage.search(query, activeTag);
  const allClips = await storage.list();
  const list = el("clips");
  list.replaceChildren();

  // Render tag filter pills
  const tagCounts = new Map<string, number>();
  for (const clip of allClips) {
    for (const tag of clip.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const tagBar = el("tagBar");
  tagBar.replaceChildren();
  for (const [tag] of Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = tag === activeTag ? "pill active" : "pill";
    pill.textContent = `#${tag}`;
    pill.addEventListener("click", () => {
      activeTag = activeTag === tag ? undefined : tag;
      void renderClips();
    });
    tagBar.appendChild(pill);
  }

  if (clips.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No clips yet. Open any page and click Clip Current Tab.";
    list.appendChild(empty);
    return;
  }

  for (const clip of clips) {
    list.appendChild(buildClipCard(clip));
  }
}

function buildClipCard(clip: SavedClip): HTMLElement {
  const card = document.createElement("article");
  card.className = "card";

  const title = document.createElement("div");
  title.className = "card-title";
  title.textContent = clip.title;
  card.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "card-meta";
  meta.textContent = `${clip.provider} • ~${clip.readingTimeMin} min • ${clip.tags.map((t) => `#${t}`).join(" ")}`;
  card.appendChild(meta);

  const summary = document.createElement("p");
  summary.className = "card-summary";
  summary.textContent = clip.summary;
  card.appendChild(summary);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.textContent = "Copy MD";
  copyBtn.addEventListener("click", () => {
    void navigator.clipboard.writeText(clip.formattedMarkdown);
    setStatus(`Copied Markdown for "${clip.title}"`);
  });

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "danger";
  delBtn.textContent = "Delete";
  delBtn.addEventListener("click", async () => {
    await storage.remove(clip.id);
    await chrome.runtime.sendMessage({ type: "REFRESH_BADGE" });
    await renderClips();
    setStatus("Clip removed.");
  });

  actions.append(copyBtn, delBtn);
  card.appendChild(actions);
  return card;
}

async function clipActiveTab(): Promise<void> {
  const mode = el<HTMLSelectElement>("mode").value as DistillMode;
  const backendUrl = el<HTMLInputElement>("backendUrl").value.trim() || "http://localhost:8000";
  setStatus("Extracting page content...");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    setStatus("No active tab available.");
    return;
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({ html: document.documentElement.outerHTML, url: window.location.href })
  });
  const payload = results[0]?.result;
  if (!payload) {
    setStatus("Unable to read active tab.");
    return;
  }

  const doc = new DOMParser().parseFromString(payload.html, "text/html");
  const page = extractPageFromDocument(doc, payload.url);

  const result =
    mode === "backend"
      ? await new BackendClient({ baseUrl: backendUrl }).distillWithFallback(page)
      : distillLocally(page);

  await storage.upsert(result);
  await chrome.runtime.sendMessage({ type: "REFRESH_BADGE" });
  await renderClips();

  if (result.fallbackReason) {
    setStatus(`Saved offline (backend fallback: ${result.fallbackReason}).`);
  } else {
    setStatus(`Saved clip via ${result.provider}.`);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  el("clipBtn").addEventListener("click", () => {
    void clipActiveTab().catch((err: unknown) => {
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    });
  });

  el<HTMLInputElement>("search").addEventListener("input", () => {
    void renderClips();
  });

  el("exportMdBtn").addEventListener("click", async () => {
    const md = await storage.exportMarkdown();
    downloadText("context-clips.md", md, "text/markdown;charset=utf-8");
  });

  el("exportJsonBtn").addEventListener("click", async () => {
    const json = await storage.exportJson();
    downloadText("context-clips.json", json, "application/json;charset=utf-8");
  });

  el("pingBtn").addEventListener("click", async () => {
    const backendUrl = el<HTMLInputElement>("backendUrl").value.trim() || "http://localhost:8000";
    const health = await new BackendClient({ baseUrl: backendUrl }).health();
    setStatus(health.ok ? `Backend OK (${health.provider ?? "ready"})` : `Backend offline (${health.error ?? "unreachable"})`);
  });

  void renderClips();
});
