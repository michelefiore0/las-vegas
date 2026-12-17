# Las Vegas — backend v3.1

Backend Python OOP per il gioco Las Vegas, con CPU Monte Carlo, simulatore CPU-vs-CPU, API HTTP FastAPI e client Angular di esempio.

## Architettura

- `lasvegas/domain/`: entità e regole pure (`Card`, `Deck`, `Player`, `Pot`, `Hand`, `BettingRound`).
- `lasvegas/application/`: coordinamento della partita e delle fasi.
- `lasvegas/ai/`: osservazione pubblica, simulazione Monte Carlo e policy CPU.
- `lasvegas/simulation/`: tornei riproducibili CPU-vs-CPU.
- `lasvegas/api/`: controller HTTP FastAPI e DTO JSON.
- `frontend/src/app/core/`: `GameApiService` Angular e modelli TypeScript condivisi.

## CPU

La CPU non riceve le mani private degli avversari. Usa campionamento Monte Carlo delle carte ignote per stimare quota attesa, probabilità di Las Vegas, massima e minima. La scelta considera prezzo del call, dimensione del piatto, equity stimata, fase della mano e profilo di difficoltà. I livelli Easy/Medium/Hard modificano campioni, soglie di rischio e aggressività. È una policy probabilistica/euristica, non un modello ML addestrato.

I campioni configurati sono volutamente contenuti per mantenere l'interattività. Si possono aumentare dopo benchmark su dispositivo/server.

## API HTTP

Avvio:

```bash
python -m pip install -e ".[dev]"
uvicorn lasvegas.api.app:app --host 0.0.0.0 --port 8000 --reload
```

Documentazione interattiva: `http://localhost:8000/docs`.

| Metodo | Endpoint | Scopo |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/games` | Crea partita e CPU |
| GET | `/api/games/{id}` | Stato pubblico della partita |
| GET | `/api/games/{id}/info` | Saldi e statistiche di tutti |
| POST | `/api/games/{id}/hands` | Avvia una mano |
| POST | `/api/games/{id}/action` | Invia check/fold/call/bet/raise |
| POST | `/api/games/{id}/next-stage` | Rivela la prossima fase comune |

### Esempi JSON

Crea partita:

```json
{"human_name":"Tu","cpu_count":3,"difficulty":"medium","seed":42}
```

Azione:

```json
{"action":"raise","amount_cents":150}
```

Per `bet` e `raise`, `amount_cents` è il contributo totale da raggiungere nel giro, non l'incremento da aggiungere. Gli importi sono sempre in centesimi.

Lo stato restituito include le carte private soltanto per il giocatore umano; le mani CPU non vengono serializzate. Le carte giocate e il tavolo sono pubblici.

CORS è abilitato per Angular dev server su `localhost:4200` e Vite su `localhost:5173`. Per altri domini va configurata `allow_origins` in `lasvegas/api/app.py`.

## Angular HTTP service

Sono inclusi:

- `frontend/src/app/core/models/game.models.ts`
- `frontend/src/app/core/services/game-api.service.ts`

Aggiungere `provideHttpClient()` ai provider dell'app Angular. Il servizio usa `http://localhost:8000`: spostare l'URL in `environment.ts` prima del deploy.

## Test e simulazioni

```bash
python -m pytest -q
```

Simulazione CPU-vs-CPU:

```bash
python - <<'PY'
from lasvegas.simulation import run_cpu_tournament
from lasvegas.ai import Difficulty
print(run_cpu_tournament(games=10, players_per_game=4,
                        difficulty=Difficulty.EASY, seed=20261213))
PY
```

`starting_chips_cents` permette di accelerare i test con bankroll ridotti; il valore predefinito resta 2500 centesimi (25 €).

## Limiti da tenere presenti

- Non sono implementati all-in e piatti laterali, come deciso per MVP.
- La risoluzione `uncontested` (tutti gli altri hanno foldato) segue il comportamento standard del poker. Da confermare esplicitamente rispetto alla regola specifica Las Vegas.
- Le partite in solitaria e la creazione delle sale sono accessibili senza account.

### Salvataggio delle partite

Il backend salva le sale in SQLite, per impostazione predefinita in
`backend/.local-data/rooms.sqlite3`. Ogni azione confermata viene salvata prima
della risposta. I partecipanti rientrano dalla scheda con il token della sala.
Le sale inattive scadono dopo due ore. Il salvataggio contiene anche carte
private e credenziali di rientro. Riservare la directory all'utente del backend.

Le partite contro CPU si salvano in `solo.sqlite3`, nella stessa directory
del database delle sale. `LV_SOLO_DB` permette di impostare un percorso
separato. Dopo un riavvio, lo stesso identificativo permette di riprendere
dal checkpoint con una GET. Per i salvataggi del browser privi di checkpoint
il client può ancora ricostruire la partita dalla cronologia delle mosse.
Le nuove partite avviate dal frontend richiedono `strategy_version: 2`,
che aggiorna le decisioni preflop della CPU Difficile. Le richieste senza
versione usano la strategia precedente, necessaria per riprodurre le vecchie mosse.

Per conservare le partite durante un deploy, montare un disco persistente e
impostare `LV_ROOMS_DB` al percorso del database su quel disco. Avviare un solo
worker Uvicorn e una sola istanza per volume. Il blueprint attuale non configura
un disco persistente. Su filesystem effimero la sostituzione dell'istanza perde
i dati. Il solo riavvio del processo conserva le sale se il file resta presente.
