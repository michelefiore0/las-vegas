import { Injectable, OnDestroy, signal } from '@angular/core';
import { HandEventDto } from '../../core/models/game.models';

const preference = 'lv-table-sound';

@Injectable({ providedIn: 'root' })
export class TableAudio implements OnDestroy {
  readonly ready = signal(false);
  private readonly session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  readonly enabled = signal(true);
  private mediaMode = false;
  private context?: AudioContext;
  private output?: GainNode;

  constructor() {
    try {
      const mode = localStorage.getItem(preference);
      this.enabled.set(mode !== 'off');
      this.mediaMode = mode === 'on';
    } catch { /* session only */ }
  }

  // L'avvio deve avvenire nel gesto dell'utente, prima della richiesta HTTP.
  unlock(): void {
    if (!this.enabled() || typeof AudioContext === 'undefined' || document.hidden) return;
    try {
      const state: string | undefined = this.context?.state;
      if (state === 'closed' || state === 'interrupted') this.disconnect();
      if (!this.context) {
        if (this.mediaMode) this.setPlayback(true);
        this.context = new AudioContext();
        this.output = this.context.createGain();
        this.output.connect(this.context.destination);
        this.context.onstatechange = () => this.syncStatus();
      }
      const ctx = this.context;
      this.syncStatus();
      if (ctx.state !== 'running') {
        void ctx.resume().then(() => this.syncStatus()).catch(() => this.syncStatus());
      }
      if (state !== 'running') {
        const source = ctx.createBufferSource();
        source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        source.connect(ctx.destination);
        source.start();
      }
    } catch { this.disconnect(); }
  }

  resumeIfActive(): void {
    if (this.context && !document.hidden) this.unlock();
  }

  private syncStatus(): void {
    this.ready.set(this.context?.state === 'running' && this.enabled());
  }

  private disconnect(): void {
    const ctx = this.context;
    this.context = undefined;
    this.output = undefined;
    this.ready.set(false);
    if (!ctx) return;
    ctx.onstatechange = null;
    if (ctx.state !== 'closed') void ctx.close().catch(() => {});
  }

  private setPlayback(active: boolean): void {
    try {
      if (this.session) this.session.type = active ? 'playback' : 'auto';
    } catch { /* La selezione della sessione è facoltativa. */ }
  }

  toggle(): void {
    this.enabled.update(value => !value);
    if (this.enabled()) this.preview();
    else {
      this.stop();
      try { localStorage.setItem(preference, 'off'); } catch { /* session only */ }
    }
  }

  preview(): void {
    if (!this.enabled()) return;
    this.mediaMode = true;
    try { localStorage.setItem(preference, 'on'); } catch { /* session only */ }
    this.setPlayback(true);
    if (!this.ready()) this.disconnect();
    this.unlock();
    const ctx = this.context, out = this.output;
    if (!ctx || !out) return;
    // Accoda subito i due toni anche se resume() è ancora in corso.
    for (const [i, hz] of [523, 784].entries()) {
      const t = ctx.currentTime + i * .16;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(.17, t + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, t + .36);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + .36);
    }
  }

  stop(): void {
    this.disconnect();
    this.setPlayback(false);
  }

  ngOnDestroy(): void { this.stop(); }

  play(event: HandEventDto): void {
    const ctx = this.context, out = this.output;
    if (!ctx || !out || !this.enabled() || ctx.state !== 'running' || document.hidden) return;
    const now = ctx.currentTime;
    const note = (hz: number, delay: number, duration: number, volume: number) => {
      const t = now + delay, osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(volume, t + .003);
      gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + duration);
    };
    if (event.kind === 'hand_start' || event.kind === 'reveal' || event.data.action === 'fold') {
      const count = event.kind === 'hand_start' ? 3 : event.data.cards?.length ?? 1;
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * .13), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * .32 * Math.sin(Math.PI * i / data.length);
      for (let i = 0; i < count; i++) {
        const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
        source.buffer = buffer;
        filter.type = 'bandpass';
        filter.frequency.value = 1800 + i * 350;
        source.connect(filter).connect(out);
        source.start(now + i * .12);
      }
    } else if (event.data.paid_cents) {
      for (const delay of [.31, .38, .44]) {
        note(950, delay, .085, .12);
        note(2480, delay, .05, .06);
      }
    } else if (event.data.action === 'check') {
      note(340, 0, .08, .11);
      note(340, .12, .08, .09);
    } else if (event.kind === 'match') {
      note(660, 0, .2, .055);
      note(880, .09, .2, .045);
    } else if (event.data.reason === 'las_vegas') {
      [523, 659, 784, 1047].forEach((hz, i) => note(hz, i * .09, .42, .07));
    }
  }
}
