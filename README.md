# context-clip-ext

Offline-first **Manifest V3 Chrome extension** (TypeScript, zero runtime dependencies, no bundler) paired with an optional **Dockerized FastAPI backend** (Python 3.12) that extracts clean page Markdown, distills summaries/takeaways/tags/action items, stores deduplicated searchable notes in `chrome.storage.local`, and exports portable Markdown or JSON.

## Architecture

```mermaid
flowchart LR
    Tab["Active Chrome Tab"] --> Script["activeTab executeScript<br/>(no &lt;all_urls&gt;)"]
    Script --> Ext["extractPageFromDocument<br/>(boilerplate strip + Markdown)"]
    Ext --> Mode{"Mode"}
    Mode -->|Offline| Local["distillLocally<br/>(browser-only)"]
    Mode -->|Backend API| Client["BackendClient<br/>(6s timeout + auto-fallback)"]
    Client --> API["FastAPI /v1/distill<br/>(heuristic / Gemini / OpenAI-compat)"]
    API -.->|"unreachable / 5xx"| Local
    Local --> Store[("chrome.storage.local<br/>(URL-deduped + search + export)")]
    API --> Store
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for permission boundaries, CORS policy, and storage design.

## Features

- **Least-privilege MV3 permissions**: `activeTab`, `storage`, and `scripting`, with `host_permissions` scoped strictly to `localhost:8000` / `127.0.0.1:8000`.
- **Zero-bundler TypeScript build**: Compiles straight to native ES modules (`extension/dist/`) loadable directly in Chrome via **Load Unpacked**.
- **Clean DOM-to-Markdown extraction**: Removes `nav`, `aside`, `footer`, `script`, `style`, `iframe`, and `aria-hidden` elements; preserves headings, links, bold/inline code, lists, blockquotes, and fenced `<pre><code>` blocks.
- **Graceful offline fallback**: In Backend API mode, any timeout, connection error, or non-2xx status falls back automatically to the local distiller and reports `fallbackReason` in the popup.
- **Portable notes**: URL-normalized deduplication (`#hash` and trailing slash stripped), keyword + tag pill filtering, one-click Copy Markdown, and full Markdown/JSON exports.
- **Swappable LLM backends**: Default zero-key `HeuristicDistiller`, optional `GeminiDistiller` (`gemini-helium` via Interactions API JSON schema), or any `OpenAICompatDistiller` endpoint (Ollama, vLLM, OpenAI).

## Quickstart

### 1. Build & Load the Chrome Extension

```bash
cd extension
npm ci
npm run typecheck
npm run build
npm test
```

In Chrome, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extension/dist/`.

### 2. Optional Local FastAPI Backend (Docker)

```bash
docker compose up --build
# Health check: http://localhost:8000/health
```

To enable Gemini or an OpenAI-compatible server, copy `.env.example` to `.env` and configure `PROVIDER=gemini` (with `GEMINI_API_KEY`) or `PROVIDER=openai-compat` (with `OPENAI_BASE_URL` and `OPENAI_MODEL`).

### Local Backend Development

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
ruff check . && ruff format --check . && pytest -v
uvicorn context_clip_api.app:create_app --factory --reload --port 8000
```

## HTTP API

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness check and active provider name |
| `POST` | `/v1/distill` | Distill a single page (`413` above `MAX_INPUT_CHARS`) |
| `POST` | `/v1/distill/batch` | Distill up to 20 pages in order |

## Measured Backend Sample Output

Exact response from `POST /v1/distill` using the default `heuristic` provider:

```json
{
  "url": "https://example.com/queues",
  "title": "Async Queues",
  "summary": "Use exponential backoff with jitter and dead-letter queues for failed Python workers. Action: configure max retries to 5.",
  "key_points": [
    "Use exponential backoff with jitter and dead-letter queues for failed Python workers.",
    "Action: configure max retries to 5."
  ],
  "tags": [
    "python",
    "queues"
  ],
  "action_items": [
    "Action: configure max retries to 5."
  ],
  "reading_time_min": 1,
  "formatted_markdown": "# Async Queues\n\n- **Source**: https://example.com/queues\n- **Tags**: #python #queues\n- **Reading time**: ~1 min\n- **Provider**: `heuristic`\n\n## Summary\nUse exponential backoff with jitter and dead-letter queues for failed Python workers. Action: configure max retries to 5.\n\n## Key Takeaways\n- Use exponential backoff with jitter and dead-letter queues for failed Python workers.\n- Action: configure max retries to 5.\n\n## Action Items\n- [ ] Action: configure max retries to 5.",
  "provider": "heuristic",
  "latency_ms": 0.65
}
```

## Limitations & Tradeoffs

- **No cross-device sync or database**: Clips live in `chrome.storage.local` (~10 MB browser quota), keeping user reading history private on-device rather than adding authentication and cloud storage.
- **No static SPAs/shadow-DOM crawling**: `activeTab` captures the currently rendered DOM snapshot at click time; content inside cross-origin iframes or closed Shadow DOM roots is not extracted.
- **Rule-based offline distillation**: The client-side and default `heuristic` extractors use term frequency, heading overlap, and regexes rather than neural summarization. Enable `PROVIDER=gemini` or an Ollama model for abstractive summaries.
- **CORS scope**: The backend allows `chrome-extension://` and `localhost`/`127.0.0.1` origins for local development; restrict `CORS_ORIGIN_REGEX` to your specific published extension ID before exposing it remotely.

## License

MIT — see [LICENSE](LICENSE).
