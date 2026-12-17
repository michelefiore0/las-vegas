export type OfflineSuit = 'coppe' | 'denari' | 'spade' | 'bastoni';
export interface OfflineCard { suit: OfflineSuit; rank: number }
export type OfflineAction = 'check' | 'fold' | 'call' | 'bet' | 'raise';

interface Player {
  id: string;
  name: string;
  chips: number;
  folded: boolean;
  eliminated: boolean;
  hand: OfflineCard[];
  contribution: number;
}

export interface OfflineResult {
  reason: 'las_vegas' | 'uncontested' | 'showdown';
  payouts: Record<string, number>;
  pot: number;
}

const SUITS: readonly OfflineSuit[] = ['coppe', 'denari', 'spade', 'bastoni'];
const STAGES = ['preflop', 'flop', 'turn', 'river'] as const;
const ANTE = 20;
const MIN_INCREMENT = 20;
const MAX_INCREMENT = 200;
const STARTING_BALANCES = [2500, 2500, 2500, 2500];

interface HandOptions {
  balances?: number[];
  button?: number;
  random?: () => number;
}

export function makeOfflineDeck(): OfflineCard[] {
  return SUITS.flatMap(suit => Array.from({ length: 10 }, (_, rank) => ({ suit, rank: rank + 1 })));
}

function shuffledDeck(random = Math.random): OfflineCard[] {
  const deck = makeOfflineDeck();
  for (let n = deck.length - 1; n > 0; n--) {
    const j = Math.floor(random() * (n + 1));
    [deck[n], deck[j]] = [deck[j], deck[n]];
  }
  return deck;
}

function copyCards(cards: OfflineCard[]): OfflineCard[] {
  return cards.map(card => ({ ...card }));
}

/** CPU decisions use only their own cards and public state. */
export class OfflineHand {
  private readonly players: Player[];
  private readonly deck: OfflineCard[];
  private readonly button: number;
  private readonly random: () => number;
  private drawIndex = 0;
  private readonly board: OfflineCard[] = [];
  private stage = 0;
  private pot = 0;
  private currentBet = 0;
  private pending: Player[] = [];
  private result: OfflineResult | null = null;

  /** Test decks list cards in draw order, with the next card at index zero. */
  constructor(deck = shuffledDeck(), private readonly cpuPolicy: 'basic' | 'passive' = 'basic',
              { balances = STARTING_BALANCES, button = 0, random = Math.random }: HandOptions = {}) {
    const unique = new Set(deck.map(card => card.suit + ':' + card.rank));
    if (deck.length !== 40 || unique.size !== 40 || deck.some(card =>
      !SUITS.includes(card.suit) || !Number.isInteger(card.rank) || card.rank < 1 || card.rank > 10
    )) {
      throw new Error('Il mazzo deve contenere le 40 carte napoletane.');
    }
    this.deck = copyCards(deck);
    this.button = button;
    this.random = random;
    this.players = ['Tu', 'Ada', 'Enzo', 'Rosa'].map((name, seat) => {
      const chips = balances[seat] - ANTE;
      this.pot += ANTE;
      return {
        id: seat === 0 ? 'human' : 'cpu-' + seat,
        name, chips, folded: chips === 0, eliminated: chips === 0, hand: [], contribution: 0,
      };
    });
    for (let i = 0; i < 3; i++) {
      for (const player of this.players) if (!player.eliminated) player.hand.push(this.draw());
    }
    this.openRound();
    this.advance();
  }

  view() {
    const human = this.players[0];
    return {
      stage: STAGES[this.stage],
      players: this.players.map(player => ({
        id: player.id, name: player.name, chips: player.chips,
        folded: player.folded, eliminated: player.eliminated, cards: player.hand.length,
      })),
      buttonId: this.players[this.button].id,
      hand: copyCards(human.hand),
      board: copyCards(this.board),
      pot: this.pot,
      result: this.result ? { ...this.result, payouts: { ...this.result.payouts } } : null,
      legal: !this.result && this.pending[0] === human ? this.actionsFor(human) : null,
    };
  }

  act(action: OfflineAction, target?: number): void {
    if (this.result || this.pending[0] !== this.players[0]) {
      throw new Error('Non è il tuo turno.');
    }
    this.play(this.players[0], action, target);
    this.advance();
  }

