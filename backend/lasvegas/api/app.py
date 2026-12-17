from __future__ import annotations
from threading import RLock
from uuid import uuid4
from typing import Any, Literal
import os
import random
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from ..ai.strategy import CpuAgent, Difficulty, Style
from ..application.game import Game, GameConfig
from ..domain.betting import ActionType, BettingAction
from ..domain.events import HandEvent
from ..domain.player import Player
from .solo_store import solo_storage

app = FastAPI(title="Las Vegas API", version="0.7.0")
allowed_origins = [origin.strip() for origin in os.getenv("LV_ALLOWED_ORIGINS", "http://localhost:4200,http://127.0.0.1:4200,http://localhost:5173").split(",") if origin.strip()]
app.add_middleware(CORSMiddleware, allow_origins=allowed_origins, allow_credentials=True, allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["*"])
_sessions_lock = RLock()
_sessions: dict[str, "Session"] = {}

class CreateRequest(BaseModel):
    human_name: str = Field(default="Tu", min_length=1, max_length=24)
    cpu_count: int = Field(default=3, ge=3, le=7)
    difficulty: Difficulty = Difficulty.MEDIUM
    seed: int | None = None
    strategy_version: Literal[1, 2] = 1

class ActionRequest(BaseModel):
    action: Literal["check", "fold", "call", "bet", "raise"]
    # BET/RAISE amount is the total contribution target in the current betting round.
    amount_cents: int = Field(default=0, ge=0)

class Session:
    def __init__(self, request: CreateRequest):
        players = [Player("human", request.human_name, is_human=True)]
        # Un flusso casuale per CPU, indipendente dalla distribuzione del mazzo.
        rng = random.Random(request.seed)
        names = [name for name in ('Nina', 'Enzo', 'Lina', 'Ciro', 'Ada', 'Elio', 'Rosa', 'Gino')
                 if name.casefold() != request.human_name.strip().casefold()]
        rng.shuffle(names)
        styles = [Style.CAUTIOUS, Style.BOLD, Style.TRICKY]
        rng.shuffle(styles)
        styles.extend([Style.BALANCED, *styles])
        self.cpus = {}
        for i in range(request.cpu_count):
            pid = f'cpu-{i + 1}'
            players.append(Player(pid, names[i]))
            self.cpus[pid] = CpuAgent(
                pid, request.difficulty, random.Random(rng.getrandbits(64)), styles[i],
                strategy_version=request.strategy_version,
            )
        self.game = Game(players, GameConfig(), seed=request.seed)
        self.lock = RLock()
        self.storage_revision: int | None = None

    @classmethod
    def restore(cls, revision, game, cpus):
        session = cls.__new__(cls)
        session.game = game
        session.cpus = cpus
        session.storage_revision = revision
        session.lock = RLock()
        return session

def get_session(game_id: str) -> Session:
    storage = solo_storage()
    if storage is not None:
        snapshot = storage.read(game_id)
        if snapshot is not None:
            return Session.restore(*snapshot)
    else:
        with _sessions_lock:
            session = _sessions.get(game_id)
        if session is not None:
            return session
    raise HTTPException(status_code=404, detail="Partita non trovata.")


def save_session(game_id: str, session: Session) -> None:
    storage = solo_storage()
    if storage is not None and not storage.write(
        game_id, session.storage_revision, session.game, session.cpus,
    ):
        raise HTTPException(status_code=409, detail="Stato cambiato. Aggiorna il tavolo.")

def serialize_card(card: Any) -> dict[str, Any]:
    return {"suit": card.suit.value, "rank": card.rank, "name": str(card)}

def serialize_event(event: HandEvent) -> dict[str, Any]:
    data = {k: ([serialize_card(c) for c in v] if k == "cards" else v) for k, v in event.data.items()}
    snap = event.snapshot
    return {
        "seq": event.seq, "kind": event.kind, "player_id": event.player_id, "data": data,
        "table": None if snap is None else {
            "pot_cents": snap.pot_cents, "board_count": snap.board_count,
            "chips_cents": snap.chips_cents, "cards_count": snap.cards_count,
            "folded": list(snap.folded),
        },
    }

def serialize_result(hand: Any) -> dict[str, Any] | None:
    r = hand.result if hand else None
    if r is None:
        return None
    # Carte residue rivelate solo allo showdown e solo per chi non ha fatto fold.
    revealed = {pid: [serialize_card(c) for c in cards] for pid, cards in r.revealed_hands.items()}
    # Per Las Vegas le carte vincenti sono quelle abbinate, già pubbliche.
    matched: dict[str, list[dict[str, Any]]] = {}
    if r.reason == "las_vegas":
        for pid, card in hand.played_cards:
            if r.payouts_cents.get(pid, 0) > 0:
                matched.setdefault(pid, []).append(serialize_card(card))
    return {"reason": r.reason, "payouts_cents": r.payouts_cents, "pot_cents": r.pot_cents,
            "maxima": list(r.maxima), "minima": list(r.minima),
            "revealed_hands": revealed, "totals": r.totals, "matched_cards": matched}

