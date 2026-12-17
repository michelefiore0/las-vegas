import { computed, signal } from '@angular/core';
import { GameStateDto, HandEventDto } from '../models/game.models';

/** Durata (ms) di ogni tipo di evento: abbastanza lenta da seguire le azioni CPU. */
const DELAYS: Record<HandEventDto['kind'], number> = {
  hand_start: 700,
  action: 950,
  reveal: 1150,
  match: 900,
  result: 500
};

/**
 * Riproduce in sequenza gli eventi pubblici della mano ricevuti dal backend.
 * Il backend esegue tutte le azioni CPU in un'unica richiesta: senza replay
 * l'interfaccia passerebbe direttamente allo stato finale, nascondendo puntate e rilanci.
 */
export class HandReplay {
  /** Ultimo evento mostrato (seq), per la mano corrente. */
  readonly cursor = signal(0);
  readonly running = signal(false);
  readonly events = signal<HandEventDto[]>([]);
  readonly current = computed(() => {
    const seq = this.cursor();
    return this.events().find(e => e.seq === seq) ?? null;
  });
  readonly shown = computed(() => this.events().filter(e => e.seq <= this.cursor()));

  private handNumber = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly onIdle: () => void,
    private readonly onStep?: (event: HandEventDto) => void,
    private readonly fast = () => false,
  ) {}

  /**
   * Aggiorna gli eventi a partire dal nuovo stato.
   * animate=false (es. ricaricamento pagina) mostra subito lo stato finale.
   */
  sync(state: GameStateDto, animate: boolean): void {
    const isNewHand = state.hand_number !== this.handNumber;
    this.handNumber = state.hand_number;
    this.events.set(state.events ?? []);
    if (isNewHand) this.cursor.set(0);
    const last = this.lastSeq();
    if (!animate || this.cursor() >= last) {
      this.finish();
      return;
    }
    if (!this.running()) {
      this.running.set(true);
      this.schedule(this.cursor() === 0 ? 150 : 250);
    }
  }

  skip(): void { this.finish(); }

  destroy(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }

  private step(): void {
    this.timer = null;
    const next = this.events().find(e => e.seq > this.cursor());
    if (!next) { this.finish(); return; }
    this.cursor.set(next.seq);
    this.onStep?.(next);
    if (next.seq >= this.lastSeq()) {
      // Lascia il tempo di vedere l'ultimo evento prima di sbloccare l'interfaccia.
      this.timer = setTimeout(() => this.finish(), this.duration(DELAYS[next.kind]));
      return;
    }
    this.schedule(DELAYS[next.kind]);
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.step(), this.duration(ms));
  }

  duration(ms: number): number { return this.fast() ? Math.round(ms * .6) : ms; }

  private finish(): void {
    this.destroy();
    this.cursor.set(this.lastSeq());
    const wasRunning = this.running();
    this.running.set(false);
    if (wasRunning || this.cursor() > 0) this.onIdle();
  }

  private lastSeq(): number {
    const list = this.events();
    return list.length ? list[list.length - 1].seq : 0;
  }
}
