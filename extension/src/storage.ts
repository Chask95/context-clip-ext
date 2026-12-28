import type { DistillResult, SavedClip } from "./types.js";

const STORAGE_KEY = "context_clip_items_v1";

export interface StorageAdapter {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function createChromeStorageAdapter(): StorageAdapter {
  return {
    get: async (key) => (await chrome.storage.local.get(key)) as Record<string, unknown>,
    set: async (items) => chrome.storage.local.set(items)
  };
}

export function normalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = "";
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

export class ClipStorage {
  private readonly adapter: StorageAdapter;

  constructor(adapter: StorageAdapter = createChromeStorageAdapter()) {
    this.adapter = adapter;
  }

  public async list(): Promise<SavedClip[]> {
    const data = await this.adapter.get(STORAGE_KEY);
    const items = data[STORAGE_KEY];
    return Array.isArray(items) ? (items as SavedClip[]) : [];
  }

  public async upsert(result: DistillResult): Promise<SavedClip> {
    const now = new Date().toISOString();
    const normUrl = normalizeUrl(result.url);
    const existing = await this.list();
    const idx = existing.findIndex((item) => normalizeUrl(item.url) === normUrl);

    let saved: SavedClip;
    if (idx !== -1 && existing[idx]) {
      saved = {
        ...result,
        url: normUrl,
        id: existing[idx].id,
        createdAt: existing[idx].createdAt,
        updatedAt: now
      };
      existing.splice(idx, 1);
    } else {
      saved = {
        ...result,
        url: normUrl,
        id: `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now,
        updatedAt: now
      };
    }

    existing.unshift(saved);
    await this.adapter.set({ [STORAGE_KEY]: existing });
    return saved;
  }

  public async remove(id: string): Promise<boolean> {
    const existing = await this.list();
    const next = existing.filter((item) => item.id !== id);
    if (next.length === existing.length) return false;
    await this.adapter.set({ [STORAGE_KEY]: next });
    return true;
  }

  public async search(query: string, tag?: string): Promise<SavedClip[]> {
    const q = query.trim().toLowerCase();
    const targetTag = tag?.trim().toLowerCase();
    const items = await this.list();

    return items.filter((item) => {
      if (targetTag && !item.tags.some((t) => t.toLowerCase() === targetTag)) {
        return false;
      }
      if (!q) return true;
      const haystack = `${item.title} ${item.summary} ${item.tags.join(" ")} ${item.url}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  public async exportMarkdown(): Promise<string> {
    const items = await this.list();
    return items.map((item) => item.formattedMarkdown).join("\n\n---\n\n");
  }

  public async exportJson(): Promise<string> {
    const items = await this.list();
    return JSON.stringify(items, null, 2);
  }
}
