# Las Vegas — Frontend hardening

Questa release consolida la UI Angular/Ionic e i relativi controlli automatici senza modificare le regole del motore di gioco o il contratto API.

## Frontend

- Componenti atomici per carte e posti giocatore.
- Template HTML e SCSS separati dai componenti TypeScript.
- Import esplicito di `RouterLink` nella pagina tavolo, necessario per il template standalone.
- Conteggio carte pubbliche sempre visibile per ogni avversario.
- Layout responsive mobile-first con breakpoint dedicati a telefoni compatti, smartphone, tablet e desktop.
- Gestione overflow orizzontale, focus da tastiera e preferenza reduced-motion.
- Input puntata limitato ai valori legali comunicati dal backend.
- Test statici frontend eseguibili con `npm run check:structure` e `npm run test:ui-contract`.

## Verifiche eseguite in questa sessione

- `node scripts/structure-check.mjs`: superato.
- `node scripts/frontend-contract-check.mjs`: 22/22 controlli superati.
- Backend: `PYTHONPATH=. pytest -q`: 18/18 test superati.
- `npm install` è andato in timeout nell'ambiente di lavoro; pertanto la compilazione Angular e i test visuali browser/device non sono dichiarati superati.
