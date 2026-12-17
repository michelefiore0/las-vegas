from fastapi.testclient import TestClient

from lasvegas.api import friends
from lasvegas.api.app import app


def test_online_turn_deadline_survives_poll_and_expires_once(monkeypatch):
    clock = [1000.]
    monkeypatch.setattr(friends, 'turn_now', lambda: clock[0])
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name': 'Alice'}).json()
        url = '/api/friends/rooms/' + host['room']['code']
        members = [host] + [client.post(url + '/join', json={'name': n}).json()
                            for n in ('Bob', 'Carla', 'Dino')]
        auth = [{'Authorization': 'Bearer ' + m['token']} for m in members]
        initial = client.post(url + '/start', headers=auth[0]).json()
        hand = client.post(url + '/hands', headers=auth[1], json={'revision': initial['revision']}).json()
        assert hand['turn_deadline'] == 1045.
        clock[0] = 1044.999
        views = [client.get(url + '/game', headers=h).json() for h in auth]
        actor = next(i for i, v in enumerate(views) if v['current_player_id'] == 'human')
        assert views[actor]['betting']['legal_actions']['can_check']
        assert views[actor]['turn_deadline'] == hand['turn_deadline']
        clock[0] = 1045.
        late = client.post(url + '/action', headers=auth[actor],
                           json={'action': 'check', 'revision': hand['revision']})
        assert late.status_code == 409
        after = client.get(url + '/game', headers=auth[actor]).json()
        assert after['revision'] == hand['revision'] + 1
        assert after['turn_deadline'] == 1090.
        assert [e['player_id'] for e in after['events'] if e['data'].get('timeout')] == ['human']
        clock[0] = 1090.
        second = client.get(url + '/game', headers=auth[1]).json()
        assert second['revision'] == after['revision'] + 1
        assert len([e for e in second['events'] if e['data'].get('timeout')]) == 2
