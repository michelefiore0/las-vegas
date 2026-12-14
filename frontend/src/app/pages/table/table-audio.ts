import { signal } from '@angular/core';
import { HandEventDto } from '../../core/models/game.models';

const preference = 'lv-table-sound';

export class TableAudio {
  readonly enabled = signal(true);
  private context?: AudioContext;
  private output?: GainNode;

  constructor() {
    try { this.enabled.set(localStorage.getItem(preference) !== 'off'); } catch { /* session only */ }
  }

  // Safari richiede un gesto esplicito prima di avviare l'audio.
  unlock(): void {
    if (!this.enabled() || typeof AudioContext === 'undefined') return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.output = this.context.createGain();
        this.output.connect(this.context.destination);
      }
      if (this.context.state !== 'running') void this.context.resume().catch(() => {});
    } catch { /* Il tavolo funziona anche senza Web Audio. */ }
  }

  toggle(): void {
    this.enabled.update(value => !value);
    this.unlock();
    if (this.output) this.output.gain.value = this.enabled() ? 1 : 0;
    try { localStorage.setItem(preference, this.enabled() ? 'on' : 'off'); } catch { /* session only */ }
  }

  destroy(): void {
    if (this.context) void this.context.close().catch(() => {});
  }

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
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * .14 * Math.sin(Math.PI * i / data.length);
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
        note(950, delay, .054, .055);
        note(2480, delay, .03, .025);
      }
    } else if (event.data.action === 'check') {
      note(190, 0, .08, .11);
      note(190, .12, .08, .09);
    } else if (event.kind === 'match') {
      note(660, 0, .2, .055);
      note(880, .09, .2, .045);
    } else if (event.data.reason === 'las_vegas') {
      [523, 659, 784, 1047].forEach((hz, i) => note(hz, i * .09, .42, .07));
    }
  }
}
