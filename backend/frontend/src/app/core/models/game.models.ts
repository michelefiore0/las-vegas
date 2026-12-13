export type CpuDifficulty = 'easy' | 'medium' | 'hard';
export type PlayerAction = 'check' | 'fold' | 'call' | 'bet' | 'raise';

export interface CreateGameRequest {
  human_name: string;
  cpu_count: number;
  difficulty: CpuDifficulty;
  seed?: number;
}

export interface CardDto {
  suit: 'coppe' | 'denari' | 'spade' | 'bastoni';
  rank: number;
  name: string;
}

export interface PlayerStateDto {
  id: string;
  name: string;
  chips_cents: number;
  folded: boolean;
  eliminated: boolean;
  hands_won: number;
  las_vegas: number;
  total_winnings_cents: number;
  hand?: CardDto[]; // presente esclusivamente per il giocatore umano
}

export interface GameStateDto {
  game_over: boolean;
  hand_number: number;
  stage_index: number;
  board: CardDto[];
  played_cards: Array<{ player_id: string; card: CardDto }>;
  pot_cents: number;
  players: PlayerStateDto[];
  current_player_id: string | null;
  betting_closed: boolean | null;
  result: null | {
    reason: 'las_vegas' | 'showdown' | 'uncontested';
    payouts_cents: Record<string, number>;
    pot_cents: number;
    maxima: string[];
    minima: string[];
  };
}

export interface CreateGameResponse {
  game_id: string;
  state: GameStateDto;
}

export interface PlayerActionRequest {
  action: PlayerAction;
  /** BET/RAISE: importo totale a cui portare il contributo nel giro, in centesimi. */
  amount_cents?: number;
}
