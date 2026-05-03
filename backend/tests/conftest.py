from __future__ import annotations

import importlib
import os
import sys
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient


# Reload backend modules after env setup so DB path/config are isolated per test run.
def _reload_backend_modules() -> object:
    module_names = [
        "app.config",
        "app.db",
        "app.security",
        "app.quote_repository",
        "app.vector_store",
        "app.main",
    ]

    for name in module_names:
        if name in sys.modules:
            del sys.modules[name]

    import app.main as main_module

    return importlib.reload(main_module)


@pytest.fixture
def main_module(tmp_path: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch) -> object:
    db_path = tmp_path / "test-app.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.setenv("JWT_SECRET", "test-secret")
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("FINE_TUNED_MODEL_ID", "ft-test-model")
    monkeypatch.setenv("GENERATION_MODEL", "gpt-4.1-mini")
    monkeypatch.setenv("GENERATION_FALLBACK_MODEL", "gpt-4.1")
    monkeypatch.setenv("AUTH_REQUIRED", "false")

    return _reload_backend_modules()


@pytest.fixture
def client(main_module: object) -> Iterator[TestClient]:
    with TestClient(main_module.app) as test_client:
        yield test_client
