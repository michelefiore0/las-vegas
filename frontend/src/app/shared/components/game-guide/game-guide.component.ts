import { Component, output, signal } from '@angular/core';

interface GuideStep {
  eyebrow: string;
  title: string;
  body: string;
  icon: string;
}

@Component({
  selector: 'lv-game-guide',
  standalone: true,
  template: `
    <div class="guide-backdrop" (click)="close()" aria-hidden="true"></div>
    <section class="guide-card" role="dialog" aria-modal="true" aria-labelledby="guide-title" (keydown.escape)="close()">
      <header class="guide-header">
        <span class="guide-brand"><b>♠</b> LAS VEGAS <small>GUIDA AL TAVOLO</small></span>
        <button class="close-button" type="button" aria-label="Chiudi la guida" (click)="close()">×</button>
      </header>
      <div class="guide-progress" role="progressbar" [attr.aria-valuenow]="step() + 1" aria-valuemin="1" aria-valuemax="5" [attr.aria-label]="'Passaggio ' + (step() + 1) + ' di 5'"><span [style.width.%]="((step() + 1) / steps.length) * 100"></span></div>
      <div class="guide-content" aria-live="polite">
        <div class="guide-icon" aria-hidden="true">{{ current.icon }}</div>
        <p class="guide-eyebrow">{{ current.eyebrow }} <span>· {{ step() + 1 }} / {{ steps.length }}</span></p>
        <h2 id="guide-title">{{ current.title }}</h2>
        <p class="guide-body">{{ current.body }}</p>
      </div>
      <footer class="guide-footer">
        <button class="skip-button" type="button" (click)="close()">SALTA GUIDA</button>
        <div class="guide-navigation">
          @if (step() > 0) { <button class="back-button" type="button" (click)="previous()">INDIETRO</button> }
          <button class="next-button" type="button" (click)="next()">{{ step() === steps.length - 1 ? 'AL TAVOLO' : 'AVANTI' }} <span aria-hidden="true">→</span></button>
        </div>
      </footer>
    </section>
  `,
  styles: [`
    :host { position:fixed; inset:0; z-index:1000; display:grid; place-items:center; padding:24px; color:var(--lv-text); }
    .guide-backdrop { position:absolute; inset:0; background:#09130dcc; backdrop-filter:blur(7px); -webkit-backdrop-filter:blur(7px); animation:fade-in .2s ease-out both; }
    .guide-card { position:relative; width:min(100%,480px); overflow:hidden; border:1px solid var(--lv-border); border-radius:24px; background:var(--lv-panel); box-shadow:0 30px 90px #0006; animation:card-in .28s cubic-bezier(.2,.8,.2,1) both; }
    .guide-header { min-height:62px; display:flex; align-items:center; justify-content:space-between; padding:0 22px; border-bottom:1px solid var(--lv-border); }
    .guide-brand { display:flex; align-items:center; gap:8px; color:var(--lv-text); font-size:10px; font-weight:950; letter-spacing:.14em; }
    .guide-brand b { color:var(--lv-gold); font-size:18px; }
    .guide-brand small { margin-left:6px; color:var(--lv-muted); font-size:9px; font-weight:750; letter-spacing:.12em; }
    .close-button { width:38px; height:38px; border:0; border-radius:50%; background:var(--lv-surface); color:var(--lv-muted); font-size:25px; cursor:pointer; }
    .guide-progress { height:3px; background:var(--lv-soft); }
    .guide-progress span { display:block; height:100%; background:var(--lv-gold); transition:width .25s ease; }
    .guide-content { min-height:270px; padding:30px 30px 24px; }
    .guide-icon { width:54px; height:54px; display:grid; place-items:center; border-radius:17px; background:var(--lv-accent-soft); color:var(--lv-accent-strong); font-size:25px; }
    .guide-eyebrow { margin:22px 0 8px; color:var(--lv-accent-strong); font-size:10px; font-weight:900; letter-spacing:.14em; text-transform:uppercase; }
    .guide-eyebrow span { color:var(--lv-muted); }
    h2 { margin:0; color:var(--lv-text); font-size:clamp(23px,6vw,30px); line-height:1.15; letter-spacing:-.04em; }
    .guide-body { max-width:42ch; margin:12px 0 0; color:var(--lv-muted); font-size:15px; line-height:1.65; }
    .guide-footer { min-height:72px; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 22px; border-top:1px solid var(--lv-border); background:var(--lv-surface); }
    .skip-button,.back-button { min-height:42px; padding:0 11px; border:0; background:transparent; color:var(--lv-muted); font-size:10px; font-weight:850; letter-spacing:.08em; cursor:pointer; }
    .guide-navigation { display:flex; align-items:center; gap:7px; }
    .next-button { min-height:44px; padding:0 18px; border:0; border-radius:12px; background:var(--lv-accent); color:#fffdf5; font-size:11px; font-weight:900; letter-spacing:.08em; cursor:pointer; }
    .next-button span { margin-left:8px; font-size:15px; }
    button:focus-visible { outline:2px solid var(--lv-gold); outline-offset:3px; }
    @media(max-width:600px) {
      :host { align-items:end; padding:0; }
      .guide-backdrop { background:#09130db8; }
      .guide-card { width:100%; border-radius:24px 24px 0 0; padding-bottom:env(safe-area-inset-bottom); }
      .guide-header { min-height:58px; padding:0 18px; }
      .guide-content { min-height:250px; padding:26px 23px 24px; }
      .guide-body { font-size:15px; }
      .guide-footer { padding-right:18px; padding-left:18px; }
      .skip-button,.back-button { padding:0 5px; font-size:9px; }
      .next-button { padding:0 15px; }
    }
    @media(prefers-reduced-motion:reduce) { *,*::before,*::after { animation:none!important; transition:none!important; } }
    @keyframes fade-in { from { opacity:0; } to { opacity:1; } }
    @keyframes card-in { from { opacity:0; transform:translateY(12px) scale(.98); } to { opacity:1; transform:none; } }
  `]
})
export class GameGuideComponent {
  readonly closed = output<void>();
  readonly step = signal(0);
  readonly steps: GuideStep[] = [
    { eyebrow:'Benvenuto al tavolo', title:'Qui ogni carta cambia la partita.', body:'Osserva il tavolo, gestisci le fiches e scegli quando entrare nel piatto. Tutti iniziano con 25 € virtuali.', icon:'♠' },
    { eyebrow:'Gli avversari', title:'Leggi le mosse e le carte rimaste.', body:'Il saldo, il turno e il numero di carte degli avversari sono pubblici. Le loro carte private restano nascoste.', icon:'◉' },
    { eyebrow:'Il centro del tavolo', title:'Segui piatto e carte comuni.', body:'Le quattro carte comuni vengono rivelate in tre momenti: le prime due insieme, poi una alla volta. Le carte dello stesso valore si abbinano automaticamente.', icon:'✦' },
    { eyebrow:'La tua mano', title:'Le tue tre carte fanno la differenza.', body:'Quando esce una carta comune dello stesso valore, la carta privata viene giocata in automatico. Se giochi tutte e tre, fai Las Vegas e vinci il piatto.', icon:'▤' },
    { eyebrow:'Le tue azioni', title:'Decidi con un tocco.', body:'“Bussa” per restare senza puntare, “Vedi” per pareggiare o “Lascia” per uscire dalla mano. Con “Punta” e “Rilancia” scegli e confermi l’importo in fiches virtuali.', icon:'→' }
  ];
  get current(): GuideStep { return this.steps[this.step()]; }
  previous(): void { this.step.update(value => Math.max(0, value - 1)); }
  next(): void {
    if (this.step() === this.steps.length - 1) this.close();
    else this.step.update(value => value + 1);
  }
  close(): void { this.closed.emit(); }
}
