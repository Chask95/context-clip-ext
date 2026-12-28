"""Pydantic v2 request and response contracts for page distillation."""

from __future__ import annotations

from pydantic import BaseModel, Field


class DistillRequest(BaseModel):
    """Input payload sent by the Chrome extension or API clients."""

    url: str = Field(min_length=1, max_length=2048)
    title: str = Field(min_length=1, max_length=400)
    markdown: str = Field(min_length=1)
    max_key_points: int = Field(default=5, ge=1, le=10)


class DistillResultPayload(BaseModel):
    """Structured LLM extraction contract."""

    summary: str = Field(min_length=5, max_length=600)
    key_points: list[str] = Field(min_length=1, max_length=10)
    tags: list[str] = Field(default_factory=list, max_length=8)
    action_items: list[str] = Field(default_factory=list, max_length=8)


class DistillResponse(BaseModel):
    """Full distillation response returned by `/v1/distill`."""

    url: str
    title: str
    summary: str
    key_points: list[str]
    tags: list[str]
    action_items: list[str]
    reading_time_min: int = Field(ge=1)
    formatted_markdown: str
    provider: str
    latency_ms: float = 0.0


class BatchDistillRequest(BaseModel):
    """Batch request wrapping up to 20 pages."""

    items: list[DistillRequest] = Field(min_length=1, max_length=20)


class BatchDistillResponse(BaseModel):
    """Batch response mirroring input order."""

    results: list[DistillResponse]
