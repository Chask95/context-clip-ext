import { describe, expect, it } from "vitest";
import { ClipStorage, normalizeUrl, type StorageAdapter } from "../src/storage.js";
import type { DistillResult } from "../src/types.js";

function createMemoryAdapter(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: async (key) => ({ [key]: store.get(key) }),
    set: async (items) => {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    }
  };
}

function makeResult(overrides: Partial<DistillResult> = {}): DistillResult {
  return {
    url: "https://example.com/post/",
    title: "Test Post",
    summary: "Summary text.",
    keyPoints: ["One key takeaway."],
    tags: ["python", "docker"],
    actionItems: [],
    readingTimeMin: 2,
    formattedMarkdown: "# Test Post\n\nSummary text.",
    provider: "local-offline",
    ...overrides
  };
}

describe("ClipStorage", () => {
  it("normalizes trailing slashes and URL fragments", () => {
    expect(normalizeUrl("https://example.com/docs/#section")).toBe("https://example.com/docs");
    expect(normalizeUrl("not a valid url")).toBe("not a valid url");
  });

  it("upserts duplicates by normalized URL preserving id and createdAt", async () => {
    const storage = new ClipStorage(createMemoryAdapter());
    const first = await storage.upsert(makeResult({ url: "https://example.com/post/#top" }));
    const second = await storage.upsert(
      makeResult({ url: "https://example.com/post", title: "Updated Title" })
    );

    const all = await storage.list();
    expect(all).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.title).toBe("Updated Title");
  });

  it("supports keyword search, tag filtering, deletion, and MD/JSON export", async () => {
    const storage = new ClipStorage(createMemoryAdapter());
    const a = await storage.upsert(
      makeResult({ url: "https://example.com/1", title: "FastAPI Guide", tags: ["python", "fastapi"] })
    );
    await storage.upsert(
      makeResult({ url: "https://example.com/2", title: "Lua Modding", tags: ["lua"] })
    );

    expect(await storage.search("fastapi")).toHaveLength(1);
    expect(await storage.search("", "lua")).toHaveLength(1);
    expect(await storage.search("nonexistent")).toHaveLength(0);

    const md = await storage.exportMarkdown();
    expect(md).toContain("---");
    const json = await storage.exportJson();
    expect(JSON.parse(json)).toHaveLength(2);

    expect(await storage.remove(a.id)).toBe(true);
    expect(await storage.remove("missing")).toBe(false);
    expect(await storage.list()).toHaveLength(1);
  });
});
