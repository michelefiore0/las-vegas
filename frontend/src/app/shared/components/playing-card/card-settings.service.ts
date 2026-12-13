import { Injectable, signal } from '@angular/core';

const key = 'lv-card-numbers';

@Injectable({ providedIn: 'root' })
export class CardSettings {
  readonly numbers = signal(false);

  constructor() {
    try { this.numbers.set(localStorage.getItem(key) === 'true'); }
    catch { /* Il mazzo classico funziona anche senza memoria locale. */ }
  }

  toggleNumbers(): void {
    this.numbers.update(value => !value);
    try { localStorage.setItem(key, String(this.numbers())); }
    catch { /* La scelta resta valida per la sessione. */ }
  }
}
