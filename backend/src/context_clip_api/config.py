"""Environment-driven settings for the Context Clip FastAPI backend."""

from __future__ import annotations

from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ProviderName = Literal["heuristic", "gemini", "openai-compat"]


class Settings(BaseSettings):
    """Runtime settings for CORS, payload caps, and distillation providers."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    provider: ProviderName = Field(default="heuristic")
    max_input_chars: int = Field(default=40_000, ge=500, le=200_000)
    cors_origin_regex: str = Field(
        default=r"^(chrome-extension://.*|http://(localhost|127\.0\.0\.1)(:\d+)?)$"
    )

    gemini_api_key: str | None = Field(default=None)
    gemini_model: str = Field(default="gemini-helium")

    openai_api_key: str | None = Field(default=None)
    openai_base_url: str = Field(default="http://localhost:11434/v1")
    openai_model: str = Field(default="llama3.2")
