# Bclimb — Gestione Muro d'Arrampicata (Expo / iOS & Android)

App mobile offline-first per gestire un muro d'arrampicata da allenamento in stile Stokt / Retro Flash, con sincronizzazione cloud condivisa su **Supabase** (con accesso a 2 PIN Amici / Admin e coda offline), sezioni **Boulder** e **Giri**, mappatura prese una tantum, disegno libero, numerazione facoltativa e regole per movimento (`DX/SX`, accoppio, `kneebar`), gradi Fontainebleau, modalità **Schermo intero** con rotazione orizzontale automatica e swipe tra tracciati, backup JSON ed esportazione PNG.

## Prerequisiti
- Node.js (`v26.15.0`) e Git installati
- **Expo Go** su smartphone (iOS / Android) oppure build standalone iOS via **AltStore** (`.github/workflows/build-ios-ipa.yml` + `EAS Update`)

## Avvio e Comandi

```powershell
# Installa le dipendenze (dopo clone)
npm install

# Avvia il server di sviluppo per Expo Go
npx expo start

# Verifica tipi TypeScript e test unitari
npx tsc --noEmit
npx jest

# Pubblica aggiornamento OTA sull'app AltStore (canale production)
npx --yes eas-cli@latest update --channel production --environment production --message "Aggiornamento"
```

## Architettura
Per la struttura delle cartelle, il modello SQLite e i flussi principali consulta [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