  private draw(): OfflineCard {
    return this.deck[this.drawIndex++];
  }

  private live(): Player[] {
    return this.players.filter(player => !player.folded);
  }

  private openRound(): void {
    this.currentBet = 0;
    for (const player of this.players) player.contribution = 0;
    const first = (this.button + 1) % this.players.length;
    this.pending = [...this.players.slice(first), ...this.players.slice(0, first)]
      .filter(player => !player.folded && player.chips > 0);
  }

  private actionsFor(player: Player) {
    const owed = this.currentBet - player.contribution;
    const minTarget = this.currentBet + MIN_INCREMENT;
    const maxTarget = Math.min(this.currentBet + MAX_INCREMENT, player.contribution + Math.max(0, player.chips - 1));
    return {
      fold: true,
      check: owed === 0,
      call: owed > 0 && owed <= player.chips,
      callAmount: Math.min(owed, player.chips),
      bet: this.currentBet === 0 && minTarget <= maxTarget,
      raise: this.currentBet > 0 && minTarget <= maxTarget,
      minTarget,
      maxTarget,
    };
  }

  private play(player: Player, action: OfflineAction, target?: number): void {
    const legal = this.actionsFor(player);
    if (!legal[action]) throw new Error('Mossa non disponibile.');
    switch (action) {
      case 'fold':
        player.folded = true;
        player.hand = [];
        break;
      case 'call':
        this.contribute(player, legal.callAmount);
        break;
      case 'bet':
      case 'raise': {
        if (target === undefined || !Number.isInteger(target) || target < legal.minTarget || target > legal.maxTarget) {
          throw new Error('Importo non valido.');
        }
        this.contribute(player, target - player.contribution);
        this.currentBet = target;
        const seat = this.players.indexOf(player);
        this.pending = [...this.players.slice(seat + 1), ...this.players.slice(0, seat)]
          .filter(other => !other.folded && other.chips > 0);
        return;
      }
    }
    this.pending.shift();
  }

  private contribute(player: Player, amount: number): void {
    player.chips -= amount;
    player.contribution += amount;
    this.pot += amount;
  }

  private cpuPlay(player: Player): void {
    const legal = this.actionsFor(player);
    const total = player.hand.reduce((sum, card) => sum + card.rank, 0);
    if (legal.check) {
      const strong = player.hand.length <= 1 || total >= 26 || total <= 5;
      if (this.cpuPolicy === 'basic' && legal.bet && strong && this.random() < 0.4) {
        this.play(player, 'bet', legal.minTarget);
      } else {
        this.play(player, 'check');
      }
    } else {
      const expensive = legal.callAmount > this.pot / 3;
      const middling = player.hand.length >= 2 && total >= 10 && total <= 23;
      const pass = this.cpuPolicy === 'basic' && expensive && middling;
      this.play(player, legal.call && !pass ? 'call' : 'fold');
    }
  }

  private advance(): void {
    while (!this.result) {
      const live = this.live();
      if (live.length === 1) {
        this.settle('uncontested', { [live[0].id]: this.pot });
      } else if (this.pending[0] === this.players[0]) {
        return;
      } else if (this.pending.length) {
        this.cpuPlay(this.pending[0]);
      } else if (this.stage === STAGES.length - 1) {
        this.showdown(live);
      } else {
        this.stage++;
        this.reveal(this.stage === 1 ? 2 : 1, live);
        if (!this.result) this.openRound();
      }
    }
  }

  private reveal(count: number, live: Player[]): void {
    const target = this.board.length + count;
    const ranks = new Set(this.board.map(card => card.rank));
    while (this.board.length < target) {
      const card = this.draw();
      if (!ranks.has(card.rank)) {
        ranks.add(card.rank);
        this.board.push(card);
      }
    }
    for (const player of live) player.hand = player.hand.filter(card => !ranks.has(card.rank));
    const winners = live.filter(player => !player.hand.length);
    if (winners.length) this.settle('las_vegas', split(this.pot, winners));
  }

