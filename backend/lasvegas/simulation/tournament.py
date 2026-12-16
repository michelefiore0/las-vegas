from dataclasses import dataclass
import random
from ..application.game import Game, GameConfig
from ..domain.player import Player
from ..ai.strategy import CpuAgent, Difficulty

@dataclass(frozen=True)
class SimulationReport:
    games: int
    hands: int
    games_reaching_podium: int
    average_hands: float
    las_vegas_hands: int = 0
    uncontested_hands: int = 0


def run_cpu_tournament(games=100, players_per_game=4,
                       difficulty=Difficulty.EASY, seed=20261213,
                       starting_chips_cents=2500):
    """Run deterministic CPU-vs-CPU regression games using the production rules."""
    if games < 1 or not 4 <= players_per_game <= 8:
        raise ValueError('Parametri non validi')
    rng = random.Random(seed)
    total_hands = podiums = las_vegas = uncontested = 0

    for _ in range(games):
        players = [Player(f'p{i}', f'CPU {i}', chips_cents=starting_chips_cents)
                   for i in range(players_per_game)]
        game = Game(players, GameConfig(), seed=rng.randrange(2**32))
        agents = {p.id: CpuAgent(p.id, difficulty, random.Random(rng.randrange(2**32)))
                  for p in players}
        hand_count = 0

        while not game.is_over and hand_count < 3000:
            hand_count += 1
            try:
                if game.start_hand() is None:
                    break
            except RuntimeError:
                if game.is_over:
                    break
                raise

            # Giro iniziale dopo la distribuzione, prima delle prime due carte comuni.
            # Prima un fold generale pre-flop eseguiva `break` sul ciclo della partita,
            # chiudendo l'intero torneo simulato invece della sola mano.
            _play_round(game, game.start_preflop_betting(), agents)

            for _stage in range(3):
                if game.hand.finished:
                    break
                betting = game.start_next_betting_stage()
                if betting is None:
                    break
                _play_round(game, betting, agents)

            if not game.hand.finished:
                game.finish_hand()

            if game.hand.result:
                las_vegas += int(game.hand.result.reason == 'las_vegas')
                uncontested += int(game.hand.result.reason == 'uncontested')

        if hand_count >= 3000 and not game.is_over:
            raise RuntimeError('Possibile stallo del torneo')
        total_hands += hand_count
        podiums += int(game.is_over)

    return SimulationReport(games, total_hands, podiums, total_hands / games,
                            las_vegas, uncontested)


def _play_round(game, betting, agents):
    while betting is not None and not betting.closed:
        pid = betting.current_player_id
        action = agents[pid].choose_action(game.hand.observation_for(pid), betting.view_for(pid))
        betting.act(action)
    if betting is not None:
        contenders = [p for p in game.players if p.is_active and not p.folded]
        if len(contenders) == 1 and not game.hand.finished:
            game.hand.award_uncontested()
    return betting
