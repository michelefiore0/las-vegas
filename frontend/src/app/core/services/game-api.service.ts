import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, retry, throwError, timer } from 'rxjs';
import { CreateGameRequest,CreateGameResponse,GameStateDto,PlayerActionRequest,PlayerStateDto } from '../models/game.models';
@Injectable({providedIn:'root'})
export class GameApiService {
 private readonly http=inject(HttpClient); private readonly baseUrl=this.resolveBaseUrl();
 createGame(r:CreateGameRequest):Observable<CreateGameResponse>{return this.http.post<CreateGameResponse>(`${this.baseUrl}/api/games`,r).pipe(catchError(this.normalize));}
 getGame(id:string):Observable<GameStateDto>{return this.http.get<GameStateDto>(`${this.baseUrl}/api/games/${id}`).pipe(retry({count:2,delay:(e:HttpErrorResponse)=>e.status>=500?timer(300):throwError(()=>e)}),catchError(this.normalize));}
 startHand(id:string):Observable<GameStateDto>{return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${id}/hands`,{}).pipe(catchError(this.normalize));}
 submitAction(id:string,r:PlayerActionRequest):Observable<GameStateDto>{return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${id}/action`,r).pipe(catchError(this.normalize));}
 nextStage(id:string):Observable<GameStateDto>{return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${id}/next-stage`,{}).pipe(catchError(this.normalize));}
 getInfo(id:string):Observable<PlayerStateDto[]>{return this.http.get<PlayerStateDto[]>(`${this.baseUrl}/api/games/${id}/info`).pipe(catchError(this.normalize));}
 private resolveBaseUrl():string {
  const localHosts=['localhost','127.0.0.1'];
  return localHosts.includes(globalThis.location.hostname)?'/api-proxy':'https://las-vegas-os41.onrender.com';
 }
 private normalize(e:HttpErrorResponse){const message=typeof e.error?.detail==='string'?e.error.detail:e.status===0?'Server non raggiungibile. Verifica il backend.':e.status>=500?'Errore interno del server.':'Richiesta non valida.';return throwError(()=>new Error(message));}
}
