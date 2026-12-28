import { describe, expect, it, vi } from "vitest";
import { BackendClient } from "../src/apiClient.js";
import type { ExtractedPage } from "../src/types.js";

const SAMPLE_PAGE: ExtractedPage = {
  url: "https://example.com/queues",
  title: "Async Queues",
  wordCount: 40,
  headings: ["Backoff"],
  markdown: "Use exponential backoff with jitter and dead-letter queues for failed Python workers."
};

describe("BackendClient", () => {
  it("reports healthy backend response", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", provider: "heuristic" }), { status: 200 })
    );
    const client = new BackendClient({ baseUrl: "http://localhost:8000/", fetchImpl: mockFetch });
    const h = await client.health();
    expect(h).toEqual({ ok: true, provider: "heuristic" });
  });

  it("reports unhealthy on HTTP error or network failure", async () => {
    const failHttp = vi.fn().mockResolvedValue(new Response("err", { status: 503 }));
    expect((await new BackendClient({ fetchImpl: failHttp }).health()).ok).toBe(false);

    const failNet = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await new BackendClient({ fetchImpl: failNet }).health();
    expect(res.ok).toBe(false);
    expect(res.error).toContain("ECONNREFUSED");
  });

  it("maps successful backend /v1/distill response", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          url: SAMPLE_PAGE.url,
          title: SAMPLE_PAGE.title,
          summary: "Use jittered backoff.",
          key_points: ["Use jittered backoff."],
          tags: ["queues", "python"],
          action_items: [],
          reading_time_min: 1,
          formatted_markdown: "# Async Queues",
          provider: "heuristic"
        }),
        { status: 200 }
      )
    );
    const res = await new BackendClient({ fetchImpl: mockFetch }).distillWithFallback(SAMPLE_PAGE);
    expect(res.provider).toBe("heuristic");
    expect(res.fallbackReason).toBeUndefined();
    expect(res.tags).toEqual(["queues", "python"]);
  });

  it("falls back cleanly to offline distiller when backend is unreachable", async () => {
    const failFetch = vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED"));
    const res = await new BackendClient({ fetchImpl: failFetch }).distillWithFallback(SAMPLE_PAGE);
    expect(res.provider).toBe("local-offline");
    expect(res.fallbackReason).toContain("ECONNREFUSED");
    expect(res.tags).toContain("queues");
  });

  it("falls back to offline distiller on non-2xx HTTP status", async () => {
    const failHttp = vi.fn().mockResolvedValue(new Response("bad gateway", { status: 502 }));
    const res = await new BackendClient({ fetchImpl: failHttp }).distillWithFallback(SAMPLE_PAGE);
    expect(res.provider).toBe("local-offline");
    expect(res.fallbackReason).toContain("502");
  });

  it("distillWithFallback respects maxKeyPoints parameter", async () => {
    const failFetch = vi.fn().mockRejectedValue(new Error("offline"));
    const richPage: ExtractedPage = {
      url: "https://example.com/long",
      title: "Testing Guide",
      wordCount: 120,
      headings: ["Tests"],
      markdown:
        "Write unit tests covering every edge case in Python. Use pytest fixtures to isolate storage cleanly. Mock HTTP clients during offline CI checks. Action: run tests on every pull request."
    };
    const res = await new BackendClient({ fetchImpl: failFetch }).distillWithFallback(richPage, 2);
    expect(res.keyPoints.length).toBeLessThanOrEqual(2);
    expect(res.actionItems).toHaveLength(1);
  });

  it("handles backend health returning non-ok JSON status", async () => {
    const badStatus = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "degraded" }), { status: 200 })
    );
    expect((await new BackendClient({ fetchImpl: badStatus }).health()).ok).toBe(false);
  });

  it("normalizes trailing slash on configured backend baseUrl", () => {
    const client = new BackendClient({ baseUrl: "http://127.0.0.1:8000///" });
    expect(client.baseUrl).toBe("http://127.0.0.1:8000");
  });

  it("defaults backend baseUrl to localhost:8000", () => {
    const client = new BackendClient();
    expect(client.baseUrl).toBe("http://localhost:8000");
  });

  it("rejects non-http(s) and malformed backend URLs", () => {
    expect(() => new BackendClient({ baseUrl: "javascript:alert(1)" })).toThrowError(/scheme/i);
    expect(() => new BackendClient({ baseUrl: "file:///etc/passwd" })).toThrowError(/scheme/i);
    expect(() => new BackendClient({ baseUrl: "data:text/plain,hi" })).toThrowError(/scheme/i);
    expect(() => new BackendClient({ baseUrl: "not-a-url" })).toThrowError(/Invalid backend URL/);
  });
});
