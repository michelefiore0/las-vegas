import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, defer, firstValueFrom, retry, throwError, timer, tap, switchMap, map, of } from 'rxjs';
import { CreateGameRequest,CreateGameResponse,GameStateDto,PlayerActionRequest,PlayerStateDto } from '../models/game.models';
type Move = 'hands' | 'next-stage' | PlayerActionRequest;
interface Save {
  id: string;
  serverId: string;
  setup: CreateGameRequest;
  moves: Move[];
  state: GameStateDto;
}

const key = 'lv-last-game-v1';
const snapshot = (state: GameStateDto) => JSON.stringify({ ...state, game_id: null });

@Injectable({providedIn:'root'})
export class GameApiService {
 private readonly http = inject(HttpClient);
 private readonly baseUrl = this.resolveBaseUrl();
 private readonly games = this.baseUrl + '/api/games';
 private readonly friends = this.baseUrl + '/api/friends/rooms';
 readonly online = signal<{code:string;token:string}|null>(this.readOnline());
 private revision = 0;
 private latestOnlineState: GameStateDto | null = null;
 readonly syncNotice = signal('');
 readonly onlineStorageWarning = signal(false);
 private readOnline(): {code:string;token:string}|null {
   try { const x=JSON.parse(sessionStorage.getItem('lv-online') ?? 'null'); return x?.code && x?.token ? x : null; }
   catch { return null; }
 }
 private onlineHeaders() { return {Authorization: 'Bearer '+this.online()!.token}; }
 room(create:boolean, name:string, code:string) {
   const url=create ? this.friends : this.friends+'/'+encodeURIComponent(code.toUpperCase())+'/join';
   return this.http.post<{token:string;room:any}>(url,{name}).pipe(tap(response=>{
     const session={code:response.room.code,token:response.token};
     this.revision = 0;
     this.latestOnlineState = null;
     this.syncNotice.set('');
     this.online.set(session);
     try { sessionStorage.setItem('lv-online',JSON.stringify(session)); this.onlineStorageWarning.set(false); }
     catch { this.onlineStorageWarning.set(true); }
   }),catchError(this.normalize));
 }
 roomState() {return this.http.get<any>(this.friends+'/'+this.online()!.code,{headers:this.onlineHeaders()}).pipe(catchError(this.normalize));}
 setRoomCpus(cpu_count:number) {return this.http.post<any>(this.friends+'/'+this.online()!.code+'/settings',{cpu_count},{headers:this.onlineHeaders()}).pipe(catchError(this.normalize));}
 startOnline() {return this.http.post<GameStateDto>(this.friends+'/'+this.online()!.code+'/start',{}, {headers:this.onlineHeaders()}).pipe(catchError(this.normalize));}
 leaveRoom(): Observable<void> {
   const s = this.online();
   if (!s) return of(void 0);
   const clear = () => {
     if (this.online()?.code !== s.code || this.online()?.token !== s.token) return;
     this.online.set(null);
     this.revision = 0;
     this.latestOnlineState = null;
     this.onlineStorageWarning.set(false);
     try { sessionStorage.removeItem('lv-online'); } catch { /* Storage may be unavailable. */ }
   };
   return this.http.delete(this.friends+'/'+encodeURIComponent(s.code), {headers:{Authorization:'Bearer '+s.token}}).pipe(
     map(() => { clear(); }),
     catchError((error: HttpErrorResponse) => {
       if (error.status === 404) { clear(); return of(void 0); }
       return this.normalize(error);
     })
   );
 }
 readonly saved = signal<Save | null>(this.read());
 readonly recovering = signal(false);
 readonly temporary = signal(false);

 private read(): Save | null {
   try {
     const data = JSON.parse(localStorage.getItem(key) ?? 'null');
     return data?.state?.players && Array.isArray(data.moves) && data.setup && data.id && data.serverId ? data : null;
   } catch { return null; }
 }

 private store(save: Save): void {
   const current = save.state.game_over ? null : save;
   this.saved.set(current);
   try {
     if (current) localStorage.setItem(key, JSON.stringify(current));
     else localStorage.removeItem(key);
     this.temporary.set(false);
   } catch { this.temporary.set(true); }
 }

