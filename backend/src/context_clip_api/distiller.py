"""Distillation providers: heuristic baseline, Gemini Interactions API, and OpenAI-compatible."""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from typing import Protocol

import httpx

from context_clip_api.config import Settings
from context_clip_api.schemas import DistillRequest, DistillResultPayload

_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "for",
        "from",
        "in",
        "is",
        "it",
        "of",
        "on",
        "or",
        "that",
        "the",
        "this",
        "to",
        "use",
        "with",
    }
)

_TECH_TAGS: list[tuple[str, re.Pattern[str]]] = [
    ("python", re.compile(r"\bpython\b", re.IGNORECASE)),
    ("typescript", re.compile(r"\btypescript\b", re.IGNORECASE)),
    ("javascript", re.compile(r"\bjavascript\b", re.IGNORECASE)),
    ("docker", re.compile(r"\bdocker|container", re.IGNORECASE)),
    ("fastapi", re.compile(r"\bfastapi\b", re.IGNORECASE)),
    ("rag", re.compile(r"\brag\b|retrieval", re.IGNORECASE)),
    ("llm", re.compile(r"\bllm\b|gemini|prompt|language model", re.IGNORECASE)),
    ("queues", re.compile(r"\bqueue|backoff|dead-letter|dlq|retries?\b", re.IGNORECASE)),
    ("security", re.compile(r"\bsecurity|auth|oauth|jwt|sandbox|secret", re.IGNORECASE)),
    ("database", re.compile(r"\bpostgres|sqlite|sql|database|index", re.IGNORECASE)),
    ("testing", re.compile(r"\bpytest|vitest|unit test|eval", re.IGNORECASE)),
    ("lua", re.compile(r"\blua\b|kahlua|zomboid", re.IGNORECASE)),
]

_SYSTEM_PROMPT = (
    "You are a technical note distiller. Given a web page's title and Markdown body, "
    "return strictly valid JSON matching the schema with a concise summary, key bullet points, "
    "lowercase topic tags, and explicit action items if present."
)


def _tokenize(text: str) -> list[str]:
    return [
        tok for tok in re.findall(r"[a-z0-9][a-z0-9_-]{1,}", text.lower()) if tok not in _STOPWORDS
    ]


def format_markdown_note(
    req: DistillRequest,
    payload: DistillResultPayload,
    provider: str,
    reading_time_min: int,
) -> str:
    """Format a distilled note as clean portable Markdown."""
    tag_str = " ".join(f"#{tag}" for tag in payload.tags) or "(none)"
    lines = [
        f"# {req.title}",
        "",
        f"- **Source**: {req.url}",
        f"- **Tags**: {tag_str}",
        f"- **Reading time**: ~{reading_time_min} min",
        f"- **Provider**: `{provider}`",
        "",
        "## Summary",
        payload.summary,
        "",
        "## Key Takeaways",
    ]
    lines.extend(f"- {pt}" for pt in payload.key_points)
    if payload.action_items:
        lines.extend(["", "## Action Items"])
        lines.extend(f"- [ ] {item}" for item in payload.action_items)
    return "\n".join(lines)


def estimate_reading_time(markdown: str) -> int:
    """Estimate reading time in minutes at ~220 words per minute."""
    stripped = re.sub(r"```[\s\S]*?```", " ", markdown)
    words = len(stripped.split())
    return max(1, math.ceil(words / 220))


class PageDistiller(Protocol):
    """Protocol implemented by all distillation backends."""

    provider_name: str

    def distill(self, req: DistillRequest) -> DistillResultPayload:
        """Distill a single page request into structured output."""
        ...


