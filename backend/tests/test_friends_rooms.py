from fastapi.testclient import TestClient
from lasvegas.api.app import app
from lasvegas.api.friends import _rooms


def test_terminal_elimination_is_successful_and_increments_revision():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name': 'Alice'}).json()
        code = host['room']['code']
        client.post(f'/api/friends/rooms/{code}/join', json={'name': 'Bob'})
        headers = {'Authorization': 'Bearer ' + host['token']}
        initial = client.post(f'/api/friends/rooms/{code}/start', headers=headers).json()
        _rooms[code].game.players[0].chips_cents = 0
        response = client.post(f'/api/friends/rooms/{code}/hands', headers=headers,
                               json={'revision': initial['revision']})
        assert response.status_code == 200
        assert response.json()['game_over'] is True
        assert response.json()['revision'] == initial['revision'] + 1
        assert client.get(f'/api/friends/rooms/{code}/game', headers=headers).json()['game_over'] is True


def test_lobby_membership_and_host_transfer():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name': 'Alice'}).json()
        code, token = host['room']['code'], host['token']
        assert len(code) == 8
        assert client.get(f'/api/friends/rooms/{code}').status_code == 404
        assert client.post(f'/api/friends/rooms/{code}/join', json={'name': 'alice'}).status_code == 409
        guest = client.post(f'/api/friends/rooms/{code}/join', json={'name': 'Bob'}).json()
        assert token not in str(guest['room'])
        h = {'Authorization': f'Bearer {token}'}
        assert len(client.get(f'/api/friends/rooms/{code}', headers=h).json()['players']) == 2
        assert client.delete(f'/api/friends/rooms/{code}', headers=h).status_code == 200
        g = {'Authorization': f"Bearer {guest['token']}"}
        assert client.get(f'/api/friends/rooms/{code}', headers=g).json()['host']
        client.delete(f'/api/friends/rooms/{code}', headers=g)
        assert client.get(f'/api/friends/rooms/{code}', headers=g).status_code == 404


def test_game_turns_and_private_hands():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name':'Alice'}).json()
        code = host['room']['code']
        players = [host] + [client.post(f'/api/friends/rooms/{code}/join', json={'name':name}).json() for name in ['Bob','Carla','Dario']]
        headers = [{'Authorization': 'Bearer ' + p['token']} for p in players]
        assert client.post(f'/api/friends/rooms/{code}/start', headers=headers[1]).status_code == 403
        started = client.post(f'/api/friends/rooms/{code}/start', headers=headers[0]).json()
        hand = client.post(f'/api/friends/rooms/{code}/hands', headers=headers[0], json={'revision': started['revision']}).json()
        for h in headers:
            state = client.get(f'/api/friends/rooms/{code}/game', headers=h).json()
            assert len([p for p in state['players'] if 'hand' in p]) == 1
            assert next(p for p in state['players'] if 'hand' in p)['id'] == 'human'
        assert client.post(f'/api/friends/rooms/{code}/hands', headers=headers[0], json={'revision':started['revision']}).status_code == 409
        nonturn = next(h for h in headers if client.get(f'/api/friends/rooms/{code}/game', headers=h).json()['current_player_id'] != 'human')
        assert client.post(f'/api/friends/rooms/{code}/action', headers=nonturn, json={'revision':hand['revision'],'action':'fold'}).status_code == 409


def test_friends_complete_a_hand_and_lose_room_on_restart():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name':'Anna'}).json()
        code = host['room']['code']
        players = [host] + [client.post(f'/api/friends/rooms/{code}/join', json={'name':n}).json() for n in ('Bruno','Ciro','Dina')]
        headers = [{'Authorization': 'Bearer ' + p['token']} for p in players]
        state = client.post(f'/api/friends/rooms/{code}/start', headers=headers[0]).json()
        state = client.post(f'/api/friends/rooms/{code}/hands', headers=headers[0], json={'revision':state['revision']}).json()
        for _ in range(3):
            views = [client.get(f'/api/friends/rooms/{code}/game',headers=h).json() for h in headers]
            index = next(i for i,v in enumerate(views) if v['current_player_id']=='human')
            result = client.post(f'/api/friends/rooms/{code}/action',headers=headers[index],json={'revision':views[index]['revision'],'action':'fold'})
            assert result.status_code==200, result.text
            state = result.json()
        assert state['result']['reason']=='uncontested'
        assert sum(p['chips_cents'] for p in state['players'])==10000
        _rooms.clear()
        assert client.get(f'/api/friends/rooms/{code}',headers=headers[0]).status_code==404


