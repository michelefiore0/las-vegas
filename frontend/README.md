# Las Vegas — Frontend Angular + Ionic

## Requisiti

- Node.js `>=22.12.0 <23` (CI fissata a Node 22.16.0)
- npm `>=10.9.0`

## Flusso locale

```bash
cd frontend
npm install
npm run start
```

Il server Angular usa `proxy.conf.json` per inoltrare `/api-proxy` al backend Python su `http://127.0.0.1:8000`.

## Flusso di verifica

```bash
npm test                 # controlli statici e contratti UI
npm run build:development
npm run build:production # build ottimizzata
npm run verify           # controlli statici + build produzione
```

`npm test` include i controlli di configurazione Angular, struttura modulare e contratto UI. Non è una suite browser: i test visuali, E2E e accessibilità automatizzata richiedono ancora un runner dedicato.

## CI

`.github/workflows/frontend-ci.yml` esegue su push/PR relativi al frontend: installazione dipendenze, controlli statici e build di produzione.

## Architettura

- `core/models`: DTO e contratti dati.
- `core/services`: comunicazione API.
- `shared/components`: componenti atomici riutilizzabili.
- `pages/home` e `pages/table`: template HTML, TypeScript e SCSS separati.
- `global.scss`: token visivi, stili globali e focus accessibile.
