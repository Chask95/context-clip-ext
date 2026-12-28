# Architecture Overview

## Split Offline-First Design

`context-clip-ext` separates clean browser extraction from optional server-side LLM processing so the extension works immediately with zero API keys or running daemons:

1. **Extension (`extension/`) — Zero Runtime Dependencies, No Bundler**:
   - Compiled directly with `tsc` (`NodeNext` ESM) and copied into `extension/dist/` via `scripts/build.mjs`. Loadable directly via Chrome's **Load Unpacked**.
   - Requests least-privilege Manifest V3 permissions (`activeTab`, `storage`, `scripting`) with `host_permissions` restricted to `http://localhost:8000/*` and `http://127.0.0.1:8000/*` — never `<all_urls>`.
   - `popup.ts` reads the active tab's DOM on demand via `chrome.scripting.executeScript`, parses it safely through `DOMParser`, and passes it to `extractPageFromDocument()`.
   - When `Backend API` mode is enabled, `BackendClient` calls `POST /v1/distill` with a 6s `AbortSignal.timeout`. On any network error, timeout, or non-2xx response, it falls back seamlessly to `distillLocally()` and records `fallbackReason`.
   - `ClipStorage` wraps `chrome.storage.local` with normalized URL deduplication (`#hash` and trailing slash stripped), keyword/tag filtering, and Markdown/JSON export.

2. **Backend (`backend/`) — FastAPI + Docker**:
   - Stateless HTTP service with CORS restricted to `chrome-extension://` and `localhost`/`127.0.0.1` origins.
   - Rejects oversized payloads beyond `MAX_INPUT_CHARS` with HTTP `413`.
   - Swappable `PageDistiller` protocol: deterministic `HeuristicDistiller` default, `GeminiDistiller` (`gemini-helium` via Interactions API JSON schema), and `OpenAICompatDistiller` (Ollama / vLLM / OpenAI).
