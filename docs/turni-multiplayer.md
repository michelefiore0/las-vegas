# Turni e rientro nelle partite con amici

## Regole approvate

Ogni volta che tocca a un giocatore umano, ha 45 secondi per decidere. Il limite vale anche se il dispositivo è connesso. Se il tempo scade, il giocatore fa fold per la sola mano corrente, anche quando potrebbe fare check. Conserva il posto e può giocare dalla mano successiva. Il tavolo deve poter avanzare anche quando manca l’organizzatore.

Il giocatore che rientra durante il turno può usare il tempo residuo. Aprire di nuovo il tavolo o aggiornare la pagina non prolunga il turno. Un riavvio del server deve consentire al gruppo di riprendere la stessa partita.

## Backlog e criteri di accettazione

1. **Scadenza del turno sul server.** Far partire il timer quando il motore assegna una decisione umana. La presenza descrive la connessione e si misura separatamente. Verificare che un aggiornamento della pagina a 40 secondi lasci 5 secondi, che fuori turno nessuno subisca un fold e che due assenti consecutivi non blocchino i presenti. Convenzione proposta al confine dei 45 secondi: prima della scadenza il server accetta una mossa valida, dalla scadenza inclusa applica il fold. Mossa, retry e timer concorrenti devono produrre un unico esito.
2. **Tempo e rientro visibili al tavolo.** Mostrare a chi tocca e quanto tempo resta. Dopo il fold mostrare al giocatore «Tempo scaduto. Potrai giocare la prossima mano» e riportare l’esito in cronaca per gli altri. Verificare rientro prima e dopo la scadenza da due dispositivi. Il lettore di schermo annuncia il turno e l’esito senza leggere ogni secondo.
3. **Ripresa durevole.** Salvare ogni mossa confermata insieme allo stato necessario per continuare. Riavviare realmente il processo durante una mano, far rientrare entrambi i partecipanti e controllare turno, saldi, piatto, carte e azioni disponibili. Ogni partecipante deve vedere solo le proprie carte private. Una mossa già confermata non viene applicata due volte.

## Turno interrotto dal riavvio

Alla prima lettura del tavolo recuperato o alla prima mossa autenticata, il giocatore di turno riceve nuovi 45 secondi. Il normale rientro di un dispositivo durante la partita conserva il tempo residuo.
