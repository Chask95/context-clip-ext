"""FastAPI distillation backend for the Context Clip Chrome extension."""

from context_clip_api.app import create_app
from context_clip_api.config import Settings

__all__ = ["Settings", "create_app"]
