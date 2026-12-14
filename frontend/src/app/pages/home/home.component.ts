import { TableAudio } from '../table/table-audio';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonInput, IonItem, IonSelect, IonSelectOption, IonSpinner } from '@ionic/angular';
import { GameApiService } from '../../core/services/game-api.service';
import { CpuDifficulty } from '../../core/models/game.models';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'lv-home',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonButton, IonInput, IonItem, IonSelect, IonSelectOption, IonSpinner, ThemeToggleComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {
  private readonly api = inject(GameApiService);
  private readonly router = inject(Router);
  readonly audio = inject(TableAudio);
  readonly saved = this.api.saved;
  readonly standalone = matchMedia('(display-mode: standalone)').matches;
  readonly iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  name = '';
  cpuCount = 3;
  difficulty: CpuDifficulty = 'medium';
  readonly loading = signal(false);
  readonly error = signal('');

  create(): void {
    if (this.loading()) return;
    if (this.saved() && !confirm('Iniziare una nuova partita e sostituire il salvataggio su questo dispositivo?')) return;
    this.audio.unlock();
    this.loading.set(true);
    this.error.set('');
    this.api.createGame({ human_name: this.name.trim() || 'Tu', cpu_count: this.cpuCount, difficulty: this.difficulty }).subscribe({
      next: response => {
        void this.router.navigate(['/table', response.game_id]).finally(() => this.loading.set(false));
      },
      error: error => {
        this.error.set(error.message || 'Connessione non disponibile.');
        this.loading.set(false);
      }
    });
  }
}
