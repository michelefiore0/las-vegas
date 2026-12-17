import { TableAudio } from './table-audio';
import { CardSettings } from '../../shared/components/playing-card/card-settings.service';
import { Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonModal, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { GameApiService } from '../../core/services/game-api.service';
import { HandReplay } from '../../core/services/hand-replay';
import { CardDto, GameStateDto, HandEventDto, LegalActionsDto, PlayerAction } from '../../core/models/game.models';
import { PlayingCardComponent } from '../../shared/components/playing-card/playing-card.component';
import { PlayerSeatComponent, SeatBubble, SeatOutcome } from '../../shared/components/player-seat/player-seat.component';
import { HandResultComponent } from '../../shared/components/hand-result/hand-result.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { GameGuideComponent } from '../../shared/components/game-guide/game-guide.component';

interface FeedItem { seq:number; text:string; kind:string; }

/** Pausa prima di scoprire automaticamente le carte quando il giro di puntata è chiuso. */
const AUTO_ADVANCE_MS = 700;
const QUICK_RAISES = [20, 50, 100, 200];

@Component({
  selector: 'lv-table',
  host: {
    '(click)': 'audio.unlock()',
    '(keydown)': 'audio.unlock()',
    '(window:pageshow)': 'audio.resumeIfActive()',
    '(document:visibilitychange)': 'audio.resumeIfActive()'
  },
  standalone: true,
  imports: [IonContent, IonFooter, IonButton, IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonSpinner, RouterLink, PlayingCardComponent, PlayerSeatComponent, HandResultComponent, ThemeToggleComponent, GameGuideComponent],
  templateUrl: './table.component.html',
  styleUrl: './table.component.scss'
})
export class TableComponent {
  readonly api = inject(GameApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly gameId = this.route.snapshot.paramMap.get('gameId') ?? '';
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  readonly onlineGame = this.api.online()?.code === this.gameId;

  private readonly clock = signal(0);
  private readonly expiresAt = signal<number | null>(null);
  readonly turnSeconds = computed(() => {
    const end = this.expiresAt();
    return end === null ? null : Math.max(0, Math.ceil((end - this.clock()) / 1000));
  });
  readonly turnLabel = computed(() => {
    const id = this.state()?.current_player_id;
    return id === 'human' ? 'È il tuo turno' : 'Turno di ' + this.name(id ?? null);
  });
  readonly timedOutThisHand = computed(() => this.state()?.events.some(
    e => e.player_id === 'human' && e.data.timeout && e.data.action === 'fold'
  ));

  readonly state = signal<GameStateDto | null>(null);
  readonly loading = signal(true);
  readonly verified = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly cardSettings = inject(CardSettings);
  readonly infoOpen = signal(false);
  readonly guideOpen = signal(false);
  readonly resultOpen = signal(false);
  private dismissedResultHand = 0;

  readonly audio = inject(TableAudio);
  private readonly root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private frame = 0;
  private motions: Animation[] = [];
  readonly fastReplay = signal(this.readFastReplay());
  readonly replay = new HandReplay(() => this.onReplayIdle(), event => this.present(event), this.fastReplay);

  private readFastReplay(): boolean {
    try { return localStorage.getItem('lv-fast-replay') === 'yes'; }
    catch { return false; }
  }

  setFastReplay(enabled: boolean): void {
    this.fastReplay.set(enabled);
    try { localStorage.setItem('lv-fast-replay', enabled ? 'yes' : 'no'); }
    catch { /* The preference still applies to this table. */ }
  }

  private stopMotion(): void {
    cancelAnimationFrame(this.frame);
    this.motions.forEach(animation => animation.cancel());
    this.motions = [];
  }

  private present(event: HandEventDto): void {
    this.stopMotion();
    if (this.guideOpen() || document.hidden) return;
    this.audio.play(event);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.frame = requestAnimationFrame(() => {
      const pot = this.root.querySelector('.chip-stack');
      if (!pot || !pot.animate) return;
      const delta = (from: Element, to: Element) => {
        const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
        return `translate(${a.left - b.left + (a.width - b.width)/2}px,${a.top - b.top + (a.height - b.height)/2}px)`;
      };
      if (event.kind === 'hand_start') {
        const deck = this.root.querySelector('.deck');
        if (!deck) return;
        this.root.querySelectorAll('.my-card').forEach((card, i) => {
          this.motions.push(card.animate([
            { transform: delta(deck, card) + ' rotate(-22deg) scale(.3)', opacity: 0 },
            { opacity: 1, offset: .22 },
            { transform: 'none', opacity: 1 }
          ], { duration: this.replay.duration(390), delay: this.replay.duration(i * 120), easing: 'ease-out', fill: 'backwards' }));
        });
      } else if (event.data.paid_cents) {
        const seat = Array.from(this.root.querySelectorAll('[data-seat]'))
          .find(el => el.getAttribute('data-seat') === event.player_id);
        if (!seat) return;
        const origin = delta(seat, pot);
        pot.querySelectorAll('.flying-chip').forEach((chip, i) => {
          this.motions.push(chip.animate([
            { transform: origin + ' rotate(-120deg)', opacity: 1 },
            { transform: 'none', opacity: 1 }
          ], { duration: this.replay.duration(340), delay: this.replay.duration(i * 60), easing: 'ease-in-out' }));
        });
      }
    });
  }
  readonly locked = computed(() => !this.verified() || this.busy() || this.replay.running() || (this.onlineGame && !!this.error()));

  // ---------- Stato visualizzato (finale, oppure fotografia dell'evento in riproduzione) ----------
  readonly snapshot = computed(() => {
    if (!this.replay.running()) return null;
    return this.replay.current()?.table ?? this.replay.events()[0]?.table ?? null;
  });
  readonly potCents = computed(() => this.snapshot()?.pot_cents ?? this.state()?.pot_cents ?? 0);
  readonly board = computed(() => {
    const board = this.state()?.board ?? [];
    const count = this.snapshot()?.board_count;
    return count === undefined ? board : board.slice(0, count);
  });
  readonly activePlayerId = computed(() => {
    if (this.replay.running()) {
      const event = this.replay.current();
      return event?.kind === 'action' ? event.player_id : null;
    }
    return this.state()?.current_player_id ?? null;
  });

  readonly human = computed(() => this.state()?.players.find(player => player.id === 'human'));
  readonly wagerOpen = signal(false);
  readonly allOpponents = computed(() => this.state()?.players.filter(player => player.id !== 'human') ?? []);
  readonly opponents = computed(() => this.allOpponents().filter(player =>
    !player.eliminated && !(this.snapshot()?.folded.includes(player.id) ?? player.folded)
  ));
  readonly outCount = computed(() => this.allOpponents().length - this.opponents().length);
  readonly isYourTurn = computed(() => !this.replay.running() && this.state()?.current_player_id === 'human');

  /** Mano umana durante il replay: le carte abbinate restano visibili finché il loro evento non è mostrato. */
  readonly humanHand = computed<Array<{ card:CardDto; matching:boolean }>>(() => {
    const finalHand = (this.human()?.hand ?? []).map(card => ({ card, matching:false }));
    if (!this.replay.running()) return finalHand;
    const cursor = this.replay.cursor();
    const pending = this.replay.events()
      .filter(e => e.kind === 'match' && e.player_id === 'human' && e.seq >= cursor)
      .flatMap(e => (e.data.cards ?? []).map(card => ({ card, matching: e.seq === cursor })));
    return [...pending, ...finalHand];
  });
  readonly humanChips = computed(() => this.snapshot()?.chips_cents['human'] ?? this.human()?.chips_cents ?? 0);

  /** Ultima azione di ciascun giocatore nel giro corrente (azzerata a ogni carta comune scoperta). */
  readonly bubbles = computed(() => {
    const map = new Map<string, SeatBubble>();
    for (const e of this.replay.shown()) {
      if (e.kind === 'hand_start' || e.kind === 'reveal') map.clear();
      else if (e.kind === 'action' && e.player_id) map.set(e.player_id, { text: this.actionLabel(e), kind: e.data.action!, key: e.seq });
      else if (e.kind === 'match' && e.player_id) map.set(e.player_id, { text: `ABBINA ${e.data.cards?.map(c => c.rank).join(' + ')}`, kind: 'match', key: e.seq });
    }
    return map;
  });

  readonly feed = computed<FeedItem[]>(() => {
    const items: FeedItem[] = [];
    const events = this.verified() ? this.replay.shown() : (this.state()?.events ?? []);
    for (const e of events) items.push({ seq: e.seq, text: this.describe(e), kind: e.data.action ?? e.kind });
    return items.slice(-6).reverse();
  });

  readonly outcomes = computed(() => {
    const map = new Map<string, SeatOutcome>();
    const result = this.state()?.result;
    if (!result || this.replay.running()) return map;
    for (const [id, payout] of Object.entries(result.payouts_cents)) {
      if (payout <= 0) continue;
      if (result.reason === 'las_vegas') map.set(id, 'vegas');
      else if (result.reason === 'uncontested') map.set(id, 'uncontested');
      else {
        const high = result.maxima.includes(id), low = result.minima.includes(id);
        map.set(id, high && low ? 'both' : high ? 'high' : 'low');
      }
    }
    return map;
  });

  // ---------- Puntate ----------
  /** Incremento scelto rispetto alla puntata corrente: da 0,20 € a 2,00 € per singola azione. */
  readonly historyOpen = signal(false);
  readonly amountDraft = signal<string | null>(null);
  readonly canWager = computed(() => this.can('can_bet') || this.can('can_raise'));
  readonly raiseBy = signal(20);
  readonly legal = computed<LegalActionsDto | null>(() => this.isYourTurn() ? this.state()?.betting?.legal_actions ?? null : null);
  readonly isOpeningBet = computed(() => (this.legal()?.current_bet_cents ?? this.state()?.betting?.current_bet_cents ?? 0) === 0);
  readonly minIncrement = computed(() => { const l = this.legal(); return l ? l.min_raise_to_cents - l.current_bet_cents : 20; });
  readonly maxIncrement = computed(() => { const l = this.legal(); return l ? Math.max(0, l.max_raise_to_cents - l.current_bet_cents) : 200; });
  readonly increment = computed(() => Math.min(this.maxIncrement(), Math.max(this.minIncrement(), this.raiseBy())));
  readonly targetCents = computed(() => (this.legal()?.current_bet_cents ?? 0) + this.increment());
  readonly addNowCents = computed(() => this.targetCents() - (this.legal()?.own_contribution_cents ?? 0));
  readonly quickRaises = computed(() => {
    const max = this.maxIncrement();
    const options = QUICK_RAISES.filter(v => v >= this.minIncrement() && v <= max);
    return options.includes(max) || max < this.minIncrement() ? options : [...options, max];
  });

  constructor() {
    this.destroyRef.onDestroy(() => { this.replay.destroy(); this.clearAuto(); this.stopMotion(); if(this.pollTimer) clearInterval(this.pollTimer); });
    if (this.onlineGame) {
      this.pollTimer = setInterval(() => this.pollOnline(), 2000);
      const ticker = setInterval(() => this.clock.set(performance.now()), 250);
      this.destroyRef.onDestroy(() => clearInterval(ticker));
    }
    if (!this.gameId) {
      this.error.set('Identificativo partita mancante.');
      this.loading.set(false);
      return;
    }
    const saved = this.api.saved();
    if (!this.onlineGame && saved?.id === this.gameId && saved.state.hand_number > 0) {
      // Display the snapshot without starting replay or auto-advance.
      this.state.set(saved.state);
    }
    this.verifyGame();
  }

  retryGame(): void {
    if (!this.gameId || this.loading() || this.busy() || this.verified()) return;
    this.verifyGame();
  }

  private verifyGame(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.getGame(this.gameId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: state => {
        if (state.hand_number === 0 && !state.game_over) this.beginFirstHand();
        else {
          this.verified.set(true);
          this.apply(state, false);
          this.loading.set(false);
          this.openGuideOnFirstVisit();
        }
      },
      error: error => { this.error.set(error.message || 'Impossibile caricare la partita.'); this.loading.set(false); }
    });
  }

  private pollOnline():void {
    if(this.busy() || this.loading() || this.polling) return;
    this.polling = true;
    this.api.getGame(this.gameId).subscribe({
      next:state=>{
        this.polling = false;
        this.error.set('');
        const wasVerified = this.verified();
        if (state.hand_number > 0 || state.game_over) this.verified.set(true);
        if(!wasVerified || (state.revision ?? 0) > (this.state()?.revision ?? -1)) this.apply(state);
        else if (state.turn_deadline !== this.state()?.turn_deadline) this.apply(state, false);
        if(state.hand_number === 0 && !this.busy()) this.beginFirstHand();
      },
      error:error=>{
        this.polling = false;
        if(error.message?.startsWith('La sala non è più disponibile')) {
          if(this.pollTimer) clearInterval(this.pollTimer);
          this.clearAuto();
          this.replay.destroy();
          this.state.set(null);
        }
        this.error.set(error.message || 'Connessione non disponibile.');
      }
    });
  }

  private beginFirstHand(): void {
    this.busy.set(true);
    this.api.startHand(this.gameId).subscribe({
      next: state => { this.verified.set(true); this.apply(state); this.loading.set(false); this.busy.set(false); this.openGuideOnFirstVisit(); },
      error: error => { this.error.set(error.message || 'Impossibile iniziare la mano.'); this.loading.set(false); this.busy.set(false); }
    });
  }

  private apply(state: GameStateDto, animate = true): void {
    if(this.onlineGame && (state.revision ?? 0) < (this.state()?.revision ?? 0)) return;
    if (this.state()?.hand_number !== state.hand_number) this.historyOpen.set(false);
    this.clearAuto();
    if (!state.result) this.resultOpen.set(false);
    this.state.set(state);
    const now = performance.now();
    this.clock.set(now);
    this.expiresAt.set(this.onlineGame && state.turn_deadline != null && state.server_now != null
      ? now + 1000 * (state.turn_deadline - state.server_now) : null);
    if (state.current_player_id !== 'human' || state.result) this.wagerOpen.set(false);
    this.replay.sync(state, animate && !(this.onlineGame && state.current_player_id === 'human'));

  }

  private openGuideOnFirstVisit(): void {
    if (this.onlineGame) return;
    try {
      if (localStorage.getItem('lv-table-guide-seen') !== 'yes') this.guideOpen.set(true);
    } catch { this.guideOpen.set(true); }
  }
  closeGuide(): void {
    this.guideOpen.set(false);
    try { localStorage.setItem('lv-table-guide-seen', 'yes'); } catch { /* Reopen from the table header. */ }
  }

  /** Fine replay: apre il risultato o, se nessuno deve agire, scopre le carte successive. */
  private onReplayIdle(): void {
    this.stopMotion();
    const state = this.state();
    if (!state || !this.verified()) return;
    if (state.result) {
      if (this.dismissedResultHand !== state.hand_number) this.resultOpen.set(true);
      return;
    }
    if (state.betting_closed && !this.error()) {
      this.autoTimer = setTimeout(() => this.nextStage(), AUTO_ADVANCE_MS);
    }
  }
  private clearAuto(): void { if (this.autoTimer) clearTimeout(this.autoTimer); this.autoTimer = null; }

  can(key: 'can_check' | 'can_call' | 'can_fold' | 'can_bet' | 'can_raise' | 'max_raise_to_cents'): boolean {
    const legal = this.legal();
    return !!legal && Boolean(legal[key]);
  }
  money(cents: number): string {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  }
  stageLabel(game: GameStateDto): string {
    if (game.result && !this.replay.running()) return 'MANO CONCLUSA';
    return ({ 0: 'PRIMO GIRO DI PUNTATE', 2: 'PRIME DUE CARTE', 3: 'TERZA CARTA', 4: 'QUARTA CARTA' } as Record<number, string>)[this.board().length] ?? '';
  }
  emptyBoard(count: number): number[] { return Array.from({ length: Math.max(0, 4 - count) }, (_, index) => index); }

  openWager(): void {
    if (this.locked() || !this.canWager()) return;
    this.amountDraft.set(null);
    this.raiseBy.set(this.minIncrement());
    this.wagerOpen.set(true);
  }

  confirmWager(): void {
    if (!this.wagerOpen() || this.locked() || !this.canWager()) return;
    this.wagerOpen.set(false);
    this.act(this.isOpeningBet() ? 'bet' : 'raise');
  }

  setRaise(cents: number): void { this.raiseBy.set(cents); }
  adjustBet(delta: number): void {
    this.raiseBy.set(Math.min(this.maxIncrement(), Math.max(this.minIncrement(), this.increment() + delta)));
  }
  onBetInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.replace(',', '.');
    if (!/^\d*(?:\.\d{0,2})?$/.test(raw)) {
      input.value = this.amountDraft() ?? this.euroInput(this.increment());
      return;
    }
    this.amountDraft.set(input.value);
    const value = Number(raw);
    if (raw && Number.isFinite(value)) this.raiseBy.set(Math.round(value * 100));
  }
  /** Allinea il campo al valore effettivo dopo il limite 0,20–2,00 € (il binding non lo riscrive se invariato). */
  onBetBlur(event: Event): void {
    this.amountDraft.set(null);
    this.raiseBy.set(this.increment());
    (event.target as HTMLInputElement).value = this.euroInput(this.increment());
  }
  euroInput(cents: number): string { return (cents / 100).toFixed(2).replace('.', ','); }

  act(action: PlayerAction): void {
    if (this.busy()) return;
    if (this.replay.running() || !this.verified()) return;
    this.error.set(''); this.busy.set(true);
    const amount = this.targetCents();
    this.api.submitAction(this.gameId, { action, ...(['bet', 'raise'].includes(action) ? { amount_cents: amount } : {}) }).subscribe({
      next: state => { this.apply(state); this.busy.set(false); },
      error: error => { this.error.set(error.message || 'Azione non valida.'); this.busy.set(false); }
    });
  }
  nextStage(): void {
    if (this.busy() || !this.verified()) return;
    this.clearAuto();
    this.busy.set(true);
    this.api.nextStage(this.gameId).subscribe({
      next: state => { this.apply(state); this.busy.set(false); },
      error: error => { this.error.set(error.message || 'Impossibile avanzare.'); this.busy.set(false); }
    });
  }
  startNextHand(): void {
    if (this.busy() || !this.verified()) return;
    this.busy.set(true);
    this.api.startHand(this.gameId).subscribe({
      next: state => { this.apply(state); this.busy.set(false); },
      error: error => { this.error.set(error.message || 'Impossibile iniziare una nuova mano.'); this.busy.set(false); }
    });
  }
  closeResult(): void {
    this.dismissedResultHand = this.state()?.hand_number ?? 0;
    this.resultOpen.set(false);
  }
  reopenResult(): void { this.resultOpen.set(true); }
  ionViewDidLeave(): void {
    this.audio.stop();
  }

  leave(): void {
    const navigateHome = () => {
      this.clearAuto();
      this.replay.destroy();
      void this.router.navigate(['/'], { replaceUrl: true });
    };
    if(this.onlineGame && this.error().startsWith('La sala non è più disponibile')) {
      this.api.leaveRoom().subscribe({
        next: navigateHome,
        error: error => this.error.set(error.message || 'Impossibile uscire dalla sala.')
      });
    } else navigateHome();
  }

  // ---------- Testi della cronaca ----------
  private name(id: string | null): string {
    return this.state()?.players.find(p => p.id === id)?.name ?? id ?? '';
  }
  cardName(card: CardDto): string {
    const rank = ({ 1: 'Asso', 8: 'Fante', 9: 'Cavallo', 10: 'Re' } as Record<number, string>)[card.rank] ?? String(card.rank);
    return `${rank} di ${card.suit}`;
  }
  private actionLabel(e: HandEventDto): string {
    const d = e.data;
    switch (d.action) {
      case 'check': return 'BUSSA';
      case 'fold': return 'LASCIA';
      case 'call': return `VEDE ${this.money(d.paid_cents ?? 0)}`;
      case 'bet': return `PUNTA ${this.money(d.total_cents ?? 0)}`;
      case 'raise': return `RILANCIA A ${this.money(d.total_cents ?? 0)}`;
      default: return '';
    }
  }
  private describe(e: HandEventDto): string {
    const who = e.player_id === 'human' ? 'Tu' : this.name(e.player_id);
    const d = e.data;
    switch (e.kind) {
      case 'hand_start': return `Nuova mano: ante ${this.money(d.ante_cents ?? 20)} a testa, 3 carte a ciascuno.`;
      case 'reveal': return `${(d.cards?.length ?? 0) > 1 ? 'Scoperte' : 'Scoperta'}: ${(d.cards ?? []).map(c => this.cardName(c)).join(', ')}.`;
      case 'match': return `${who} ${e.player_id === 'human' ? 'abbini' : 'abbina'} ${(d.cards ?? []).map(c => this.cardName(c)).join(' e ')}.`;
      case 'result': return d.reason === 'las_vegas' ? 'LAS VEGAS! Piatto assegnato.' : d.reason === 'showdown' ? 'Showdown: si contano le carte rimaste.' : 'Tutti gli altri hanno passato: piatto assegnato.';
      case 'action': {
        const human = e.player_id === 'human';
        switch (d.action) {
          case 'check': return `${who} ${human ? 'bussi' : 'bussa'}.`;
          case 'fold': return d.timeout ? `Tempo scaduto. ${who} ${human ? 'lasci' : 'lascia'} questa mano.` : `${who} ${human ? 'lasci' : 'lascia'} la mano.`;
          case 'call': return `${who} ${human ? 'vedi' : 'vede'} con ${this.money(d.paid_cents ?? 0)}.`;
          case 'bet': return `${who} ${human ? 'punti' : 'punta'} ${this.money(d.total_cents ?? 0)}.`;
          case 'raise': return `${who} ${human ? 'rilanci' : 'rilancia'} a ${this.money(d.total_cents ?? 0)}.`;
        }
      }
    }
    return '';
  }
}
