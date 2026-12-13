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
          <path d="M8.5 7.5H31.5C31.5 17 26.5 22.5 20 22.5S8.5 17 8.5 7.5Z" fill="#e0a526" stroke="#7a4a10" stroke-width="1.1"/>
          <path d="M12 10.5C12.6 15 15.4 18.6 19 19.4" fill="none" stroke="#fff3c4" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>
          <rect x="18" y="22" width="4" height="7.5" fill="#e0a526" stroke="#7a4a10" stroke-width=".9"/>
          <ellipse cx="20" cy="25.5" rx="3.8" ry="1.9" fill="#b8323b"/>
          <path d="M10.5 35C10.5 31 14.5 29.3 20 29.3S29.5 31 29.5 35Z" fill="#e0a526" stroke="#7a4a10" stroke-width="1.1"/>
        }
        @case ('denari') {
          <circle cx="20" cy="20" r="15.5" fill="#e6b437" stroke="#8a5a12" stroke-width="1.6"/>
          <circle cx="20" cy="20" r="11" fill="none" stroke="#b5651d" stroke-width="1.3"/>
          @for (a of petals; track a) {
            <ellipse cx="20" cy="13.4" rx="2" ry="3.6" fill="#b8323b" [attr.transform]="'rotate(' + a + ' 20 20)'"/>
          }
          <circle cx="20" cy="20" r="3.4" fill="#2f5f8a" stroke="#fff3c4" stroke-width="1"/>
        }
        @case ('spade') {
          <path d="M20 1.8L23.2 8V26H16.8V8Z" fill="#9cc0e4" stroke="#2f5f8a" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M20 6V24.5" stroke="#2f5f8a" stroke-width=".9"/>
          <rect x="9.5" y="25.6" width="21" height="3.4" rx="1.7" fill="#e0a526" stroke="#7a4a10" stroke-width=".9"/>
          <rect x="17.9" y="29" width="4.2" height="6.2" fill="#b8323b"/>
          <circle cx="20" cy="36.6" r="2.6" fill="#e0a526" stroke="#7a4a10" stroke-width=".9"/>
        }
        @case ('bastoni') {
          <path d="M15.6 4.6Q20 .6 24.4 4.6L23.2 35.6Q20 39.2 16.8 35.6Z" fill="#6f9a2f" stroke="#38551a" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M18.2 6.5L18.6 33" stroke="#a7c96a" stroke-width="1.1" stroke-linecap="round" opacity=".8"/>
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
