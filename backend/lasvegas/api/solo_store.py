"""Durable private snapshots for single-player games."""

from contextlib import closing
from functools import lru_cache
import json
import os
from pathlib import Path
import sqlite3

from .room_store import cpu_data, decode, encode, game_data, restore_cpu, restore_game


class SoloStore:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS solo_games(
                    id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL
                )
            """)

    def read(self, game_id):
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute(
                'SELECT revision, payload FROM solo_games WHERE id = ?', (game_id,)
            ).fetchone()
        if row is None:
            return None
        revision, payload = row
        version, data = json.loads(payload)
        if version != 1:
            raise ValueError('Versione del salvataggio non supportata.')
        game, cpus = decode(data)
        return revision, restore_game(game), dict(map(restore_cpu, cpus))

    def write(self, game_id, revision, game, cpus):
        payload = json.dumps(
            [1, encode([game_data(game), [cpu_data(cpu) for cpu in cpus.values()]])],
            separators=(',', ':'),
        )
        with closing(sqlite3.connect(self.path)) as db, db:
            if revision is None:
                db.execute(
                    'INSERT INTO solo_games VALUES (?, 0, ?)', (game_id, payload)
                )
                return True
            updated = db.execute(
                'UPDATE solo_games SET revision = revision + 1, payload = ? '
                'WHERE id = ? AND revision = ?', (payload, game_id, revision)
            )
            return updated.rowcount == 1


@lru_cache(maxsize=4)
def _storage(path: Path):
    return SoloStore(path)


def solo_storage():
    room_path = os.environ.get(
        'LV_ROOMS_DB', str(Path(__file__).resolve().parents[2] / '.local-data' / 'rooms.sqlite3')
    )
    solo_path = os.environ.get('LV_SOLO_DB')
    if solo_path is None:
        solo_path = ':memory:' if room_path == ':memory:' else str(Path(room_path).with_name('solo.sqlite3'))
    return None if solo_path == ':memory:' else _storage(Path(solo_path).resolve())
