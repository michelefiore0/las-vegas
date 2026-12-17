import { TableAudio } from '../table/table-audio';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonInput, IonItem, IonSelect, IonSelectOption, IonSpinner } from '@ionic/angular';
import { GameApiService } from '../../core/services/game-api.service';
import { CpuDifficulty } from '../../core/models/game.models';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { finalize, timeout } from 'rxjs';

@Component({
  selector: 'lv-home',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonButton, IonInput, IonItem, IonSelect, IonSelectOption, IonSpinner, ThemeToggleComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {
  readonly api = inject(GameApiService);
  private readonly router = inject(Router);
  readonly audio = inject(TableAudio);
  readonly saved = this.api.saved;
  readonly standalone = matchMedia('(display-mode: standalone)').matches;
  readonly iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  name = '';
  cpuCount = 3;
  difficulty: CpuDifficulty = 'medium';
  mode: 'solo'|'friends' = 'solo';
  code = '';
  readonly room = signal<any>(null);
  private roomTimer?: ReturnType<typeof setInterval>;
  private pollingError = '';
  private polling = false;
  private visible = true;
  private roomGeneration = 0;
  readonly loading = signal(false);
  readonly error = signal('');
  readonly cpuSaving = signal(false);
  readonly copied = signal(false);

  constructor() {
    const invitation = new URL(location.href).searchParams.get('sala')?.toUpperCase();
    if (invitation && /^[A-Z2-9]{8}$/.test(invitation)) {
      this.code = invitation;
      this.mode = 'friends';
    }
    if (this.api.online()) { this.mode='friends'; this.pollRoom(); }
    this.roomTimer=setInterval(()=>{if(this.api.online()) this.pollRoom();},2000);
    inject(DestroyRef).onDestroy(()=>clearInterval(this.roomTimer));
  }
  ionViewWillEnter(): void {
    this.visible = true;
    this.pollRoom();
  }
  ionViewWillLeave(): void {
    this.visible = false;
    ++this.roomGeneration;
  }
  whatsappLink(code:string):string {
    const link = new URL(document.baseURI);
    link.searchParams.set('sala', code);
    const message = 'Giochiamo a Las Vegas! Entra nella mia sala con il codice ' + code + ': ' + link.toString();
    return 'https://wa.me/?text=' + encodeURIComponent(message);
  }
  async copyCode(code:string):Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.copied.set(true);
      setTimeout(()=>this.copied.set(false),2500);
    } catch { this.error.set('Non riesco a copiare il codice. Puoi selezionarlo e copiarlo.'); }
  }
  setCpus(value:number):void {
    if(this.cpuSaving()) return;
    const session = this.api.online();
    const generation = ++this.roomGeneration;
    this.error.set(''); this.cpuSaving.set(true);
    this.api.setRoomCpus(value).subscribe({
      next:room=>{this.cpuSaving.set(false);if(this.api.online() === session && generation === this.roomGeneration && !this.loading()) this.room.set(room);},
      error:e=>{this.cpuSaving.set(false);if(this.api.online() === session && generation === this.roomGeneration && !this.loading()) {this.error.set(e.message);this.pollRoom();}}
    });
  }
  private pollRoom():void {
    const session = this.api.online();
    if (!this.visible || !session || this.polling || this.cpuSaving() || this.loading()) return;
    const generation = this.roomGeneration;
    this.polling = true;
    this.api.roomState().pipe(timeout(10000), finalize(() => { this.polling = false; })).subscribe({
      next: room => {
        if (this.api.online() !== session || this.loading() || this.cpuSaving() || generation !== this.roomGeneration) return;
        if (this.pollingError && this.error() === this.pollingError) this.error.set('');
        this.pollingError = '';
        this.room.set(room);
        if(room.started) void this.router.navigate(['/table', room.code]);
      },
      error: e=>{
        if (this.api.online() !== session || this.loading() || generation !== this.roomGeneration) return;
        if (!this.error() || this.error() === this.pollingError) {
          this.pollingError = e.name === 'TimeoutError' ? 'La sala non risponde. Riprovo automaticamente.' : e.message;
          this.error.set(this.pollingError);
        }
      }
    });
  }
  enterRoom(create:boolean):void {
    if(this.loading()) return;
    this.error.set(''); this.loading.set(true);
    this.api.room(create,this.name.trim(),this.code.trim()).subscribe({
      next: r=>{this.room.set(r.room);this.loading.set(false);},
      error: e=>{this.error.set(e.message);this.loading.set(false);}
    });
  }
  startRoom():void {
    if(this.loading() || this.cpuSaving()) return;
    this.loading.set(true);
    this.error.set('');
    this.api.startOnline().subscribe({
      next: ()=>void this.router.navigate(['/table',this.api.online()!.code]).finally(()=>this.loading.set(false)),
      error: e=>{this.loading.set(false);this.error.set(e.message);this.pollRoom();}
    });
  }
  exitRoom():void {
    if (this.loading()) return;
    this.roomGeneration++;
    this.loading.set(true); this.error.set('');
    this.api.leaveRoom().subscribe({
      next: () => {this.room.set(null); this.loading.set(false);},
      error: e => {this.error.set(e.message); this.loading.set(false);}
    });
  }

  resumeSolo(gameId: string): void {
    if (this.loading()) return;
    this.audio.unlock();
    ++this.roomGeneration;
    this.loading.set(true);
    this.error.set('');
    void this.router.navigate(['/table', gameId]).finally(() => this.loading.set(false));
  }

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
