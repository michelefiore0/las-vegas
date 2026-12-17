import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { OfflineCard, OfflineMatch } from '../../core/offline/offline-hand';
import { CardDto, PlayerAction } from '../../core/models/game.models';
import { PlayingCardComponent } from '../../shared/components/playing-card/playing-card.component';

const SAVE_KEY = 'lv-offline-match-v1';

@Component({
  selector: 'lv-offline',
  imports: [IonContent, RouterLink, PlayingCardComponent],
  templateUrl: './offline.component.html',
  styleUrl: './offline.component.scss'
})
export class OfflineComponent {
  private game: OfflineMatch | null = null;
  readonly table = signal<ReturnType<OfflineMatch['view']> | null>(null);
  readonly error = signal('');
  readonly storageWarning = signal('');
  readonly resumed = signal(false);
  readonly wager = signal('');
  readonly wagerCents = computed(() => {
    const text = this.wager().trim();
    return /^\d+(?:[.,]\d{1,2})?$/.test(text)
      ? Math.round(Number(text.replace(',', '.')) * 100) : NaN;
  });
  readonly canWager = computed(() => {
    const legal = this.table()?.legal;
    const amount = this.wagerCents();
    return !!legal && amount >= legal.minTarget && amount <= legal.maxTarget;
  });
  readonly phases = { preflop: 'Prima delle carte comuni', flop: 'Flop', turn: 'Turn', river: 'River' };
  readonly reasons = { las_vegas: 'Las Vegas', uncontested: 'Vittoria senza confronto', showdown: 'Confronto finale' };
  private readonly euros = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });

  constructor() { this.load(); }

  money(cents: number): string { return this.euros.format(cents / 100); }

  cardDto(card: OfflineCard): CardDto {
    return { ...card, name: `${card.rank} di ${card.suit}` };
  }

  act(action: PlayerAction): void {
    if (!this.game) return;
    this.error.set('');
    try {
      this.game.act(action, action === 'bet' || action === 'raise' ? this.wagerCents() : undefined);
      this.update();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Mossa non disponibile.');
    }
  }

  nextHand(): void {
    if (!this.game) return;
    this.error.set('');
    try {
      this.game.nextHand();
      this.update();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Impossibile iniziare la prossima mano.');
    }
  }

  restart(): void {
    if (!confirm('Iniziare una nuova partita e sostituire quella offline salvata su questo dispositivo?')) return;
    this.start();
  }

  private start(): void {
    this.game = new OfflineMatch();
    this.error.set('');
    this.update();
  }

  private load(): void {
    let raw: string | null;
    try {
      raw = localStorage.getItem(SAVE_KEY);
    } catch {
      this.start();
      return;
    }
    if (raw === null) {
      this.start();
      return;
    }
    try {
      this.game = OfflineMatch.restore(JSON.parse(raw));
      this.table.set(this.game.view());
      this.resumed.set(true);
      this.resetWager();
    } catch {
      this.error.set('Il salvataggio offline è illeggibile o incompatibile. Per sostituirlo, inizia una nuova partita.');
    }
  }

  private update(): void {
    if (!this.game) return;
    this.table.set(this.game.view());
    this.resumed.set(false);
    this.resetWager();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.game.snapshot()));
      this.storageWarning.set('');
    } catch {
      this.storageWarning.set('Non riesco a salvare i progressi. Se chiudi la pagina, potresti perdere la partita o le ultime mosse.');
    }
  }

  private resetWager(): void {
    const legal = this.table()?.legal;
    this.wager.set(legal ? (legal.minTarget / 100).toFixed(2).replace('.', ',') : '');
  }
}
