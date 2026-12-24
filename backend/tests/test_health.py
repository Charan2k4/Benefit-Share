"""M1.9 - health checks and baseline HTTP hardening."""

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


def test_health_returns_ok(client):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "BenefitShare API", "version": "1.0.0"}


def test_readiness_checks_database_and_auth(client):
    response = client.get("/api/v1/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok", "auth": "configured"}


def test_security_headers_present(client):
    headers = client.get("/api/v1/health").headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["cache-control"] == "no-store"


def test_cors_allows_only_configured_origin(client):
    allowed = client.options(
        "/api/v1/health", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"}
    )
    assert allowed.headers.get("access-control-allow-origin") == "http://localhost:5173"
    blocked = client.options(
        "/api/v1/health", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"}
    )
    assert "access-control-allow-origin" not in blocked.headers


def test_the_phone_apps_may_call_the_api(monkeypatch):
    """Their pages run on fixed internal addresses, which the deployed backend lists in CORS_ORIGINS."""
    origins = ["https://app.example.com", "https://localhost", "capacitor://localhost"]
    settings = get_settings().model_copy(update={"cors_origins": ", ".join(origins)})
    monkeypatch.setattr("app.main.get_settings", lambda: settings)
    api = TestClient(create_app())
    for origin in origins:
        answer = api.options(
            "/api/v1/me",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        assert (answer.status_code, answer.headers.get("access-control-allow-origin")) == (200, origin)


def test_unknown_route_uses_error_format(client):
    response = client.get("/api/v1/does-not-exist")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
