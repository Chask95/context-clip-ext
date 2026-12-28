"""FastAPI application exposing `/health`, `/v1/distill`, and `/v1/distill/batch`."""

from __future__ import annotations

import time

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from context_clip_api.config import Settings
from context_clip_api.distiller import (
    PageDistiller,
    build_distiller,
    estimate_reading_time,
    format_markdown_note,
)
from context_clip_api.schemas import (
    BatchDistillRequest,
    BatchDistillResponse,
    DistillRequest,
    DistillResponse,
)


def create_app(
    settings: Settings | None = None,
    distiller: PageDistiller | None = None,
) -> FastAPI:
    """Create a configured FastAPI app with CORS for Chrome extensions and localhost."""
    cfg = settings or Settings()
    active_distiller = distiller or build_distiller(cfg)

    app = FastAPI(
        title="context-clip-api",
        version="0.1.0",
        description="Structured web-page distillation API for Context Clip.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=cfg.cors_origin_regex,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    def _run_one(req: DistillRequest) -> DistillResponse:
        if len(req.markdown) > cfg.max_input_chars:
            raise HTTPException(
                status_code=413,
                detail=f"markdown length ({len(req.markdown)}) exceeds limit ({cfg.max_input_chars}).",
            )
        t0 = time.perf_counter()
        payload = active_distiller.distill(req)
        reading_time = estimate_reading_time(req.markdown)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return DistillResponse(
            url=req.url,
            title=req.title,
            summary=payload.summary,
            key_points=payload.key_points,
            tags=payload.tags,
            action_items=payload.action_items,
            reading_time_min=reading_time,
            formatted_markdown=format_markdown_note(
                req, payload, active_distiller.provider_name, reading_time
            ),
            provider=active_distiller.provider_name,
            latency_ms=elapsed_ms,
        )

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "provider": active_distiller.provider_name}

    @app.post("/v1/distill", response_model=DistillResponse)
    def distill_one(payload: DistillRequest) -> DistillResponse:
        return _run_one(payload)

    @app.post("/v1/distill/batch", response_model=BatchDistillResponse)
    def distill_batch(payload: BatchDistillRequest) -> BatchDistillResponse:
        return BatchDistillResponse(results=[_run_one(item) for item in payload.items])

    return app
