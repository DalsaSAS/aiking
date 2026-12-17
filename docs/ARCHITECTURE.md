<!-- REGOLE AI: documento on-demand. Non leggere di default. Aggiorna solo su richiesta o via skill aggiorna-docs usando git diff. -->
# Architettura — Aiking

## Struttura cartelle
```text
├── .github/workflows/
│   └── build-ios-ipa.yml          # Workflow macOS per .ipa unsigned (AltStore)
├── assets/
│   └── seed/wall-seed.json        # Seed muro principale + 561 prese pre-rilevate
├── src/
│   ├── app/                       # Solo rotte Expo Router ((tabs), modali)
│   ├── components/
│   │   ├── wall-canvas/           # Canvas Pinch/Pan/Swipe/Lasso SVG + HoldOverlay + ExportPoster
│   │   ├── grade-filter-bar.tsx   # Filtro orizzontale gradi Fontainebleau
│   │   ├── setter-filter-bar.tsx  # Filtro orizzontale tracciatori
│   │   ├── route-card.tsx         # Card memoizzata per FlashList + Link.Menu
│   │   └── step-rule-editor-modal.tsx # Form regole singolo movimento (StepRuleForm)
│   ├── screens/                   # route-list, wall-settings, wall-mapper, route-editor, route-viewer
│   ├── db/                        # Inizializzazione/migrazioni expo-sqlite e repository CRUD
│   ├── utils/                     # Helper puri + test colocati (*.test.ts)
│   ├── types/                     # Modelli dominio TypeScript
│   ├── constants.ts
│   └── theme.ts                   # Colori semantici Light/Dark + ruoli prese
├── app.json                       # Config Expo + EAS Update (canale production)
├── eas.json                       # Profili EAS Build / Update
├── tsconfig.json                  # Alias @/* -> ./src/*
└── package.json
```

## Punti d'ingresso
- `src/app/_layout.tsx`: root con `GestureHandlerRootView`, `SafeAreaProvider`, `ThemeProvider` (auto chiaro/scuro), bootstrap SQLite (`initDatabase`) e `Stack` su `(tabs)` + modali full-screen (`wall-mapper`, `route-editor`, `route-viewer`).
- `src/app/(tabs)/_layout.tsx`: tab `index` (Boulder), `giri` (Giri), `wall` (Muro & Backup) con `animation: 'none'`.

## Componenti e flusso principale
1. **Inizializzazione muro (`wall-mapper` / `wall-seed.json`)**: foto reale a colori + 561 prese seed; Cerchio e Lasso adattano raggio, step e spessore alla scala reale (`computeWallHoldScale`).
2. **Tracciatura (`route-editor` + `StepRuleForm`)**: nome, grado Font, tracciatore opzionale (`setterName`), regola piedi (`obligated` / `free` / `marked_only`); selezione prese mappate o disegno libero con numero facoltativo (`stepOrder = 0` senza numero), multi-passaggio (`3 · 14`), ruolo, arto e accoppio.
3. **Lista & Filtri (`route-list`)**: `FlashList` filtrabile in AND per ricerca testuale, grado Font (`GradeFilterBar`) e tracciatore (`SetterFilterBar`).
4. **Visualizzazione & Export (`route-viewer`)**: zoom/pan su UI thread, swipe orizzontale tra tracciati della stessa sezione a zoom `1×` + frecce `‹ ›`, modalità **Schermo intero** immersiva con tooltip, maschera SVG `evenodd` (~40%), layout badge anti-collisione (`layoutHoldBadges`), export PNG (`react-native-view-shot`) e backup JSON.

## Interfacce e dati chiave
- **SQLite (`expo-sqlite`)**: `wall` (singleton), `holds` (geometrie normalizzate `0..1`), `routes` (`type`, `grade_font`, `foot_rule`, `setter_name`), `route_steps` (`step_order` dove `0` = senza numero, `hold_id` / `freehand_path_json`, `role`, `limb`, `match_rule`).

## Decisioni architetturali
- **Coordinate normalizzate `0..1`**: garantiscono allineamento identico tra schermi diversi ed export PNG.
- **UI Thread first**: `SharedValue` con `.get()`/`.set()` e `scheduleOnRN` solo a fine gesto.
- **Offline-first + OTA**: persistenza locale SQLite con aggiornamenti JS/asset distribuiti via `expo-updates`.