def serialize_state(session: Session) -> dict[str, Any]:
    game=session.game; hand=game.hand; players=[]
    for p in game.players:
        item={"id":p.id,"name":p.name,"chips_cents":p.chips_cents,"folded":p.folded,"eliminated":p.eliminated,"hands_won":p.stats.hands_won,"las_vegas":p.stats.las_vegas_count,"total_winnings_cents":p.stats.total_winnings_cents,"cards_count":len(p.hand)}
        if p.id=="human" and not p.folded and not p.eliminated: item["hand"]=[serialize_card(c) for c in p.hand]
        if p.id in session.cpus:
            item["cpu_style"] = session.cpus[p.id].style.value
        players.append(item)
    result=serialize_result(hand)
    betting=game.betting_round; current=betting.current_player_id if betting else None; betting_data=None
    if betting:
        betting_data={"current_bet_cents":betting.current_bet_cents,"closed":betting.closed,"current_player_id":current,"human_contribution_cents":betting.contributions.get("human",0),"legal_actions":None}
        if current=="human" and not betting.closed:
            try: betting_data["legal_actions"]=betting.legal_actions("human")
            except (RuntimeError,ValueError,KeyError): pass
    stage_names=["flop","turn","river"]
    return {"game_id":None,"game_over":game.is_over,"hand_number":game.hand_number,"stage_index":game.stage_index,"stage_name":"ante" if game.stage_index==-1 else stage_names[game.stage_index] if 0<=game.stage_index<3 else "finished","board":[serialize_card(c) for c in hand.board] if hand else [],"played_cards":[{"player_id":pid,"card":serialize_card(c)} for pid,c in (hand.played_cards if hand else [])],"pot_cents":hand.pot.amount_cents if hand else 0,"players":players,"current_player_id":current,"betting_closed":betting.closed if betting else None,"betting":betting_data,"result":result,"button_player_id":game.players[game.button_index].id if game.hand_number>0 else None,"events":[serialize_event(e) for e in hand.events] if hand else []}

def advance_cpus(session: Session) -> None:
    game=session.game; betting=game.betting_round
    while betting and not betting.closed:
        pid=betting.current_player_id
        if pid is None or pid not in session.cpus: break
        betting.act(session.cpus[pid].choose_action(game.hand.observation_for(pid),betting.view_for(pid)))
    # House rule currently implemented in the source engine; confirm before production.
    if game.hand and not game.hand.finished:
        contenders=[p for p in game.players if p.is_active and not p.folded]
        if len(contenders)==1: game.hand.award_uncontested()

@app.get("/health")
def health(): return {"status":"ok","version":app.version}

@app.post("/api/games",status_code=201)
def create_game(request: CreateRequest):
    session=Session(request); gid=str(uuid4())
    state=serialize_state(session); state["game_id"]=gid
    if solo_storage() is None:
        with _sessions_lock:
            _sessions[gid] = session
    else:
        save_session(gid, session)
    return {"game_id":gid,"state":state,"strategy_version":request.strategy_version}

@app.get("/api/games/{game_id}")
def get_game(game_id: str):
    session=get_session(game_id)
    with session.lock:
        state=serialize_state(session); state["game_id"]=game_id; return state

@app.post("/api/games/{game_id}/hands")
def start_hand(game_id: str):
    session=get_session(game_id)
    try:
        with session.lock:
            game=session.game
            if game.hand_number>0 and game.hand and not game.hand.finished: raise RuntimeError("Esiste già una mano in corso.")
            if game.start_hand() is not None:
                game.start_preflop_betting()
                advance_cpus(session)
            state=serialize_state(session); state["game_id"]=game_id
            save_session(game_id, session)
            return state
    except (RuntimeError,ValueError) as exc: raise HTTPException(status_code=409,detail=str(exc)) from exc

@app.post("/api/games/{game_id}/action")
def submit_action(game_id: str, request: ActionRequest):
    session=get_session(game_id)
    try:
        with session.lock:
            game=session.game; betting=game.betting_round
            if betting is None: raise RuntimeError("Non esiste un giro di puntata attivo.")
            if betting.current_player_id!="human": raise RuntimeError("Non è il tuo turno.")
            betting.act(BettingAction("human",ActionType(request.action),request.amount_cents))
            advance_cpus(session)
            state=serialize_state(session); state["game_id"]=game_id
            save_session(game_id, session)
            return state
    except (RuntimeError,ValueError,KeyError) as exc: raise HTTPException(status_code=409,detail=str(exc)) from exc

@app.post("/api/games/{game_id}/next-stage")
def next_stage(game_id: str):
    session=get_session(game_id)
    try:
        with session.lock:
            game=session.game
            if game.hand is None: raise RuntimeError("La mano non è ancora iniziata.")
            if game.hand.finished:
                state=serialize_state(session); state["game_id"]=game_id; return state
            if game.betting_round is not None and not game.betting_round.closed: raise RuntimeError("Completa prima il giro di puntata.")
            if game.stage_index==2: game.finish_hand()
            else:
                betting=game.start_next_betting_stage()
                if betting is not None: advance_cpus(session)
            state=serialize_state(session); state["game_id"]=game_id
            save_session(game_id, session)
            return state
    except (RuntimeError,ValueError) as exc: raise HTTPException(status_code=409,detail=str(exc)) from exc

@app.get("/api/games/{game_id}/info")
def get_game_info(game_id: str):
    session=get_session(game_id)
    with session.lock: return session.game.get_info()

# Friend rooms are independent of the existing single-player sessions.
from .friends import router as friends_router
app.include_router(friends_router)
