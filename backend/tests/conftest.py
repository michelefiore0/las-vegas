import pytest


@pytest.fixture(autouse=True)
def isolated_room_registry(monkeypatch):
    # Unit/API tests exercise the in-memory registry; recovery tests explicitly
    # start processes against a real temporary database.
    monkeypatch.setenv('LV_ROOMS_DB', ':memory:')
