"""FastAPI integration tests covering health, CORS, distill, payload caps, and batch endpoints."""

from fastapi.testclient import TestClient

from context_clip_api.app import create_app
from context_clip_api.config import Settings


def test_health_and_extension_cors_headers() -> None:
    client = TestClient(create_app())
    resp = client.get("/health", headers={"Origin": "chrome-extension://abcdefghijklmnop"})
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    assert resp.headers.get("access-control-allow-origin") == "chrome-extension://abcdefghijklmnop"


def test_distill_endpoint_returns_structured_note() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/v1/distill",
        json={
            "url": "https://example.com/queues",
            "title": "Async Queues",
            "markdown": (
                "# Async Queues\n\n"
                "Use exponential backoff with jitter and dead-letter queues for failed workers. "
                "Action: configure max retries to 5."
            ),
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "queues" in body["tags"]
    assert body["provider"] == "heuristic"
    assert "## Summary" in body["formatted_markdown"]
    assert "## Action Items" in body["formatted_markdown"]


def test_distill_rejects_oversized_markdown() -> None:
    client = TestClient(create_app(settings=Settings(max_input_chars=500)))
    resp = client.post(
        "/v1/distill",
        json={
            "url": "https://example.com/big",
            "title": "Huge Page",
            "markdown": "a" * 600,
        },
    )
    assert resp.status_code == 413


def test_batch_distill_preserves_order() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/v1/distill/batch",
        json={
            "items": [
                {
                    "url": "https://a.example",
                    "title": "First",
                    "markdown": "Python FastAPI basics.",
                },
                {"url": "https://b.example", "title": "Second", "markdown": "Lua Kahlua2 tips."},
            ]
        },
    )
    assert resp.status_code == 200
    results = resp.json()["results"]
    assert [r["title"] for r in results] == ["First", "Second"]
    assert "python" in results[0]["tags"]
    assert "lua" in results[1]["tags"]


def test_distill_validates_empty_markdown() -> None:
    client = TestClient(create_app())
    assert (
        client.post(
            "/v1/distill", json={"url": "https://x.io", "title": "T", "markdown": ""}
        ).status_code
        == 422
    )


def test_cors_does_not_allow_untrusted_origin() -> None:
    client = TestClient(create_app())
    resp = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in resp.headers


def test_batch_distill_enforces_max_items() -> None:
    client = TestClient(create_app())
    items = [
        {"url": f"https://x.io/{i}", "title": f"T{i}", "markdown": "Body text."} for i in range(21)
    ]
    assert client.post("/v1/distill/batch", json={"items": items}).status_code == 422


def test_distill_strips_code_blocks_from_reading_time() -> None:
    client = TestClient(create_app())
    code_block = "```python\n" + "\n".join(f"x_{i} = {i}" for i in range(400)) + "\n```"
    resp = client.post(
        "/v1/distill",
        json={
            "url": "https://x.io/code",
            "title": "Code Sample",
            "markdown": f"Short intro.\n\n{code_block}",
        },
    )
    assert resp.status_code == 200
    assert resp.json()["reading_time_min"] == 1
