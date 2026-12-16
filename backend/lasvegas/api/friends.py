"""Temporary friend lobbies. State is intentionally confined to one process."""
from __future__ import annotations

from contextlib import contextmanager
import secrets
import time
import random
from dataclasses import dataclass, field
from threading import RLock

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from ..application.game import Game, GameConfig
from ..domain.player import Player
from ..domain.betting import ActionType, BettingAction
from ..ai.strategy import CpuAgent, Difficulty, Style

router = APIRouter(prefix='/api/friends', tags=['friends'])
_lock = RLock()
_rooms: dict[str, 'Room'] = {}
TTL = 2 * 60 * 60
MAX_ROOMS = 200
PRESENCE_TTL = 45


class Join(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=24)

class RoomSettings(BaseModel):
    model_config = ConfigDict(extra='forbid')
    cpu_count: int = Field(strict=True, ge=0, le=6)


@dataclass
class Room:
    code: str
    host: str
    players: dict[str, str] = field(default_factory=dict)
    touched: float = field(default_factory=time.monotonic)
    game: Game | None = None
    ids: dict[str, str] = field(default_factory=dict)
    cpus: dict[str, CpuAgent] = field(default_factory=dict)
    cpu_count: int = 0
    cpu_customized: bool = False
    seen: dict[str, float] = field(default_factory=dict)
    revision: int = 0
    lock: RLock = field(default_factory=RLock, repr=False, compare=False)


def clean() -> None:
    now = time.monotonic()
    for code, room in list(_rooms.items()):
        # Cleanup holds the registry lock and must never wait on a busy table.
        if not room.lock.acquire(blocking=False):
            continue
        try:
            if now - room.touched > TTL:
                del _rooms[code]
        finally:
            room.lock.release()


@contextmanager
def locked_room(code: str):
    code = code.upper()
    with _lock:
        room = _rooms.get(code)
    if room is None:
        raise HTTPException(404, 'Sala non trovata o accesso scaduto.')
    with room.lock:
        # A concurrent leave or cleanup can remove a room before we acquire it.
        with _lock:
            if _rooms.get(code) is not room:
                raise HTTPException(404, 'Sala non trovata o accesso scaduto.')
        if time.monotonic() - room.touched > TTL:
            with _lock:
                del _rooms[code]
            raise HTTPException(404, 'Sala non trovata o accesso scaduto.')
        yield room


def touch_member(room: Room, token: str | None) -> None:
    if token not in room.players:
        raise HTTPException(404, 'Sala non trovata o accesso scaduto.')
    room.touched = time.monotonic()
    room.seen[token] = room.touched


def view(room: Room, token: str) -> dict:
    return {'code': room.code, 'host': token == room.host,
            'players': [{'name': name, 'host': pid == room.host, 'online': time.monotonic() - room.seen.get(pid, 0) <= PRESENCE_TTL} for pid, name in room.players.items()], 'cpu_count': room.cpu_count, 'started': room.game is not None, 'revision': room.revision}


def adjust_cpus(room: Room) -> None:
    if not room.cpu_customized:
        room.cpu_count = max(0, 4 - len(room.players))
    room.cpu_count = min(room.cpu_count, 8 - len(room.players))


@router.post('/rooms', status_code=201)
def create(body: Join):
    with _lock:
        clean()
        if len(_rooms) >= MAX_ROOMS:
            raise HTTPException(503, 'Troppe sale attive. Riprova più tardi.')
        while True:
            code = ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(8))
            if code not in _rooms:
                break
        token = secrets.token_urlsafe(32)
        room = Room(code, token, {token: body.name})
        room.seen[token] = room.touched
        adjust_cpus(room)
        _rooms[code] = room
        return {'token': token, 'room': view(room, token)}


@router.post('/rooms/{code}/join')
def join(code: str, body: Join):
    with locked_room(code) as room:
        if room.game is not None:
            raise HTTPException(409, 'Partita già iniziata.')
        if len(room.players) >= 8:
            raise HTTPException(409, 'Sala piena.')
        if body.name.casefold() in (name.casefold() for name in room.players.values()):
            raise HTTPException(409, 'Nome già utilizzato nella sala.')
        token = secrets.token_urlsafe(32)
        room.players[token] = body.name
        room.seen[token] = time.monotonic()
        adjust_cpus(room)
        room.touched = time.monotonic()
        return {'token': token, 'room': view(room, token)}


@router.get('/rooms/{code}')
def status(code: str, authorization: str | None = Header(default=None)):
    token = authorization.removeprefix('Bearer ') if authorization and authorization.startswith('Bearer ') else None
    with locked_room(code) as room:
        touch_member(room, token)
        return view(room, token)


@router.delete('/rooms/{code}')
def leave(code: str, authorization: str | None = Header(default=None)):
    token = authorization.removeprefix('Bearer ') if authorization and authorization.startswith('Bearer ') else None
    with locked_room(code) as room:
        touch_member(room, token)
        if room.game is not None:
            raise HTTPException(409, 'La partita è iniziata. Rientra con lo stesso dispositivo.')
        del room.players[token]
        room.seen.pop(token, None)
        adjust_cpus(room)
        if not room.players:
            with _lock:
                del _rooms[room.code]
        elif room.host == token:
            room.host = next(iter(room.players))
        return {'ok': True}


class Move(BaseModel):
    model_config = ConfigDict(extra='forbid')
    revision: int = Field(ge=0)
    action: str | None = None
    amount_cents: int = Field(default=0, ge=0)


