# AGENTS.md

## Ambiente e Stack
- **Runtime / Framework:** Expo SDK 58 (React Native + TypeScript, compatibile Expo Go e build standalone AltStore), `expo-router`, `expo-sqlite` (offline-first), `expo-updates` (OTA).
- **UI / Canvas / Media:** `expo-image`, `react-native-svg`, `react-native-gesture-handler`, `react-native-reanimated`, `@shopify/flash-list`, `react-native-view-shot`, `expo-haptics`.
- **Strumenti di sistema:** su questa macchina aggiungere al `PATH` di sessione `C:\Program Files\nodejs` e `C:\Program Files\Git\cmd`.

## Comandi
- Installazione dipendenze: `npm install`
- Avvio dev server (Expo Go): `npx expo start`
- Type-check: `npx tsc --noEmit`
- Test unitari: `npx jest`
- Aggiornamento OTA (canale `production`): `npx --yes eas-cli@latest update --channel production --environment production --message "<msg>"`

## Vincoli operativi
- Prima di modifiche al codice non banali, segui sempre la skill `to-spec` e attendi conferma.
- Non installare nuove dipendenze senza conferma esplicita dell'utente.
- Esegui sempre la verifica (`npx tsc --noEmit` e `npx jest`) dopo modifiche al codice.
- Resta strettamente nel perimetro del task richiesto.
- **Lingua:** interfaccia utente e documentazione in italiano; codice, tipi e nomi file in inglese (`kebab-case` per i file).
- **Sola lettura autonoma:** non modificare `AGENTS.md` autonomamente senza richiesta esplicita.

## Contesto, Git e Docs
- Leggi `docs/ARCHITECTURE.md` solo prima di modifiche strutturali (è on-demand).
- Usa `git log` / `git diff` per verificare le modifiche recenti ed evita di caricare log o output massivi.
- Aggiorna la documentazione solo tramite la skill `aggiorna-docs` o su richiesta esplicita.
- Avvisa in chat se cambiano comandi o prerequisiti da riportare in `README.md`.
