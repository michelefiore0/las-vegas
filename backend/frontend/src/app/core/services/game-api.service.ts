import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  CreateGameRequest,
  CreateGameResponse,
  GameStateDto,
  PlayerActionRequest,
  PlayerStateDto,
} from '../models/game.models';

/**
 * HTTP client for the Las Vegas Python/FastAPI backend.
 * Configure the API origin through the Angular environment file.
 */
@Injectable({ providedIn: 'root' })
export class GameApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = 'http://localhost:8000';

  createGame(request: CreateGameRequest): Observable<CreateGameResponse> {
    return this.http.post<CreateGameResponse>(`${this.baseUrl}/api/games`, request);
  }

  getGame(gameId: string): Observable<GameStateDto> {
    return this.http.get<GameStateDto>(`${this.baseUrl}/api/games/${gameId}`);
  }

  startHand(gameId: string): Observable<GameStateDto> {
    return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${gameId}/hands`, {});
  }

  submitAction(gameId: string, request: PlayerActionRequest): Observable<GameStateDto> {
    return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${gameId}/action`, request);
  }

  nextStage(gameId: string): Observable<GameStateDto> {
    return this.http.post<GameStateDto>(`${this.baseUrl}/api/games/${gameId}/next-stage`, {});
  }

  getInfo(gameId: string): Observable<PlayerStateDto[]> {
    return this.http.get<PlayerStateDto[]>(`${this.baseUrl}/api/games/${gameId}/info`);
  }

  health(): Observable<{ status: string }> {
    return this.http.get<{ status: string }>(`${this.baseUrl}/health`);
  }
}
