import { Component, computed, input } from '@angular/core';
import { PlayerStateDto } from '../../../core/models/game.models';
import { PlayingCardComponent } from '../playing-card/playing-card.component';

export interface SeatBubble { text:string; kind:'bet' | 'raise' | 'call' | 'check' | 'fold' | 'match'; key:number; }
export type SeatOutcome = 'high' | 'low' | 'both' | 'vegas' | 'uncontested' | null;

@Component({
  selector: 'lv-player-seat',
  standalone: true,
  imports: [PlayingCardComponent],
  templateUrl: './player-seat.component.html',
  styleUrl: './player-seat.component.scss'
})
export class PlayerSeatComponent {
  player = input.required<PlayerStateDto>();
  active = input(false);
  /** Valori mostrati durante il replay; se assenti si usa lo stato finale. */
  chipsCents = input<number | null>(null);
  cardsCount = input<number | null>(null);
  folded = input<boolean | null>(null);
  bubble = input<SeatBubble | null>(null);
  isButton = input(false);
  outcome = input<SeatOutcome>(null);
  payoutCents = input(0);

  readonly isFolded = computed(() => this.folded() ?? this.player().folded);
  readonly backs = computed(() => Array.from({ length: this.cardsCount() ?? this.player().cards_count }, (_, i) => i));

  money(cents: number): string {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  }
  status(): string {
    if (this.player().eliminated) return 'FUORI';
    if (this.isFolded()) return 'HA LASCIATO';
    return this.active() ? 'TURNO' : 'ATTIVO';
  }
  outcomeLabel(): string {
    switch (this.outcome()) {
      case 'high': return 'PIÙ ALTO';
      case 'low': return 'PIÙ BASSO';
      case 'both': return 'ALTO E BASSO';
      case 'vegas': return 'LAS VEGAS';
      case 'uncontested': return 'VINCE';
      default: return '';
    }
  }
}
