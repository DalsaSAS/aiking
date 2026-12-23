<!-- REGOLE AI: documento on-demand. Non leggere di default. Aggiorna solo su richiesta o via skill aggiorna-docs usando git diff. -->
# Architettura — Bclimb

## Struttura cartelle
```text
├── .github/workflows/
│   └── build-ios-ipa.yml                # Workflow macOS per .ipa unsigned (AltStore)
├── supabase/
│   ├── schema.sql                       # Schema completo tabelle cloud, RLS, account/sessioni pgcrypto e RPC token-authenticated
│   ├── migration-home-lists-members.sql # Migrazione idempotente per cloud_lists e cloud_members (storica)
│   ├── migration-cloud-setters.sql      # Migrazione idempotente per cloud_setters (tracciatori ospiti Admin)
│   ├── migration-project-grade.sql      # Migrazione idempotente per RPC grade_cloud_project (grado ?)
│   └── migration-user-accounts.sql      # Migrazione idempotente per account utenti, sessioni, stati per utente e RPC Admin
├── assets/
│   └── seed/wall-seed.json              # Seed 3 muri (principale, destro, sinistro) + 662 prese + 12 tracciati
├── src/
│   ├── app/
│   │   ├── (tabs)/                      # Tab bar: index (Home), boulder, giri, wall
│   │   ├── api/analyze-route-photo+api.ts # API Route EAS Hosting (verifica sessione via verify_session + Gemini Interactions API)
│   │   ├── +html.tsx                    # Document SSR/Web (useServerDocumentContext, PWA, blocco zoom pagina)
│   │   └── *.tsx                        # Rotte stack/modali: wall-mapper, route-editor, route-viewer, collection, lists, list-detail
│   ├── cloud/                           # Config Supabase/API, client REST/RPC, photo-import-client, permessi e sync-service
│   ├── components/
│   │   ├── wall-canvas/                 # Canvas 3 muri (Pinch/Pan/Swipe/Lasso + Web pointer/wheel zoom), HoldOverlay, ExportPoster
│   │   ├── add-to-list-modal.tsx        # Modale Admin per aggiungere/rimuovere un tracciato dalle Liste
│   │   ├── cloud-sync-card.tsx          # Card Cloud Condiviso (account attivo/Esci, link Home Accedi/Registrati, coda offline, sync)
│   │   ├── grade-range-wheel.tsx        # Selettore a doppia ruota intervallo gradi Font reali (4..8C+)
│   │   ├── route-card.tsx               # Card memoizzata per FlashList (avatar masso/parete, Link.Menu, azioni lista)
│   │   ├── route-filters-modal.tsx      # Modale filtri scuro full-screen (gradi, ordina, tracciatori, prese, Solo progetti ?)
│   │   ├── route-viewer-sheet.tsx       # Pannello inferiore scuro del visualizzatore (grado/Grada ?, Chiuso, pillole, note)
│   │   └── step-rule-editor-modal.tsx   # Form regole singolo movimento (StepRuleForm)
│   ├── screens/                         # home, home-collection, route-lists, route-list-detail, route-list, wall-settings, wall-mapper, route-editor, route-viewer, shared/
│   ├── db/                              # Adattatori offline-first: SQLite (database.ts/repository.ts) e Web IndexedDB (*.web.ts)
│   ├── utils/                           # Helper puri (geometry, font-grades, route-filters, setters, backup, photo-route-import, pending-route-draft) + *.test.ts
│   ├── types/                           # Modelli dominio TypeScript (Wall, Hold, Route, RouteList, CloudMember, CloudSetter, UserRouteState, ecc.)
│   ├── constants.ts                     # ID muri (1 principale, 2 destro, 3 sinistro) e label dominio
│   └── theme.ts                         # Colori semantici Light (#EAEDF2) / Dark (#0B0F17) + ruoli prese
├── app.json                             # Config Expo (Bclimb), web.output="server", iOS/Android e EAS Update
├── eas.json                             # Profili EAS Build (incl. android-apk) / Update
├── tsconfig.json                        # Alias @/* -> ./src/*
└── package.json
```