def test_fills_minimum_with_hard_cpus_and_plays_their_turns():
    from lasvegas.ai.strategy import Difficulty
    for people, expected in ((2, 2), (3, 1), (4, 0), (5, 0)):
        _rooms.clear()
        with TestClient(app) as client:
            host = client.post('/api/friends/rooms', json={'name':'Anna'}).json()
            code = host['room']['code']
            headers = {'Authorization': 'Bearer ' + host['token']}
            assert client.post(f'/api/friends/rooms/{code}/start', headers=headers).status_code == 409
            for i in range(people-1):
                assert client.post(f'/api/friends/rooms/{code}/join', json={'name':f'Friend{i}'}).status_code == 200
            started = client.post(f'/api/friends/rooms/{code}/start', headers=headers)
            assert started.status_code == 200
            assert len(started.json()['players']) == max(4,people)
            assert len(_rooms[code].cpus) == expected
            assert all(agent.difficulty == Difficulty.HARD for agent in _rooms[code].cpus.values())
            hand = client.post(f'/api/friends/rooms/{code}/hands',headers=headers,json={'revision':started.json()['revision']})
            assert hand.status_code == 200
            state = hand.json()
            assert state['result'] or state['betting_closed'] or state['current_player_id'] not in _rooms[code].cpus


def test_host_controls_cpu_count_and_server_enforces_limits():
    _rooms.clear()
    with TestClient(app) as client:
        host = client.post('/api/friends/rooms', json={'name':'Anna'}).json()
        code = host['room']['code']
        url = f'/api/friends/rooms/{code}'
        hh = {'Authorization': 'Bearer ' + host['token']}
        assert client.post(url+'/start',headers=hh).status_code == 409
        guest = client.post(url+'/join',json={'name':'Bruno'}).json()
        gh = {'Authorization': 'Bearer ' + guest['token']}
        assert guest['room']['cpu_count'] == 2
        assert client.post(url+'/settings',headers=gh,json={'cpu_count':3}).status_code == 403
        assert client.post(url+'/settings',headers=hh,json={'cpu_count':0}).json()['cpu_count'] == 0
        assert client.post(url+'/start',headers=hh).status_code == 409
        assert client.post(url+'/settings',headers=hh,json={'cpu_count':7}).status_code == 422
        assert client.post(url+'/settings',headers=hh,json={'cpu_count':3}).status_code == 200
        assert client.get(url,headers=gh).json()['cpu_count'] == 3
        response=client.post(url+'/start',headers=hh)
        assert response.status_code == 200
        assert len(response.json()['players']) == 5
        assert len(_rooms[code].cpus) == 3


def test_presence_marks_offline_without_removing_host():
    import time
    _rooms.clear()
    with TestClient(app) as client:
        host=client.post('/api/friends/rooms',json={'name':'Anna'}).json()
        code=host['room']['code']
        guest=client.post(f'/api/friends/rooms/{code}/join',json={'name':'Bruno'}).json()
        _rooms[code].seen[host['token']]=time.monotonic()-46
        response=client.get(f'/api/friends/rooms/{code}',headers={'Authorization':'Bearer '+guest['token']})
        assert response.status_code == 200
        assert not response.json()['host'] and len(response.json()['players']) == 2
        assert response.json()['players'][0]['online'] is False
        assert response.json()['players'][1]['online'] is True
        returned = client.get(f'/api/friends/rooms/{code}',headers={'Authorization':'Bearer '+host['token']})
        assert returned.status_code == 200 and returned.json()['host']


def test_slow_cpu_in_one_room_does_not_block_another(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from importlib import import_module
    from threading import Event

    from lasvegas.api import friends

    entered = Event()
    release = Event()

    def slow_cpu(_session):
        entered.set()
        assert release.wait(5)

    monkeypatch.setattr(import_module('lasvegas.api.app'), 'advance_cpus', slow_cpu)
    busy = friends.create(friends.Join(name='Host'))
    other = friends.create(friends.Join(name='Other'))
    code = busy['room']['code']
    header = 'Bearer ' + busy['token']
    friends.join(code, friends.Join(name='Guest'))
    game = friends.start(code, header)

    with ThreadPoolExecutor(max_workers=2) as pool:
        move = pool.submit(friends.move, code, 'hands', friends.Move(revision=game['revision']), header)
        try:
            assert entered.wait(2)
            status = pool.submit(friends.status, other['room']['code'], 'Bearer ' + other['token'])
            assert status.result(timeout=2)['code'] == other['room']['code']
        finally:
            release.set()
        assert move.result(timeout=2)['hand_number'] == 1
