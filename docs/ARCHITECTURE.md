<!-- REGOLE AI: documento on-demand. Non leggere di default. Aggiorna solo su richiesta o via skill aggiorna-docs usando git diff. -->
# Architettura — Aiking

## Struttura cartelle
```text
├── assets/
│   └── seed/wall-seed.json        # Seed opzionale muro + prese pre-rilevate
├── src/
│   ├── app/                       # Solo rotte Expo Router (tabs, modali, formSheet)
│   ├── components/
│   │   ├── wall-canvas/           # Canvas Pinch/Pan/Lasso SVG + ExportPoster (ViewShot)
│   │   ├── grade-filter-bar.tsx   # Filtro orizzontale gradi Fontainebleau
│   │   └── route-card.tsx         # Card memoizzata per FlashList + menu contestuale
│   ├── screens/                   # Corpi delle schermate (route-list, wall-settings, wall-mapper, route-editor, route-viewer)
│   ├── db/                        # Inizializzazione expo-sqlite e repository CRUD
│   ├── utils/                     # Helper puri + test colocati (*.test.ts)
│   ├── types/                     # Modelli dominio TypeScript
│   ├── constants.ts
│   └── theme.ts                   # Colori semantici Light/Dark + ruoli prese
├── app.json
├── tsconfig.json                  # Alias @/* -> ./src/*
└── package.json
```

## Punti d'ingresso
- `src/app/_layout.tsx`: root con `GestureHandlerRootView`, `ThemeProvider` (auto chiaro/scuro), bootstrap SQLite e tab navigator (`Boulder`, `Giri`, `Muro & Backup`) con `animation: 'none'`.
- `src/app/wall-mapper.tsx`, `route-editor.tsx`, `route-viewer.tsx`: schermate modali full-screen.
- `src/app/step-rule-sheet.tsx`: `formSheet` nativo per regole singolo movimento.

## Componenti e flusso principale
1. **Inizializzazione muro (`wall-mapper` / `wall-seed.json`)**: caricamento foto reale a colori e mappatura prese una tantum (Cerchio rapido + Lasso a dito semplificato con Ramer-Douglas-Peucker).
2. **Tracciatura (`route-editor`)**: selezione di prese pre-mappate e/o disegno libero per porzioni specifiche; ogni passo salva ordine (supporto multi-passaggio `3, 14`), ruolo, arto/lato (`DX/SX`) e accoppio.
3. **Visualizzazione & Export (`route-viewer`)**: zoom/pan su UI thread (`Reanimated` + `GestureDetector`), maschera SVG `evenodd` di oscuramento (~40%) sul resto del muro, cattura PNG con banner e legenda via `react-native-view-shot`, e backup/condivisione JSON.

## Interfacce e dati chiave
- **SQLite (`expo-sqlite`)**: `wall` (singleton), `holds` (geometrie normalizzate `0..1`), `routes` (`type`, `grade_font`, `foot_rule`), `route_steps` (`step_order`, `hold_id` / `freehand_path_json`, `role`, `limb`, `match_rule`).
- **Default regola piedi**: `obligated` per `boulder`, `free` per `giro`.

## Decisioni architetturali
- **Coordinate normalizzate `0..1`**: garantiscono allineamento identico tra schermi diversi ed export PNG.
- **UI Thread first**: `SharedValue` con `.get()`/`.set()` e `scheduleOnRN` solo a fine gesto.
- **Offline-first**: zero dipendenze da backend cloud; sincronizzazione futura facilitata da ID e payload JSON serializzabile.
