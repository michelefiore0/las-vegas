"""Private, versioned snapshots for the single-worker friend-room server."""
from contextlib import closing
from dataclasses import fields
import fcntl
import json
import os
from pathlib import Path
import random
import sqlite3
import time

from ..ai.strategy import CpuAgent, Difficulty, Style
from ..application.game import Game, GameConfig
from ..domain.betting import BettingRound
from ..domain.cards import Card, Suit
from ..domain.events import HandEvent, TableSnapshot
from ..domain.hand import Hand
from ..domain.player import Player, PlayerStats
from ..domain.pot import Pot
from ..domain.results import HandResult


# Only value objects are encoded generically. Rebuild shared mutable references
# (deck, players, pot, event callback) explicitly in restore_game.
VALUES = {cls.__name__: cls for cls in (
    Player, PlayerStats, Card, HandEvent, TableSnapshot, HandResult, Pot, GameConfig
)}


def attributes(obj, excluded=()):
    return {f.name: getattr(obj, f.name) for f in fields(obj) if f.name not in excluded}


def encode(value):
    kind = type(value).__name__
    if kind in VALUES:
        return {'@': kind, 'values': encode(attributes(value))}
    if isinstance(value, tuple):
        return {'@': 'tuple', 'values': [encode(item) for item in value]}
    if isinstance(value, list):
        return [encode(item) for item in value]
    if isinstance(value, dict):
        return {key: encode(item) for key, item in value.items()}
    return value


def decode(value):
    if isinstance(value, list):
        return [decode(item) for item in value]
    if not isinstance(value, dict):
        return value
    if '@' not in value:
        return {key: decode(item) for key, item in value.items()}
    args = decode(value['values'])
    if value['@'] == 'tuple':
        return tuple(args)
    if value['@'] == 'Card':
        args['suit'] = Suit(args['suit'])
    return VALUES[value['@']](**args)


def game_data(game):
    hand, betting = game.hand, game.betting_round
    return dict(config=game.config, players=game.players, rng=game.rng.getstate(),
                deck=game.deck._cards, hand_number=game.hand_number, button=game.button_index,
                stage=game.stage_index, hand=attributes(hand, ('players', 'deck')) if hand else None,
                betting=attributes(betting, ('players', 'pot', 'on_event')) if betting else None)


def restore_game(data):
    game = Game(data['players'], data['config'])
    game.rng.setstate(data['rng'])
    game.deck._cards = data['deck']
    game.hand_number, game.button_index, game.stage_index = data['hand_number'], data['button'], data['stage']
    if data['hand'] is not None:
        game.hand = Hand(players=game.players, deck=game.deck, **data['hand'])
    if data['betting'] is not None:
        betting = BettingRound(game.players, game.hand.pot, on_event=game.hand.record)
        for key in attributes(betting, ('players', 'pot', 'on_event')):
            setattr(betting, key, data['betting'][key])
        game.betting_round = betting
    return game


def cpu_data(cpu):
    return (cpu.player_id, cpu.style.value, cpu.difficulty.value, cpu.rng.getstate(),
            cpu.strategy_version)


def restore_cpu(data):
    pid, style, difficulty, state, *policy = data
    rng = random.Random()
    rng.setstate(state)
    return pid, CpuAgent(pid, Difficulty(difficulty), rng, Style(style), policy[0] if policy else 1)


def dump(room):
    data = attributes(room, ('lock', 'game', 'cpus', 'touched', 'seen', 'turn_deadline'))
    data['game'] = game_data(room.game) if room.game else None
    data['cpus'] = [cpu_data(cpu) for cpu in room.cpus.values()]
    return json.dumps([1, encode(data)], separators=(',', ':'))


def restore(payload, touched):
    from .friends import Room
    version, data = json.loads(payload)
    if version != 1:
        raise ValueError('Versione del salvataggio sala non supportata.')
    data = decode(data)
    cpu_data, game = data.pop('cpus'), data.pop('game')
    room = Room(**data)
    room.touched = time.monotonic() - max(0, time.time() - touched)
    if game:
        room.game = restore_game(game)
    room.cpus = dict(map(restore_cpu, cpu_data))
    return room


class RoomStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        self.owner = open(str(self.path) + '.lock', 'ab')
        try:
            fcntl.flock(self.owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.owner.close()
            raise RuntimeError('Usare un solo worker per il database delle sale.') from None
        os.close(os.open(self.path, os.O_CREAT | os.O_WRONLY, 0o600))
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, touched REAL, payload TEXT)')

    def recover(self, ttl):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('DELETE FROM rooms WHERE touched < ?', (time.time() - ttl,))
            return {code: restore(payload, touched) for code, touched, payload
                    in db.execute('SELECT code,touched,payload FROM rooms')}

    def write(self, room, *, delete=False, heartbeat=False):
        with closing(sqlite3.connect(self.path)) as db, db:
            if delete:
                db.execute('DELETE FROM rooms WHERE code=?', (room.code,))
            elif heartbeat:
                db.execute('UPDATE rooms SET touched=? WHERE code=?', (time.time(), room.code))
            else:
                db.execute('INSERT OR REPLACE INTO rooms VALUES(?,?,?)', (room.code, time.time(), dump(room)))
