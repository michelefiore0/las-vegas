"""Start two independent interpreters against the same SQLite file."""
import json
import os
from pathlib import Path
import subprocess
import sys


def test_private_hand_survives_process_restart(tmp_path):
    setup = """
host = client.post(base, json={'name':'Alice'}).json()
url = base + '/' + host['room']['code']
guest = client.post(url+'/join', json={'name':'Bob'}).json()
tokens = [host['token'], guest['token']]
state = client.post(url+'/start', headers=auth(tokens[0])).json()
client.post(url+'/hands', headers=auth(tokens[0]), json={'revision':state['revision']}).raise_for_status()
"""
    inspect = """
views = [client.get(url+'/game', headers=auth(token)).json() for token in tokens]
for state in views:
    state.pop('server_now')
    state.pop('turn_deadline')
    assert len([p for p in state['players'] if 'hand' in p]) == 1
print(json.dumps([url, tokens, views]))
"""
    common = """
import json, sys
from fastapi.testclient import TestClient
from lasvegas.api.app import app
from lasvegas.api import friends
client = TestClient(app)
base = '/api/friends/rooms'
def auth(token): return {'Authorization': 'Bearer '+token}
"""
    def run(script, stdin=''):
        result = subprocess.run([sys.executable, '-c', common + script],
                                cwd=Path(__file__).resolve().parents[1], check=True,
                                capture_output=True, text=True, input=stdin,
                                env={**os.environ, 'LV_ROOMS_DB': str(tmp_path / 'rooms.db')})
        return json.loads(result.stdout)

    first = run("friends.turn_now = lambda: 1000.0\n" + setup + inspect)
    second = run("""
url,tokens = json.load(sys.stdin)
friends.turn_now = lambda: 1200.0
for token in tokens:
    resumed = client.get(url+'/game', headers=auth(token))
    resumed.raise_for_status()
    assert resumed.json()['turn_deadline'] == 1245.0
friends.turn_now = lambda: 1210.0
assert client.get(url+'/game', headers=auth(tokens[0])).json()['turn_deadline'] == 1245.0
""" + inspect + """
actor = next(i for i, state in enumerate(views) if state['current_player_id']=='human')
response = client.post(url+'/action', headers=auth(tokens[actor]),
                       json={'action':'fold', 'revision':views[actor]['revision']})
response.raise_for_status()
assert response.json()['revision'] == views[actor]['revision'] + 1
""", json.dumps(first[:2]))
    assert first == second