## Punti d'ingresso
- `src/app/_layout.tsx`: root con `GestureHandlerRootView`, `SafeAreaProvider`, `ThemeProvider` (auto chiaro/scuro), fallback `Alert.alert` su Web, blocco verticale globale (`PORTRAIT_UP`), bootstrap DB offline (`initDatabase`) con auto-sync cloud in background (`syncWithCloud`) e `Stack` su `(tabs)` + schermi full-screen (`wall-mapper`, `route-editor`, `route-viewer`, `collection`, `lists`, `list-detail`).
- `src/app/(tabs)/_layout.tsx`: 4 tab `index` (**Home**, schermata iniziale), `boulder` (**Boulder**), `giri` (**Giri**), `wall` (**Muro**) con tab bar scura (`#181A20`) e voce attiva rosso cremisi (`#EC1C3E`).

## Componenti e flusso principale
1. **Home, Account & Utenti registrati (`home`, `home-collection`, `route-lists`, `route-list-detail`)**: griglia 2×2 stile foto con icone illustrate (`home-doodle-icons.tsx`) per **Preferiti**, **Chiusi**, **Liste** e **Creati da me** (basato sul tag `setterName` tramite `isRouteCreatedBySetter` / `routeHasSetter`, supportando anche tracciati con più tracciatori). Se l'utente è `viewer`, compare la card **Accedi | Registrati** (Username + Password, senza codice invito né email); quando loggato compare una barra account compatta con **Esci**. Sotto compare l'elenco **Utenti registrati** (`list_cloud_users`, una voce per account, esclusi i tracciatori ospiti `cloud_setters`), dove l'**Admin** ha il menu **`•••`** per *Reimposta password*, *Promuovi/Rimuovi Admin* ed *Elimina account*. Le **Liste** sono visibili a tutti ma gestibili **solo da Admin** (da dettaglio lista e da `AddToListModal`).
2. **Gestione 3 muri & Import AI (`wall-settings`, `wall-mapper`, `wall-seed.json`)**: layout orizzontale `[Sinistro (id=3)] [Principale (id=1)] [Destro (id=2)]`; i pannelli laterali sono sempre visibili in creazione, mappatura e filtro prese, e mostrati in visualizzazione/poster solo se usati dal tracciato. In **Muro** la voce **Importa Giro da Foto (AI)** (tutti gli utenti registrati `friend`/`admin`, verificati lato server via `verify_session`) invia la foto del foglio cartaceo + foto riferimento muro 1 a `/api/analyze-route-photo` (`gemini-helium`, `store: false`), raddrizza automaticamente rotazioni/prospettiva tramite omografia 2D (`photo-route-import.ts`), aggancia le prese mappate e apre `route-editor` precompilato.
3. **Tracciatura (`route-editor` + `StepRuleForm`)**: nome, grado Font (incluso grado progetto **`?`** `#64748B` su 1° e/o 2° grado per i Giri, es. `7A-?`, e doppio top `7A-7B`), **tracciatori multipli** (modale checkbox popolato da utenti registrati + tracciatori ospiti `cloud_setters` condivisi, con aggiunta/rimozione ospiti riservata all'Admin; salvataggio retrocompatibile separato da virgola in `setterName` via `setters.ts`), salvataggio `ownerUserId`, regola piedi (`obligated` / `free` / `marked_only`) e area `Commenti / Note` (`notes`); selezione prese mappate o disegno libero (su Web via Pointer Events nativi + SVG live), multi-passaggio (`3 · 14`), ruolo (incluso `kneebar`), arto e accoppio.
4. **Lista & Filtri (`route-list` + `RouteFiltersModal`)**: ricerca testuale + modale filtri scuro full-screen con doppia ruota gradi reali `4..8C+` (`GradeRangeWheel`), switch dedicato **`Solo progetti (?)`** (che attenua la ruota), ordinamento (`Dal più facile` / `Dal più difficile`, con i progetti puri `?` sempre in fondo), selezione multipla tracciatori (split per singolo nome da `listSetters`), filtro interattivo per prese sul muro (`AND`/`OR`) e switch (`Non chiusi`, `Preferiti`, `Chiusi`, `Creati da me`). Di default (range `4..8C+`) i progetti `?` sono inclusi; restringendo la ruota i `?` puri vengono esclusi.
5. **Visualizzazione, Gradazione Progetti & Export (`route-viewer` + `RouteViewerSheet`)**: top bar colorata per fascia grado (`#64748B` per `?`), box grado cliccabile + pillola rapida **`Grada`** (visibili a qualsiasi utente registrato `friend`/`admin` finché il tracciato ha almeno un `?`, con salvataggio immediato senza conferma tramite `grade_cloud_project`), menu `•••` (Modifica, Grada, Aggiungi a lista per Admin, PNG, JSON, Elimina), zoom/pan su UI thread (su Web zoom interno al canvas con rotellina/trackpad/pinch e controlli `−`/`+`, lasciando i modali al 100%), swipe orizzontale a zoom `1×`, Fullscreen con rotazione orizzontale automatica (`expo-screen-orientation`), maschera SVG `evenodd` (~40%), etichette ancorate (`layoutHoldBadges`), export PNG (`react-native-view-shot`) e backup JSON.
6. **Cloud Condiviso (`src/cloud/*` + `CloudSyncCard`)**: sincronizzazione offline-first su Supabase con lettura pubblica dei tracciati/muri e scrittura autenticata via token di sessione (`cloud_sessions` SHA-256 + `cloud_users` bcrypt via `pgcrypto`): `friend` modifica/elimina i propri giri da qualsiasi dispositivo (`owner_user_id`, con fallback legacy `owner_device_id`), grada progetti `?` e sincronizza i propri `Chiuso ✓` e `Preferito ♥` (`cloud_user_route_states`, con merge `OR` al primo login e coda offline `route_state`); `admin` gestisce anche muri, prese, liste, tracciatori ospiti e account utenti.

## Interfacce e dati chiave
- **Persistenza offline (SQLite `expo-sqlite` su native, IndexedDB `database.web.ts` su Web)**: `wall` (id `1`, `2`, `3`), `holds`, `routes` (`type`, `grade_font`, `secondary_grade_font`, `foot_rule`, `setter_name`, `owner_device_id`, `owner_user_id`, `updated_at`, `is_completed`, `is_favorite`), `route_steps`, `route_lists` (`id`, `name`, `route_ids_json`, `created_at`, `updated_at`), `cloud_members` (cache utenti registrati), `cloud_setters` (`id`, `name`, `created_at`, `updated_at`), `cloud_settings` (`deviceId`, `sessionToken`, `userId`, `username`, `role`, `defaultSetterName`, `lastSyncedAt`) e `sync_queue` (incluse azioni `grade` e `route_state`).
- **Supabase (`supabase/schema.sql`)**: tabelle pubbliche RLS solo `SELECT` (`cloud_walls`, `cloud_wall_images`, `cloud_holds`, `cloud_routes` con `owner_user_id`, `cloud_lists`, `cloud_setters`), tabelle private `REVOKE ALL` (`cloud_users`, `cloud_sessions`, `cloud_user_route_states`) e RPC `SECURITY DEFINER SET search_path = public, extensions` (`register_user`, `login_user`, `logout_user`, `verify_session`, `list_cloud_users`, `fetch_user_route_states`, `upsert_user_route_state`, `merge_user_route_states`, `admin_reset_user_password`, `admin_set_user_role`, `admin_delete_user`, `upsert_cloud_route`, `delete_cloud_route`, `grade_cloud_project`, `upsert_cloud_wall`, `delete_cloud_secondary_wall`, `replace_cloud_holds`, `upsert_cloud_list`, `delete_cloud_list`, `upsert_cloud_setter`, `delete_cloud_setter`).

## Decisioni architetturali
- **Coordinate normalizzate `0..1` per pannello muro**: garantiscono allineamento identico tra schermi diversi, layout a 1/2/3 muri ed export PNG.
- **UI Thread su Native + Web DOM Events mirati**: `SharedValue` e gesti nativi su iOS/Android; Pointer Events e `wheel`/pinch dedicati su Web per disegno libero fluido e zoom confinato al solo muro.
- **Offline-first + EAS Hosting Server + OTA**: persistenza locale (SQLite / IndexedDB), API route server-side per segreti (`GEMINI_API_KEY` con visibilità `sensitive` su EAS) e aggiornamenti JS/asset distribuiti via `expo-updates`.
