# Bclimb — Gestione Muro d'Arrampicata (iOS, Android & Web)

App offline-first per gestire un muro d'arrampicata da allenamento a 3 pannelli (muro principale + sinistro + destro), con sincronizzazione cloud condivisa su **Supabase** (account personali Username + Password, sync per utente di Chiusi/Preferiti, gestione utenti Admin e coda offline), tab **Home** (Preferiti, Chiusi, **Liste** Admin-only, Creati da me, **Accedi / Registrati** e **Utenti registrati**), sezioni **Boulder** e **Giri** con tracciatori multipli (e aggiunta tracciatori ospiti da Admin), grado progetto **`?`** (gradabile da qualsiasi utente registrato finché resta `?`) e pannello filtri avanzato (gradi `4..8C+`, switch `Solo progetti (?)`, tracciatori, prese sul muro), importazione **AI da foto di fogli cartacei** (`gemini-helium`), mappatura prese, disegno libero, regole per movimento (`DX/SX`, accoppio, `kneebar`), doppio top (`7A-7B`, `7A-?`), modalità **Schermo intero** con rotazione orizzontale automatica, backup JSON ed esportazione PNG.

- **Web App / PWA live:** https://aiking.expo.app

## Prerequisiti
- Node.js (`v26.15.0`) e Git installati
- **Expo Go** su smartphone (iOS / Android), build standalone iOS via **AltStore** (`.github/workflows/build-ios-ipa.yml`), build APK Android (`eas.json` profilo `android-apk`), oppure browser Web/PWA

## Avvio e Comandi

```powershell
# Installa le dipendenze (dopo clone)
npm install

# Avvia il server di sviluppo (Expo Go / Web)
npx expo start

# Verifica tipi TypeScript e test unitari
npx tsc --noEmit
npx jest

# Esporta Web App + API route server e pubblica su EAS Hosting (https://aiking.expo.app)
npx expo export -p web
npx --yes eas-cli@latest deploy --prod

# Pubblica aggiornamento OTA su iOS e Android (canale production)
npx --yes eas-cli@latest update --channel production --environment production --message "Aggiornamento"
```

## Architettura
Per la struttura delle cartelle, il modello dati (SQLite, IndexedDB Web e Supabase) e i flussi principali consulta [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