  private showdown(live: Player[]): void {
    const totals = live.map(player => player.hand.reduce((sum, card) => sum + card.rank, 0));
    const high = live.filter((_, i) => totals[i] === Math.max(...totals));
    const low = live.filter((_, i) => totals[i] === Math.min(...totals));
    const highHalf = Math.floor(this.pot / 2);
    const maxima = split(highHalf, high);
    const minima = split(this.pot - highHalf, low);
    const payouts = Object.fromEntries(live.map(player => [
      player.id, (maxima[player.id] ?? 0) + (minima[player.id] ?? 0),
    ]));
    this.settle('showdown', payouts);
  }

  private settle(reason: OfflineResult['reason'], payouts: Record<string, number>): void {
    this.result = { reason, payouts, pot: this.pot };
    for (const player of this.players) {
      player.chips += payouts[player.id] ?? 0;
      if (player.chips < ANTE) {
        player.eliminated = true;
        player.folded = true;
        player.hand = [];
      }
    }
    this.pot = 0;
    this.pending = [];
  }
}

function split(amount: number, players: Player[]): Record<string, number> {
  const base = Math.floor(amount / players.length);
  const remainder = amount % players.length;
  return Object.fromEntries(players.map(player => player.id).sort().map((id, i) => [
    id, base + (i < remainder ? 1 : 0),
  ]));
}

interface OfflineMove { action: OfflineAction; target?: number }

export interface OfflineMatchSnapshot {
  version: 1;
  seed: number;
  handNumber: number;
  balances: number[];
  actions: OfflineMove[];
}

/**
 * Persist the seed and accepted moves for the current hand only. Replaying a
 * checkpoint therefore takes no network calls or earlier hands.
 */
export class OfflineMatch {
  private handNumber = 1;
  private balances = [...STARTING_BALANCES];
  private actions: OfflineMove[] = [];
  private hand: OfflineHand;

  constructor(private readonly seed = Math.floor(Math.random() * 0x100000000)) {
    this.hand = this.openHand();
  }

  view() {
    const table = this.hand.view();
    return {
      ...table,
      handNumber: this.handNumber,
      gameOver: table.result !== null && table.players.filter(player => !player.eliminated).length <= 3,
    };
  }

  act(action: OfflineAction, target?: number): void {
    this.hand.act(action, target);
    this.actions.push({ action, target });
  }

  nextHand(): void {
    const table = this.view();
    if (!table.result || table.gameOver) throw new Error('Non puoi iniziare un’altra mano.');
    this.balances = table.players.map(player => player.chips);
    this.handNumber++;
    this.actions = [];
    this.hand = this.openHand();
  }

  snapshot(): OfflineMatchSnapshot {
    return {
      version: 1, seed: this.seed, handNumber: this.handNumber,
      balances: [...this.balances], actions: this.actions.map(move => ({ ...move })),
    };
  }

  static restore(input: unknown): OfflineMatch {
    const save = input as Partial<OfflineMatchSnapshot> | null;
    if (save?.version !== 1 || !isIntegerIn(save.seed, 0, 0xffffffff) ||
        !isIntegerIn(save.handNumber, 1, Number.MAX_SAFE_INTEGER) ||
        !Array.isArray(save.balances) || save.balances.length !== STARTING_BALANCES.length ||
        !save.balances.every(balance => isIntegerIn(balance, ANTE, 10000)) ||
        save.balances.reduce((total, balance) => total + balance, 0) !== 10000 ||
        !Array.isArray(save.actions) || save.actions.length > 2500) {
      throw new Error('Salvataggio offline non valido.');
    }

    const match = new OfflineMatch(save.seed);
    match.handNumber = save.handNumber;
    match.balances = [...save.balances];
    match.hand = match.openHand();
    for (const move of save.actions) {
      if (!move || !['check', 'fold', 'call', 'bet', 'raise'].includes(move.action) ||
          (move.target !== undefined && !isIntegerIn(move.target, 0, 10000))) {
        throw new Error('Salvataggio offline non valido.');
      }
      match.act(move.action, move.target);
    }
    return match;
  }

  private openHand(): OfflineHand {
    const random = seededRandom(this.seed ^ Math.imul(this.handNumber, 0x9e3779b9));
    return new OfflineHand(shuffledDeck(random), 'basic', {
      random,
      balances: this.balances,
      button: (this.handNumber - 1) % this.balances.length,
    });
  }
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

// Mulberry32: keep this generator stable for version 1 saves.
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}
