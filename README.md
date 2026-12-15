# Aiking — Gestione Muro d'Arrampicata (Expo Go)

App mobile offline-first per gestire un muro d'arrampicata da allenamento in stile Stokt / Retro Flash, con sezioni separate per **Boulder** e **Giri**, mappatura prese una tantum, disegno libero, regole per singolo movimento (ordine, `DX/SX`, accoppio), gradi Fontainebleau, backup JSON ed esportazione immagine PNG.

## Prerequisiti
- Node.js (`v26.15.0`) e Git installati
- App **Expo Go** su smartphone (iOS / Android)

## Avvio e Comandi
*(Bootstrap Expo da completare nella fase di implementazione)*

```powershell
# Avvia il server di sviluppo per Expo Go
npx expo start

# Verifica tipi TypeScript
npx tsc --noEmit

# Esegui i test unitari
npx jest
```

## Architettura
Per la struttura delle cartelle, il modello SQLite e i flussi principali consulta [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