class HeuristicDistiller:
    """Zero-API-key extractive distiller using term frequency, title overlap, and tag patterns."""

    provider_name = "heuristic"

    def distill(self, req: DistillRequest) -> DistillResultPayload:
        without_code = re.sub(r"```[\s\S]*?```", " ", req.markdown)
        raw_parts = re.split(r"\n+|(?<=[.!?])\s+", without_code)
        sentences = []
        for part in raw_parts:
            clean = re.sub(r"^(?:#+|[-*+]|\d+\.)\s+", "", part.strip()).strip()
            if len(clean) >= 20:
                sentences.append(clean)

        freqs: Counter[str] = Counter()
        for sent in sentences:
            freqs.update(_tokenize(sent))
        title_terms = set(_tokenize(req.title))

        scored: list[tuple[float, int, str]] = []
        for idx, sent in enumerate(sentences):
            terms = _tokenize(sent)
            if not terms:
                continue
            tf_score = sum(freqs[t] for t in terms) / len(terms)
            title_bonus = 1.4 if any(t in title_terms for t in terms) else 0.0
            pos_bonus = 0.5 if idx < 3 else 0.0
            scored.append((tf_score + title_bonus + pos_bonus, idx, sent))

        scored.sort(key=lambda entry: (-entry[0], entry[1]))
        key_points: list[str] = []
        seen: set[str] = set()
        for _, _, sent in scored:
            low = sent.lower()
            if low in seen:
                continue
            seen.add(low)
            key_points.append(sent[:240])
            if len(key_points) >= req.max_key_points:
                break

        if not key_points:
            key_points = [req.title]

        summary = " ".join(key_points[:2])[:580]

        haystack = f"{req.title}\n{req.markdown}"
        tags = [name for name, pattern in _TECH_TAGS if pattern.search(haystack)][:5]
        if not tags:
            tags = [word for word, _ in freqs.most_common(3) if len(word) >= 4]

        action_items: list[str] = []
        for candidate in sentences:
            if re.match(r"^(?:action|todo|next step|must|should):", candidate, re.IGNORECASE):
                clipped = candidate[:180]
                if clipped not in action_items:
                    action_items.append(clipped)
            if len(action_items) >= 5:
                break

        return DistillResultPayload(
            summary=summary,
            key_points=key_points,
            tags=tags,
            action_items=action_items,
        )


class GeminiDistiller:
    """Distiller calling the Gemini Interactions API (`gemini-helium`) with strict JSON schema."""

    def __init__(self, api_key: str | None = None, model: str = "gemini-helium") -> None:
        self._api_key = api_key
        self.model = model
        self.provider_name = f"gemini:{model}"
        self._client = None

    def _get_client(self):
        if self._client is None:
            try:
                from google import genai
            except ImportError as exc:
                raise ImportError(
                    "google-genai is required for GeminiDistiller. "
                    "Install it with: pip install 'context-clip-api[gemini]'"
                ) from exc
            self._client = genai.Client(api_key=self._api_key) if self._api_key else genai.Client()
        return self._client

    def distill(self, req: DistillRequest) -> DistillResultPayload:
        client = self._get_client()
        prompt = (
            f"Title: {req.title}\nURL: {req.url}\n"
            f"Max key points: {req.max_key_points}\n\n"
            f"Markdown:\n{req.markdown}"
        )
        interaction = client.interactions.create(
            model=self.model,
            system_instruction=_SYSTEM_PROMPT,
            input=prompt,
            store=False,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": DistillResultPayload.model_json_schema(),
            },
        )
        return DistillResultPayload.model_validate_json(interaction.output_text or "{}")


class OpenAICompatDistiller:
    """Distiller calling an OpenAI-compatible `/chat/completions` JSON schema endpoint."""

    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str | None = None,
        timeout_s: float = 45.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.provider_name = f"openai-compat:{model}"
        self._timeout_s = timeout_s
        self._headers = {"Content-Type": "application/json"}
        if api_key:
            self._headers["Authorization"] = f"Bearer {api_key}"

    def distill(self, req: DistillRequest) -> DistillResultPayload:
        body = {
            "model": self.model,
            "temperature": 0.0,
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "distill_result",
                    "schema": DistillResultPayload.model_json_schema(),
                },
            },
            "messages": [
                {"role": "system", "content": _SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": (
                        f"Title: {req.title}\nURL: {req.url}\n"
                        f"Max key points: {req.max_key_points}\n\n"
                        f"Markdown:\n{req.markdown}"
                    ),
                },
            ],
        }
        with httpx.Client(timeout=self._timeout_s) as client:
            resp = client.post(
                f"{self.base_url}/chat/completions",
                headers=self._headers,
                json=body,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
        return DistillResultPayload.model_validate(json.loads(content))


def build_distiller(settings: Settings) -> PageDistiller:
    """Instantiate the configured PageDistiller."""
    if settings.provider == "heuristic":
        return HeuristicDistiller()
    if settings.provider == "gemini":
        return GeminiDistiller(api_key=settings.gemini_api_key, model=settings.gemini_model)
    if settings.provider == "openai-compat":
        return OpenAICompatDistiller(
            base_url=settings.openai_base_url,
            model=settings.openai_model,
            api_key=settings.openai_api_key,
        )
    raise ValueError(f"Unsupported provider: {settings.provider}")
