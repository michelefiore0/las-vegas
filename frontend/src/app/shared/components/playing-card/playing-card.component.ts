import { Component, computed, inject, input, signal } from '@angular/core';
import { CardDto, Suit } from '../../../core/models/game.models';
import { CardSettings } from './card-settings.service';
import { SuitIconComponent } from './suit-icon.component';

interface Pip { x:number; y:number; }

/** Disposizione dei semi sulle carte numerali, in percentuale dell'area centrale. */
const PIP_LAYOUTS: Record<number, Pip[]> = {
  1: [{ x:50, y:50 }],
  2: [{ x:50, y:22 }, { x:50, y:78 }],
  3: [{ x:50, y:18 }, { x:50, y:50 }, { x:50, y:82 }],
  4: [{ x:28, y:22 }, { x:72, y:22 }, { x:28, y:78 }, { x:72, y:78 }],
  5: [{ x:28, y:20 }, { x:72, y:20 }, { x:50, y:50 }, { x:28, y:80 }, { x:72, y:80 }],
  6: [{ x:28, y:18 }, { x:72, y:18 }, { x:28, y:50 }, { x:72, y:50 }, { x:28, y:82 }, { x:72, y:82 }],
  7: [{ x:28, y:16 }, { x:72, y:16 }, { x:50, y:33 }, { x:28, y:50 }, { x:72, y:50 }, { x:28, y:84 }, { x:72, y:84 }]
};

const FIGURES: Record<number, string> = { 8:'Fante', 9:'Cavallo', 10:'Re' };

const SUIT_LABELS: Record<Suit, string> = { coppe:'Coppe', denari:'Denari', spade:'Spade', bastoni:'Bastoni' };

@Component({
  selector: 'lv-playing-card',
  standalone: true,
  imports: [SuitIconComponent],
  templateUrl: './playing-card.component.html',
  styleUrl: './playing-card.component.scss'
})
export class PlayingCardComponent {
  card = input<CardDto | null>(null);
  size = input<'mini' | 'small' | 'regular' | 'large'>('regular');
  /** Mostra il dorso; con `flip` la carta si gira mostrando il fronte dopo `delayMs`. */
  faceDown = input(false);
  flip = input(false);
  delayMs = input(0);
  highlight = input<'none' | 'high' | 'low' | 'vegas' | 'match'>('none');

  readonly settings = inject(CardSettings);
  readonly failedImage = signal('');
  readonly image = computed(() => 'cards/' + this.suit() + '-' + this.rank() + '.webp');
  readonly rank = computed(() => this.card()?.rank ?? 0);
  readonly suit = computed<Suit>(() => this.card()?.suit ?? 'coppe');
  readonly figure = computed(() => FIGURES[this.rank()] ?? null);
  readonly pips = computed(() => PIP_LAYOUTS[this.rank()] ?? []);
  readonly isAce = computed(() => this.rank() === 1);
  readonly label = computed(() => {
    const card = this.card();
    if (!card) return 'Carta coperta';
    const name = this.figure() ?? (this.isAce() ? 'Asso' : String(card.rank));
    return `${name} di ${SUIT_LABELS[card.suit]}, valore ${card.rank}`;
  });
}
