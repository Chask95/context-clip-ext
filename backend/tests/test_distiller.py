"""Unit tests for heuristic, Gemini, and OpenAI-compatible distillation backends."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from context_clip_api.config import Settings
from context_clip_api.distiller import (
    GeminiDistiller,
    HeuristicDistiller,
    OpenAICompatDistiller,
    build_distiller,
    estimate_reading_time,
)
from context_clip_api.schemas import DistillRequest


def test_heuristic_distiller_extracts_tags_and_actions() -> None:
    req = DistillRequest(
        url="https://example.com/workers",
        title="Resilient Async Queues",
        markdown=(
            "# Resilient Async Queues\n\n"
            "Use exponential backoff with jitter and dead-letter queues for failed Python workers.\n\n"
            "Action: configure max retries to 5 before routing to DLQ.\n"
        ),
        max_key_points=3,
    )
    res = HeuristicDistiller().distill(req)
    assert "queues" in res.tags
    assert "python" in res.tags
    assert len(res.action_items) == 1
    assert len(res.key_points) >= 1


def test_heuristic_distiller_falls_back_when_no_tech_tags() -> None:
    req = DistillRequest(
        url="https://example.com/tea",
        title="Oolong Brewing Temperature",
        markdown="Oolong leaves unfold across multiple infusions when brewed properly in clay teapots.",
    )
    res = HeuristicDistiller().distill(req)
    assert len(res.tags) >= 1
    assert estimate_reading_time("word " * 450) == 3


def test_gemini_distiller_uses_interactions_api_schema() -> None:
    fake_genai = MagicMock()
    fake_client = MagicMock()
    fake_client.interactions.create.return_value = SimpleNamespace(
        output_text=(
            '{"summary": "Short summary text.", "key_points": ["Key takeaway."], '
            '"tags": ["python"], "action_items": []}'
        )
    )
    fake_genai.Client.return_value = fake_client

    req = DistillRequest(url="https://example.com", title="Doc", markdown="Some content here.")
    distiller = GeminiDistiller(api_key="placeholder", model="gemini-helium")
    with patch.dict(
        "sys.modules", {"google": MagicMock(genai=fake_genai), "google.genai": fake_genai}
    ):
        res = distiller.distill(req)

    assert res.tags == ["python"]
    kwargs = fake_client.interactions.create.call_args.kwargs
    assert kwargs["model"] == "gemini-helium"
    assert kwargs["store"] is False
    assert kwargs["response_format"]["mime_type"] == "application/json"


def test_openai_compat_distiller_and_factory() -> None:
    fake_resp = MagicMock()
    fake_resp.raise_for_status.return_value = None
    fake_resp.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": (
                        '{"summary": "Compat summary.", "key_points": ["One."], '
                        '"tags": ["docker"], "action_items": []}'
                    )
                }
            }
        ]
    }
    req = DistillRequest(url="https://example.com", title="Docker", markdown="Container tips.")
    distiller = OpenAICompatDistiller(base_url="http://example.local/v1", model="local")
    with patch("context_clip_api.distiller.httpx.Client") as mock_cls:
        mock_cls.return_value.__enter__.return_value.post.return_value = fake_resp
        res = distiller.distill(req)
    assert res.tags == ["docker"]
    assert isinstance(build_distiller(Settings(provider="heuristic")), HeuristicDistiller)
