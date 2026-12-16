from fastapi.testclient import TestClient

from lasvegas.api.app import app, _sessions


def test_solo_terminal_elimination_returns_updated_game():
    with TestClient(app) as client:
        created = client.post('/api/games', json={'human_name': 'Alice', 'cpu_count': 3}).json()
        game_id = created['game_id']
        _sessions[game_id].game.players[0].chips_cents = 0
        response = client.post(f'/api/games/{game_id}/hands')
        assert response.status_code == 200
        state = response.json()
        assert state['game_over'] is True
        assert next(player for player in state['players'] if player['id'] == 'human')['eliminated']
        assert client.get(f'/api/games/{game_id}').json()['game_over'] is True