def auth(header: str | None) -> str | None:
    return header[7:] if header and header.startswith('Bearer ') else None


@router.post('/rooms/{code}/settings')
def settings(code: str, body: RoomSettings, authorization: str | None = Header(default=None)):
    token = auth(authorization)
    with locked_room(code) as room:
        touch_member(room, token)
        if token != room.host:
            raise HTTPException(403, 'Solo l’organizzatore può scegliere le CPU.')
        if room.game:
            raise HTTPException(409, 'Partita già iniziata.')
        if len(room.players) + body.cpu_count > 8:
            raise HTTPException(409, 'Il tavolo può ospitare al massimo otto giocatori.')
        room.cpu_count = body.cpu_count
        room.cpu_customized = True
        return view(room, token)


def game_view(room: Room, token: str) -> dict:
    from .app import serialize_state, serialize_card
    from types import SimpleNamespace
    game = room.game
    pid = room.ids[token]
    result = serialize_state(SimpleNamespace(game=game, cpus=room.cpus))
    for player in result['players']:
        if player['id'] == pid:
            player['hand'] = [serialize_card(card) for card in next(p for p in game.players if p.id == pid).hand]
    if result['betting']:
        result['betting']['human_contribution_cents'] = game.betting_round.contributions.get(pid, 0)
        if game.betting_round.current_player_id == pid and not game.betting_round.closed:
            result['betting']['legal_actions'] = game.betting_round.legal_actions(pid)
    # The existing table uses "human" for the current player. Map only identifiers,
    # never arbitrary user text, so names and card data are left untouched.
    def remap(value):
        if isinstance(value, list): return [remap(v) for v in value]
        if isinstance(value, dict): return {(('human' if k == pid else k)): remap(v) for k,v in value.items()}
        return 'human' if isinstance(value, str) and value == pid else value
    result = remap(result)
    result['game_id'] = room.code
    result['revision'] = room.revision
    result['is_host'] = token == room.host
    return result


@router.post('/rooms/{code}/start')
def start(code: str, authorization: str | None = Header(default=None)):
    token = auth(authorization)
    with locked_room(code) as room:
        touch_member(room, token)
        if token != room.host: raise HTTPException(403, 'Solo chi ha creato la sala può iniziare.')
        if room.game: raise HTTPException(409, 'Partita già iniziata.')
        if len(room.players) < 2: raise HTTPException(409, 'Servono almeno due persone.')
        if len(room.players) + room.cpu_count < 4: raise HTTPException(409, 'Servono almeno quattro giocatori fra persone e CPU.')
        room.ids = {t: secrets.token_hex(16) for t in room.players}
        players = [Player(room.ids[t], name, is_human=True) for t,name in room.players.items()]
        used = {p.name.casefold() for p in players}
        names = [name for name in ('Nina', 'Enzo', 'Lina', 'Ciro', 'Ada', 'Elio', 'Rosa', 'Gino') if name.casefold() not in used]
        random.SystemRandom().shuffle(names)
        for i in range(room.cpu_count):
            pid = 'cpu-' + secrets.token_hex(12)
            players.append(Player(pid, names[i]))
            room.cpus[pid] = CpuAgent(pid, Difficulty.HARD, random.Random(secrets.randbits(64)), Style.BALANCED)
        room.game = Game(players, GameConfig())
        room.revision += 1
        return game_view(room, token)


@router.get('/rooms/{code}/game')
def state(code: str, authorization: str | None = Header(default=None)):
    token = auth(authorization)
    with locked_room(code) as room:
        touch_member(room, token)
        if not room.game: raise HTTPException(409, 'Partita non ancora iniziata.')
        return game_view(room, token)


@router.post('/rooms/{code}/{operation}')
def move(code: str, operation: str, body: Move, authorization: str | None = Header(default=None)):
    token = auth(authorization)
    with locked_room(code) as room:
        touch_member(room, token)
        game = room.game
        if not game: raise HTTPException(409, 'Partita non ancora iniziata.')
        if body.revision != room.revision: raise HTTPException(409, 'Stato cambiato. Aggiorna il tavolo.')
        try:
            from .app import advance_cpus
            from types import SimpleNamespace
            if operation == 'hands':
                if game.hand and not game.hand.finished: raise RuntimeError('Mano già iniziata.')
                if game.start_hand() is not None:
                    game.start_preflop_betting()
                    advance_cpus(SimpleNamespace(game=game, cpus=room.cpus))
            elif operation == 'action':
                betting = game.betting_round
                pid = room.ids[token]
                if not betting or betting.current_player_id != pid: raise RuntimeError('Non è il tuo turno.')
                betting.act(BettingAction(pid, ActionType(body.action), body.amount_cents))
                advance_cpus(SimpleNamespace(game=game, cpus=room.cpus))
            elif operation == 'next-stage':
                if not game.hand or game.hand.finished or not game.betting_round.closed:
                    raise RuntimeError('Non è possibile avanzare adesso.')
                if game.stage_index == 2: game.finish_hand()
                else:
                    betting = game.start_next_betting_stage()
                    if betting is not None: advance_cpus(SimpleNamespace(game=game, cpus=room.cpus))
            else: raise HTTPException(404)
            room.revision += 1
            return game_view(room, token)
        except (ValueError, KeyError, RuntimeError) as exc:
            raise HTTPException(409, str(exc)) from exc
