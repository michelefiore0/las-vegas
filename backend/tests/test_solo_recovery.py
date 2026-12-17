import json
import os
from pathlib import Path
import subprocess
import sys


def test_solo_recovers_same_id_and_continues_after_restart(tmp_path):
    browser_setup = {'seed': 101, 'difficulty': 'hard', 'strategy_version': 2}
    room_path = tmp_path / 'rooms.sqlite3'
    common = """
import json
import sys
from fastapi.testclient import TestClient
from lasvegas.api.app import app, get_session

client = TestClient(app)
"""

    def run(script, value, *, rooms_db):
        env = {**os.environ, 'LV_ROOMS_DB': rooms_db}
        env.pop('LV_SOLO_DB', None)
        result = subprocess.run(
            [sys.executable, '-c', common + script],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True, text=True, input=json.dumps(value), env=env,
        )
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)

    setup = """
game_id = client.post('/api/games', json=json.load(sys.stdin)).raise_for_status().json()['game_id']
url = '/api/games/' + game_id
state = client.post(url + '/hands').raise_for_status().json()
assert state['current_player_id'] == 'human'
assert all('hand' not in p for p in state['players'] if p['id'] != 'human')
"""
    move = """
legal = state['betting']['legal_actions']
action = 'call' if legal['can_call'] else 'check'
after = client.post(url + '/action', json={'action': action}).raise_for_status().json()
after.pop('game_id')
print(json.dumps(after))
"""

    before = run(setup + 'print(json.dumps(state))\n', browser_setup, rooms_db=str(room_path))
    after = run("""
expected = json.load(sys.stdin)
game_id = expected['game_id']
url = '/api/games/' + game_id
state = client.get(url).raise_for_status().json()
assert state == expected
assert {cpu.strategy_version for cpu in get_session(game_id).cpus.values()} == {2}
""" + move, before, rooms_db=str(room_path))
    expected_after = run(setup + move, browser_setup, rooms_db=':memory:')
    assert after == expected_after
