import { Component, ElementRef, afterNextRender, computed, input, output, viewChild } from '@angular/core';
import { CardDto, GameStateDto, PlayerStateDto } from '../../../core/models/game.models';
import { PlayingCardComponent } from '../playing-card/playing-card.component';

interface ResultEntry { player:PlayerStateDto; cards:CardDto[]; total:number|null; payout:number; isHuman:boolean; }

/** Ritardi (ms) della sequenza scenica: titolo, poi carte girate una per volta, poi le vincite. */
const CARD_STEP = 220;
const SIDE_START = { high:450, low:1250 };

@Component({
  selector: 'lv-hand-result',
  standalone: true,
  imports: [PlayingCardComponent],
  templateUrl: './hand-result.component.html',
  styleUrl: './hand-result.component.scss',
  host: { '(document:keydown.escape)': 'closed.emit()' }
})
export class HandResultComponent {
  state = input.required<GameStateDto>();
  busy = input(false);
  next = output<void>();
  closed = output<void>();
  leave = output<void>();

  private readonly primary = viewChild<ElementRef<HTMLButtonElement>>('primary');

  constructor() {
    afterNextRender(() => this.primary()?.nativeElement.focus());
  }

  readonly result = computed(() => this.state().result!);
  readonly reason = computed(() => this.result().reason);
  readonly humanPayout = computed(() => this.result().payouts_cents['human'] ?? 0);

  readonly title = computed(() => ({ las_vegas:'LAS VEGAS!', showdown:'SHOWDOWN', uncontested:'PIATTO ASSEGNATO' })[this.reason()]);
  readonly subtitle = computed(() => {
    switch (this.reason()) {
      case 'las_vegas': return 'Tutte e tre le carte private abbinate: il piatto va interamente al vincitore.';
      case 'showdown': return 'Metà piatto al punteggio più alto, metà al più basso. Contano solo le carte rimaste in mano.';
      default: return 'Tutti gli altri giocatori hanno fatto fold: le carte restano coperte.';
    }
  });

  readonly highs = computed(() => this.entries(this.result().maxima));
  readonly lows = computed(() => this.entries(this.result().minima));
  readonly others = computed(() => {
    const r = this.result();
    const winners = new Set([...r.maxima, ...r.minima]);
    return this.entries(Object.keys(r.revealed_hands ?? {}).filter(id => !winners.has(id)));
  });
  readonly vegasWinners = computed(() => {
    const r = this.result();
    return Object.entries(r.payouts_cents).filter(([, v]) => v > 0)
      .map(([id]) => this.entry(id, r.matched_cards?.[id] ?? []));
  });

  readonly podium = computed(() => this.state().players
    .filter(p => !p.eliminated)
    .sort((a, b) => b.chips_cents - a.chips_cents)
    .slice(0, 3));

  readonly celebrate = computed(() => this.reason() === 'las_vegas' || this.humanPayout() > 0);
  /** Coriandoli deterministici: posizioni e colori fissi, nessun Math.random nel template. */
  readonly confetti = Array.from({ length: 32 }, (_, i) => ({
    x: (i * 37) % 100,
    delay: (i % 8) * 110,
    rot: (i * 47) % 360,
    color: ['#f5c542', '#e0702a', '#4a90d9', '#38a169', '#c2414b'][i % 5],
    dur: 1800 + (i % 5) * 260
  }));

  cardDelay(side: 'high' | 'low' | 'other', entryIndex: number, cardIndex: number): number {
    const base = side === 'other' ? SIDE_START.low + 700 : SIDE_START[side];
    return base + (entryIndex * 3 + cardIndex) * CARD_STEP;
  }
  /** Il punteggio compare quando l'ultima carta del giocatore è girata. */
  totalDelay(side: 'high' | 'low' | 'other', entryIndex: number, cards: number): number {
    return this.cardDelay(side, entryIndex, Math.max(0, cards - 1)) + 500;
  }

  money(cents: number): string {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  }

  private entries(ids: string[]): ResultEntry[] {
    const r = this.result();
    return ids.map(id => this.entry(id, r.revealed_hands?.[id] ?? []));
  }
  private entry(id: string, cards: CardDto[]): ResultEntry {
    const r = this.result();
    const player = this.state().players.find(p => p.id === id) ?? { id, name:id } as PlayerStateDto;
    return { player, cards, total: r.totals?.[id] ?? null, payout: r.payouts_cents[id] ?? 0, isHuman: id === 'human' };
  }
}
