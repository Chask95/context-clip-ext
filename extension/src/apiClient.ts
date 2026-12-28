import { distillLocally } from "./localDistiller.js";
import type { BackendHealth, DistillResult, ExtractedPage } from "./types.js";

interface BackendDistillPayload {
  url: string;
  title: string;
  summary: string;
  key_points: string[];
  tags: string[];
  action_items: string[];
  reading_time_min: number;
  formatted_markdown: string;
  provider: string;
}

export class BackendClient {
  public readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: { baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof fetch }) {
    const raw = (options?.baseUrl ?? "http://localhost:8000").trim();
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(`Invalid backend URL: ${raw}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Unsupported backend URL scheme '${parsed.protocol}' (expected http: or https:)`);
    }
    this.baseUrl = raw.replace(/\/+$/, "");
    this.timeoutMs = options?.timeoutMs ?? 6000;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  public async health(): Promise<BackendHealth> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/health`, {
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      if (!resp.ok) {
        return { ok: false, error: `HTTP ${resp.status}` };
      }
      const data = (await resp.json()) as { status?: string; provider?: string };
      return { ok: data.status === "ok", provider: data.provider };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async distillWithFallback(page: ExtractedPage, maxKeyPoints = 5): Promise<DistillResult> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/distill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: page.url,
          title: page.title,
          markdown: page.markdown,
          max_key_points: maxKeyPoints
        }),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      if (!resp.ok) {
        throw new Error(`Backend HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as BackendDistillPayload;
      return {
        url: data.url,
        title: data.title,
        summary: data.summary,
        keyPoints: data.key_points,
        tags: data.tags,
        actionItems: data.action_items,
        readingTimeMin: data.reading_time_min,
        formattedMarkdown: data.formatted_markdown,
        provider: data.provider
      };
    } catch (err) {
      const fallback = distillLocally(page, maxKeyPoints);
      return {
        ...fallback,
        fallbackReason: err instanceof Error ? err.message : String(err)
      };
    }
  }
}
