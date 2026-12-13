import { Component, input } from '@angular/core';
import { Suit } from '../../../core/models/game.models';

/**
 * Semi del mazzo napoletano disegnati in SVG (coppe, denari, spade, bastoni),
 * con i colori tradizionali: oro e rosso per coppe e denari, azzurro per le spade,
 * verde e marrone per i bastoni.
 */
@Component({
  selector: 'lv-suit-icon',
  standalone: true,
  template: `
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      @switch (suit()) {
        @case ('coppe') {
          <rect x="7" y="4.5" width="26" height="3.4" rx="1.7" fill="#b8323b"/>
          <path d="M8.5 7.5H31.5C31.5 17 26.5 22.5 20 22.5S8.5 17 8.5 7.5Z" fill="#f5b528" stroke="#452717" stroke-width="1.1"/>
          <path d="M9 10Q1 6 6 15L14 20M31 10Q39 6 34 15L26 20" fill="none" stroke="#57321b" stroke-width="1.7"/>
          <path d="M10 12Q20 15 30 12L28 16Q20 19 12 16Z" fill="#c33821"/>
          <path d="M20 11L24 15L20 19L16 15Z" fill="#246593" stroke="#402a15"/>
          <path d="M12 10.5C12.6 15 15.4 18.6 19 19.4" fill="none" stroke="#fff3c4" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>
          <rect x="18" y="22" width="4" height="7.5" fill="#f5b528" stroke="#452717" stroke-width=".9"/>
          <ellipse cx="20" cy="25.5" rx="3.8" ry="1.9" fill="#b8323b"/>
          <path d="M10.5 35C10.5 31 14.5 29.3 20 29.3S29.5 31 29.5 35Z" fill="#f5b528" stroke="#452717" stroke-width="1.1"/>
        }
        @case ('denari') {
          <circle cx="20" cy="20" r="18" fill="#ffbf24" stroke="#432716" stroke-width="1.6"/>
          <circle cx="20" cy="20" r="13" fill="#fff1ae" stroke="#472722" stroke-width="1.3"/>
          @for (a of petals; track a) {
            <circle cx="20" cy="4.5" r="1.2" fill="#38241b" [attr.transform]="'rotate(' + a + ' 20 20)'"/>
            <ellipse cx="20" cy="12" rx="2.6" ry="4.4" fill="#c42419" stroke="#50271c" stroke-width=".7" [attr.transform]="'rotate(' + a + ' 20 20)'"/>
          }
          <circle cx="20" cy="20" r="3.4" fill="#173955" stroke="#fff3c4" stroke-width="1"/>
        }
        @case ('spade') {
          <path d="M20 1.8L23.2 8V26H16.8V8Z" fill="#59aadd" stroke="#173955" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M20 6V24.5" stroke="#173955" stroke-width=".9"/>
          <rect x="9.5" y="25.6" width="21" height="3.4" rx="1.7" fill="#f5b528" stroke="#452717" stroke-width=".9"/>
          <rect x="17.9" y="29" width="4.2" height="6.2" fill="#b8323b"/>
          <circle cx="20" cy="36.6" r="2.6" fill="#f5b528" stroke="#452717" stroke-width=".9"/>
        }
        @case ('bastoni') {
          <path d="M12 6Q14 0 23 2L28 6L25 16L28 18L24 21L22 32L24 36Q20 40 16 36L17 30L15 19L11 17L14 14Z" fill="#528337" stroke="#352216" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M16 6Q20 15 19 31M23 7L21 23" stroke="#a7c96a" stroke-width="1.1" stroke-linecap="round" opacity=".8"/>
          <ellipse cx="15.2" cy="12.5" rx="2.4" ry="1.5" fill="#9b5a2a" stroke="#5e3414" stroke-width=".7"/>
          <ellipse cx="24.6" cy="19.5" rx="2.4" ry="1.5" fill="#9b5a2a" stroke="#5e3414" stroke-width=".7"/>
          <ellipse cx="15.8" cy="26.5" rx="2.2" ry="1.4" fill="#9b5a2a" stroke="#5e3414" stroke-width=".7"/>
          <rect x="16.6" y="30.2" width="6.8" height="2.2" rx="1" fill="#b8323b"/>
        }
      }
    </svg>
  `,
  styles: [':host { display:block; width:100%; height:100%; } svg { display:block; width:100%; height:100%; overflow:visible; }']
})
export class SuitIconComponent {
  suit = input.required<Suit>();
  readonly petals = [0, 45, 90, 135, 180, 225, 270, 315];
}
