import { Component, Injectable, signal } from '@angular/core';

type ColorMode = 'light' | 'dark';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ColorMode>(this.initialMode());

  constructor() {
    this.apply(this.mode());
  }

  toggle(): void {
    const next = this.mode() === 'light' ? 'dark' : 'light';
    this.mode.set(next);
    try { localStorage.setItem('lv-color-mode', next); } catch { /* Storage can be disabled. */ }
    this.apply(next);
  }

  private initialMode(): ColorMode {
    try {
      const saved = localStorage.getItem('lv-color-mode');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* Use the system preference when storage is unavailable. */ }
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  private apply(mode: ColorMode): void {
    document.documentElement.dataset['theme'] = mode;
    document.documentElement.style.colorScheme = mode;
  }
}

@Component({
  selector: 'lv-theme-toggle',
  standalone: true,
  template: `<button class="theme-toggle" type="button" (click)="theme.toggle()" [attr.aria-label]="theme.mode() === 'light' ? 'Attiva tema scuro' : 'Attiva tema chiaro'" [attr.title]="theme.mode() === 'light' ? 'Tema scuro' : 'Tema chiaro'"><span aria-hidden="true">{{ theme.mode() === 'light' ? '☾' : '☀' }}</span><span class="theme-label">{{ theme.mode() === 'light' ? 'SCURO' : 'CHIARO' }}</span></button>`,
  styles: [`
    :host { display:inline-flex; }
    .theme-toggle { min-height:42px; display:inline-flex; align-items:center; justify-content:center; gap:7px; padding:0 12px; border:1px solid var(--lv-border); border-radius:999px; background:var(--lv-panel); color:var(--lv-text); font:800 10px/1 var(--ion-font-family); letter-spacing:.08em; cursor:pointer; }
    .theme-toggle span:first-child { color:var(--lv-gold); font-size:17px; }
    @media(max-width:600px) { .theme-toggle { width:42px; min-width:42px; padding:0; } .theme-label { display:none; } }
  `]
})
export class ThemeToggleComponent {
  constructor(readonly theme: ThemeService) {}
}
