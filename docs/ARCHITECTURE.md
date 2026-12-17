<!-- REGOLE AI: documento on-demand. Non leggere di default. Aggiorna solo su richiesta o via skill aggiorna-docs usando git diff. -->
# Architettura — Bclimb

## Struttura cartelle
```text
├── .github/workflows/
│   └── build-ios-ipa.yml          # Workflow macOS per .ipa unsigned (AltStore)
├── supabase/
│   └── schema.sql                 # Schema tabelle cloud, RLS, app_secrets e RPC 2-PIN
├── assets/
│   └── seed/wall-seed.json        # Seed muro principale + 561 prese pre-rilevate
├── src/
│   ├── app/                       # Solo rotte Expo Router ((tabs), modali)
│   ├── cloud/                     # Config Supabase, client REST/RPC, permessi e sync-service
│   ├── components/
│   │   ├── wall-canvas/           # Canvas Pinch/Pan/Swipe/Lasso SVG + HoldOverlay + ExportPoster
│   │   ├── cloud-sync-card.tsx    # Card Cloud Condiviso (PIN, tracciatore, coda offline, sync)
│   │   ├── grade-filter-bar.tsx   # Filtro orizzontale gradi Fontainebleau
│   │   ├── setter-filter-bar.tsx  # Filtro orizzontale tracciatori
│   │   ├── route-card.tsx         # Card memoizzata per FlashList (avatar masso/parete + Link.Menu)
│   │   ├── route-viewer-sheet.tsx # Pannello inferiore scuro del visualizzatore (grado, Chiuso, pillole, note)
│   │   └── step-rule-editor-modal.tsx # Form regole singolo movimento (StepRuleForm)
│   ├── screens/                   # route-list, wall-settings, wall-mapper, route-editor, route-viewer
│   ├── db/                        # Inizializzazione/migrazioni expo-sqlite e repository CRUD + sync_queue
│   ├── utils/                     # Helper puri + test colocati (*.test.ts)
│   ├── types/                     # Modelli dominio TypeScript
│   ├── constants.ts
│   └── theme.ts                   # Colori semantici Light/Dark + ruoli prese
├── app.json                       # Config Expo (Bclimb) + EAS Update (canale production)
├── eas.json                       # Profili EAS Build / Update
├── tsconfig.json                  # Alias @/* -> ./src/*
└── package.json
```

## Punti d'ingresso
- `src/app/_layout.tsx`: root con `GestureHandlerRootView`, `SafeAreaProvider`, `ThemeProvider` (auto chiaro/scuro), blocco verticale globale (`PORTRAIT_UP`), bootstrap SQLite (`initDatabase`) con auto-sync cloud in background (`syncWithCloud`) e `Stack` su `(tabs)` + modali full-screen (`wall-mapper`, `route-editor`, `route-viewer`).
- `src/app/(tabs)/_layout.tsx`: tab `index` (Boulder), `giri` (Giri), `wall` (Muro & Backup) con tab bar scura (`#181A20`) e voce attiva rosso-corallo (`#EC1C3E`).

## Componenti e flusso principale
1. **Inizializzazione muro (`wall-mapper` / `wall-seed.json`)**: foto muro principale + eventuale muro secondario (`wallId = 2`); Cerchio e Lasso adattano raggio, step e spessore alla scala reale (`computeWallHoldScale`).
2. **Tracciatura (`route-editor` + `StepRuleForm`)**: nome, grado Font (con eventuale doppio top `7A-7B`), tracciatore opzionale (`setterName`), regola piedi (`obligated` / `free` / `marked_only`) e area di testo multilinea `Commenti / Note` (`notes`); selezione prese mappate o disegno libero con numero facoltativo (`stepOrder = 0` senza numero), multi-passaggio (`3 · 14`), ruolo (incluso `kneebar`), arto e accoppio.
3. **Lista & Filtri (`route-list`)**: barra ricerca + pannello filtri collassabile in AND (stato `Tutti`/`Preferiti`/`Da chiudere`/`Chiusi`, `GradeFilterBar`, `SetterFilterBar`), CTA a pillola rossa e `FlashList` di `RouteCard` con fascia laterale/grado colorati per fascia Font (`getGradeRangeColor`), avatar circolare (`BoulderIcon` / `RockWallIcon`) e toggle locali `Chiuso ✓` / `Preferito ♥`.
4. **Visualizzazione & Export (`route-viewer` + `RouteViewerSheet`)**: barra superiore edge-to-edge colorata per fascia grado con menu `•••` (Modifica, PNG, JSON, Elimina), zoom/pan su UI thread, swipe orizzontale a zoom `1×`, controlli circolari sovrapposti al muro (Fullscreen con sblocco rotazione orizzontale automatica via `expo-screen-orientation` e frecce laterali), tooltip flottante al tocco presa, pannello inferiore scuro (`Chiuso ✓`, pillole azioni, tracciatore/data, riquadro `Commenti / Note`), maschera SVG `evenodd` (~40%), etichette ancorate (`layoutHoldBadges`), export PNG (`react-native-view-shot`) e backup JSON.
5. **Cloud Condiviso (`src/cloud/*` + `CloudSyncCard`)**: sincronizzazione offline-first su Supabase con lettura pubblica, 2 PIN validati lato server via RPC (`verify_pin`: `friend` sui propri giri, `admin` su tutto incluso muro/prese), coda locale `sync_queue` e merge non distruttivo che preserva `Chiuso ✓` e `Preferito ♥` sul dispositivo.

## Interfacce e dati chiave
- **SQLite (`expo-sqlite`)**: `wall` (muro principale e secondario), `holds` (geometrie normalizzate `0..1` per `wall_id`), `routes` (`type`, `grade_font`, `secondary_grade_font`, `foot_rule`, `setter_name`, `owner_device_id`, `updated_at`, `is_completed`, `is_favorite`), `route_steps` (`wall_id`, `step_order` dove `0` = senza numero, `hold_id` / `freehand_path_json`, `role` incluso `kneebar`, `top_grade`, `limb`, `match_rule`), `cloud_settings` e `sync_queue`.
- **Supabase (`supabase/schema.sql`)**: `cloud_walls`, `cloud_wall_images`, `cloud_holds`, `cloud_routes` (RLS solo `SELECT`), `app_secrets` (privata) e RPC `SECURITY DEFINER`.

## Decisioni architetturali
- **Coordinate normalizzate `0..1`**: garantiscono allineamento identico tra schermi diversi ed export PNG.
- **UI Thread first**: `SharedValue` con `.get()`/`.set()` e `scheduleOnRN` solo a fine gesto.
- **Offline-first + OTA**: persistenza locale SQLite con aggiornamenti JS/asset distribuiti via `expo-updates`.
