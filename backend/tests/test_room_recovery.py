import time

from fastapi.testclient import TestClient

from lasvegas.api.app import app
from lasvegas.api.friends import TTL, _rooms


def test_existing_token_recovers_started_game_in_memory_mode():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name': 'Alice'}).json()
        code = host['room']['code']
        url = f'/api/friends/rooms/{code}'
        guest = client.post(url + '/join', json={'name': 'Bob'}).json()
        hh = {'Authorization': 'Bearer ' + host['token']}
        gh = {'Authorization': 'Bearer ' + guest['token']}
        started = client.post(url + '/start', headers=hh).json()
        before = client.get(url + '/game', headers=gh).json()
        # A fresh client reconnects with the same credential, not a new join.
        with TestClient(app) as reconnected:
            after = reconnected.get(url + '/game', headers=gh)
            assert after.status_code == 200
            current = after.json()
            assert current.pop('server_now') >= before.pop('server_now')
            assert current == before
            assert after.json()['revision'] == started['revision']
            assert reconnected.post(url + '/join', json={'name': 'Bob'}).status_code == 409
        # Explicit in-memory mode has no disk checkpoint.
        _rooms.clear()
        assert client.get(url + '/game', headers=gh).status_code == 404


def test_expired_room_rejects_existing_token_and_is_removed():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name': 'Alice'}).json()
        code = host['room']['code']
        headers = {'Authorization': 'Bearer ' + host['token']}
        _rooms[code].touched = time.monotonic() - TTL - 1
        assert client.get(f'/api/friends/rooms/{code}', headers=headers).status_code == 404
        assert code not in _rooms