 createGame(request: CreateGameRequest): Observable<CreateGameResponse> {
   const setup: CreateGameRequest = {
     ...request,
     strategy_version: request.strategy_version ?? 2,
     seed: request.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]
   };
   return this.http.post<CreateGameResponse>(this.games, setup).pipe(
     tap(({game_id, state, strategy_version}) => this.store({
       id: game_id, serverId: game_id, setup: { ...setup, strategy_version: strategy_version ?? 1 },
       moves: [], state
     })),
     catchError(this.normalize)
   );
 }

 private send(id: string, move?: Move): Promise<GameStateDto> {
   const url = this.games + '/' + encodeURIComponent(id);
   if (!move) return firstValueFrom(this.http.get<GameStateDto>(url).pipe(
     retry({count:2,delay:(e:HttpErrorResponse)=>e.status>=500?timer(300):throwError(()=>e)})
   ));
   const path = typeof move === 'string' ? move : 'action';
   return firstValueFrom(this.http.post<GameStateDto>(url + '/' + path, typeof move === 'string' ? {} : move));
 }

 // Ripristina solo dopo un 404. Una risposta persa non deve mai duplicare una puntata.
 private async restore(save: Save): Promise<Save> {
   this.recovering.set(true);
   try {
     const created = await firstValueFrom(this.http.post<CreateGameResponse>(this.games, save.setup));
     if ((created.strategy_version ?? 1) !== (save.setup.strategy_version ?? 1)) {
       throw new Error('Strategia CPU non disponibile su questo server. Il salvataggio è stato conservato.');
     }
     let state = created.state;
     for (const move of save.moves) state = await this.send(created.game_id, move);
     if (snapshot(state) !== snapshot(save.state)) {
       throw new Error('Partita incompatibile con questa versione. Il salvataggio è stato conservato.');
     }
     return { ...save, serverId: created.game_id, state };
   } finally { this.recovering.set(false); }
 }

 private request(id: string, move?: Move): Observable<GameStateDto> {
   return defer(async () => {
     const active = this.saved();
     let save = active?.id === id ? active : null;
     let state: GameStateDto;
     try {
       state = await this.send(save?.serverId ?? id, move);
     } catch (error) {
       if (!save || !(error instanceof HttpErrorResponse) || error.status !== 404) throw error;
       save = await this.restore(save);
       if (this.saved() !== active) throw new Error('La partita attiva è cambiata.');
       this.store(save);
       state = move ? await this.send(save.serverId, move) : save.state;
     }
     if (save && this.saved()?.id === id) {
       this.store({ ...save, state, moves: move ? [...save.moves, move] : save.moves });
     }
     return state;
   }).pipe(catchError(this.normalize));
 }

 private onlineRequest(move?:Move):Observable<GameStateDto> {
   const s=this.online()!; const url=this.friends+'/'+s.code; const headers={Authorization:'Bearer '+s.token};
   const request = !move ? this.http.get<GameStateDto>(url+'/game',{headers}) :
     this.http.post<GameStateDto>(url+'/'+(typeof move==='string'?move:'action'),
       {revision:this.revision,...(typeof move==='string'?{}:move)}, {headers});
   return request.pipe(
     catchError((error:HttpErrorResponse)=>{
       if (move && error.status===409 && error.error?.detail==='Stato cambiato. Aggiorna il tavolo.') {
         if(typeof move !== 'string') this.syncNotice.set('Il tavolo è stato aggiornato. Controlla il turno prima di riprovare.');
         return this.http.get<GameStateDto>(url+'/game',{headers});
       }
       if(error.status===404) return throwError(()=>new Error('La sala non è più disponibile. Torna al menu e crea una nuova partita.'));
       return this.normalize(error);
     }),
     map(state=>{
       if (this.online()?.code !== s.code || this.online()?.token !== s.token) throw new Error('La sala attiva è cambiata.');
       const revision = state.revision ?? 0;
       if (revision < this.revision && this.latestOnlineState) return this.latestOnlineState;
       this.revision = revision;
       this.latestOnlineState = state;
       return state;
     }),
     catchError(this.normalize)
   );
 }
 getGame(id:string) { return this.online()?.code===id ? this.onlineRequest() : this.request(id); }
 startHand(id:string) { return this.online()?.code===id ? this.onlineRequest('hands') : this.request(id, 'hands'); }
 submitAction(id:string, action:PlayerActionRequest) { return this.online()?.code===id ? this.onlineRequest(action) : this.request(id, action); }
 nextStage(id:string) { return this.online()?.code===id ? this.onlineRequest('next-stage') : this.request(id, 'next-stage'); }
 getInfo(id:string):Observable<PlayerStateDto[]>{return this.http.get<PlayerStateDto[]>(`${this.baseUrl}/api/games/${this.saved()?.id === id ? this.saved()?.serverId : id}/info`).pipe(catchError(this.normalize));}
 private resolveBaseUrl():string {
  const localHosts=['localhost','127.0.0.1'];
  return localHosts.includes(globalThis.location.hostname)?'/api-proxy':'https://las-vegas-os41.onrender.com';
 }
 private normalize(e:HttpErrorResponse | Error){if (!(e instanceof HttpErrorResponse)) return throwError(()=>e); const message=typeof e.error?.detail==='string'?e.error.detail:e.status===0?'Connessione assente o server non raggiungibile. Riprova tra poco.':e.status>=500?'Errore interno del server.':'Richiesta non valida.';return throwError(()=>new Error(message));}
}
