from fastapi.testclient import TestClient
from lasvegas.api.app import app
client=TestClient(app)
def create():
 r=client.post('/api/games',json={'human_name':'Test','cpu_count':3,'difficulty':'easy','seed':101}); assert r.status_code==201; return r.json()['game_id']
def test_create_then_start_hand_hides_cpu_hands():
 gid=create(); assert client.get(f'/api/games/{gid}').json()['hand_number']==0
 r=client.post(f'/api/games/{gid}/hands'); assert r.status_code==200; s=r.json(); assert s['hand_number']==1
 # The endpoint advances CPU turns before returning, so they may add bets to the ante.
 assert s['pot_cents'] >= 80
 assert len(next(p for p in s['players'] if p['id']=='human')['hand'])==3
 assert all('hand' not in p for p in s['players'] if p['id']!='human')
def test_state_includes_betting_contract():
 gid=create(); s=client.post(f'/api/games/{gid}/hands').json(); assert 'betting' in s
 if s['current_player_id']=='human': assert s['betting']['legal_actions'] is not None
def test_info_and_not_found():
 gid=create(); assert len(client.get(f'/api/games/{gid}/info').json())==4
 assert client.get('/api/games/missing').status_code==404
