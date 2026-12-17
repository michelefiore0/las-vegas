export type CpuDifficulty = 'easy' | 'medium' | 'hard';
export type PlayerAction = 'check' | 'fold' | 'call' | 'bet' | 'raise';
export type Suit = 'coppe' | 'denari' | 'spade' | 'bastoni';
export interface CreateGameRequest { human_name:string; cpu_count:number; difficulty:CpuDifficulty; seed?:number; strategy_version?: 1 | 2; }
export interface CardDto { suit:Suit; rank:number; name:string; }
export interface PlayerStateDto { id:string; cpu_style?:string; name:string; chips_cents:number; folded:boolean; eliminated:boolean; hands_won:number; las_vegas:number; total_winnings_cents:number; cards_count:number; hand?:CardDto[]; }
export interface LegalActionsDto {
  can_check:boolean; can_call:boolean; can_fold:boolean; can_bet:boolean; can_raise:boolean;
  call_amount_cents:number; current_bet_cents:number; own_contribution_cents:number;
  min_bet_cents:number; max_raise_increment_cents:number;
  /** Totale nel giro: minimo e massimo raggiungibili con BET/RAISE (massimo = puntata corrente + 2,00 €). */
  min_raise_to_cents:number; max_raise_to_cents:number;
}
export interface BettingStateDto { current_bet_cents:number; closed:boolean; current_player_id:string|null; human_contribution_cents:number; legal_actions:LegalActionsDto|null; }
export interface GameResultDto {
  reason:'las_vegas'|'showdown'|'uncontested'; payouts_cents:Record<string,number>; pot_cents:number;
  maxima:string[]; minima:string[];
  /** Solo showdown: carte residue dei giocatori non passati. */
  revealed_hands:Record<string,CardDto[]>; totals:Record<string,number>;
  /** Solo Las Vegas: carte abbinate dai vincitori. */
  matched_cards:Record<string,CardDto[]>;
}
export interface TableSnapshotDto { pot_cents:number; board_count:number; chips_cents:Record<string,number>; cards_count:Record<string,number>; folded:string[]; }
export type HandEventKind = 'hand_start' | 'reveal' | 'match' | 'action' | 'result';
export interface HandEventDto {
  seq:number; kind:HandEventKind; player_id:string|null; table:TableSnapshotDto|null;
  data:{ timeout?:boolean; action?:PlayerAction; paid_cents?:number; total_cents?:number; current_bet_cents?:number; cards?:CardDto[]; reason?:GameResultDto['reason']; payouts_cents?:Record<string,number>; ante_cents?:number; };
}
export interface GameStateDto { turn_deadline?:number|null; server_now?:number; revision?:number; is_host?:boolean; game_id:string|null; game_over:boolean; hand_number:number; stage_index:number; stage_name:string; board:CardDto[]; played_cards:Array<{player_id:string;card:CardDto}>; pot_cents:number; players:PlayerStateDto[]; current_player_id:string|null; betting_closed:boolean|null; betting:BettingStateDto|null; result:GameResultDto|null; button_player_id:string|null; events:HandEventDto[]; }
export interface CreateGameResponse { game_id:string; state:GameStateDto; strategy_version?: 1 | 2; }
export interface PlayerActionRequest { action:PlayerAction; amount_cents?:number; }
