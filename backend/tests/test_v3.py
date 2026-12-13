from lasvegas.api.app import app
from lasvegas.simulation import run_cpu_tournament
from lasvegas.ai import Difficulty
def test_api_app_imports(): assert app.title == "Las Vegas API"
def test_simulation_smoke():
 r=run_cpu_tournament(games=2,players_per_game=4,difficulty=Difficulty.EASY,seed=7,starting_chips_cents=500)
 assert r.games==2 and r.hands>=2

def test_http_create_and_start_hand_hides_cpu_hands():
 from fastapi.testclient import TestClient
 client=TestClient(app)
 created=client.post('/api/games',json={'human_name':'Player','cpu_count':3,'difficulty':'easy','seed':123})
 assert created.status_code==201
 gid=created.json()['game_id']
 started=client.post(f'/api/games/{gid}/hands')
 assert started.status_code==200
 state=started.json()
 # Le CPU possono puntare prima che l'API restituisca il turno all'umano.
 events = state['events']
 assert events[0]['table']['pot_cents'] == 80
 paid = sum(e['data']['paid_cents'] for e in events if e['kind'] == 'action')
 assert state['pot_cents'] == 80 + paid
 assert len(state['players'])==4
 assert 'hand' in next(p for p in state['players'] if p['id']=='human')
 assert all('hand' not in p for p in state['players'] if p['id']!='human')
