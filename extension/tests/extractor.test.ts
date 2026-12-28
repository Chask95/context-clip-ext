import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractPageFromDocument } from "../src/extractor.js";

describe("extractPageFromDocument", () => {
  it("strips boilerplate chrome and preserves headings, lists, links, and fenced code", () => {
    const dom = new JSDOM(`<!doctype html>
      <html>
        <head>
          <title>Fallback Title</title>
          <meta property="og:title" content="Async Queue Design" />
          <meta name="author" content="Alex" />
          <link rel="canonical" href="https://example.com/queues" />
          <style>.ads { display: none; }</style>
        </head>
        <body>
          <nav><a href="/home">Nav noise</a></nav>
          <main>
            <article>
              <h1>Async Queue Design</h1>
              <p>Use <strong>exponential backoff</strong> with <code>jitter</code> for <a href="https://example.com/docs">retries</a>.</p>
              <h2>Checklist</h2>
              <ul>
                <li>Set visibility timeouts to 6x p99.</li>
                <li>Persist dead-letter items.</li>
              </ul>
              <pre><code class="language-python">delay = min(60, 2 ** attempt)</code></pre>
            </article>
          </main>
          <footer>Footer copyright noise</footer>
          <script>console.log("ignore me");</script>
        </body>
      </html>`);

    const page = extractPageFromDocument(dom.window.document, "https://fallback.example/");
    expect(page.url).toBe("https://example.com/queues");
    expect(page.title).toBe("Async Queue Design");
    expect(page.author).toBe("Alex");
    expect(page.headings).toEqual(["Async Queue Design", "Checklist"]);
    expect(page.markdown).toContain("**exponential backoff**");
    expect(page.markdown).toContain("`jitter`");
    expect(page.markdown).toContain("[retries](https://example.com/docs)");
    expect(page.markdown).toContain("```python\ndelay = min(60, 2 ** attempt)\n```");
    expect(page.markdown).not.toContain("Nav noise");
    expect(page.markdown).not.toContain("Footer copyright noise");
    expect(page.markdown).not.toContain("ignore me");
    expect(page.wordCount).toBeGreaterThan(10);
  });

  it("falls back to body and document title when no article/main tag exists", () => {
    const dom = new JSDOM(`<!doctype html>
      <html>
        <head><title>Quick Note</title></head>
        <body>
          <p>Simple documentation paragraph explaining SQLite WAL mode.</p>
          <ol><li>Enable WAL</li><li>Set busy_timeout</li></ol>
          <blockquote>Always close connections cleanly.</blockquote>
        </body>
      </html>`);

    const page = extractPageFromDocument(dom.window.document, "https://example.com/note");
    expect(page.title).toBe("Quick Note");
    expect(page.markdown).toContain("1. Enable WAL");
    expect(page.markdown).toContain("> Always close connections cleanly.");
  });

  it("ignores empty script-only documents gracefully", () => {
    const dom = new JSDOM(`<html><body><script>1+1</script></body></html>`);
    const page = extractPageFromDocument(dom.window.document, "https://example.com/empty");
    expect(page.wordCount).toBe(0);
    expect(page.markdown).toBe("");
    expect(page.title).toBe("https://example.com/empty");
  });

  it("prefers main element when article is absent and strips aside/aria-hidden", () => {
    const dom = new JSDOM(`<html><body>
      <aside>Sidebar promo</aside>
      <main>
        <p aria-hidden="true">Hidden icon text</p>
        <p>Main technical content covering FastAPI validation and Docker builds for production services.</p>
      </main>
    </body></html>`);

    const page = extractPageFromDocument(dom.window.document, "https://example.com/main");
    expect(page.markdown).toContain("FastAPI validation");
    expect(page.markdown).not.toContain("Sidebar promo");
    expect(page.markdown).not.toContain("Hidden icon text");
  });
});
