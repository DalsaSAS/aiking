-- ============================================================================
-- Bclimb — Schema Supabase Cloud + Account Utente (Username/Password + Sessioni)
-- Istruzioni:
-- 1. Incolla l'intero script nel SQL Editor di Supabase su un nuovo progetto e clicca "Run".
-- 2. Registrati dall'app (tab Home -> Registrati), poi esegui la query commentata
--    in fondo a questo script per promuovere il tuo account ad Admin.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabelle private Account, Sessioni e Stati Personali (ZERO accesso diretto via Data API)
CREATE TABLE IF NOT EXISTS public.cloud_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'friend' CHECK (role IN ('friend', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cloud_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.cloud_users(id) ON DELETE CASCADE,
  device_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '180 days')
);

CREATE TABLE IF NOT EXISTS public.cloud_user_route_states (
  user_id TEXT NOT NULL REFERENCES public.cloud_users(id) ON DELETE CASCADE,
  route_id TEXT NOT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route_id)
);

CREATE INDEX IF NOT EXISTS idx_cloud_users_last_seen_at ON public.cloud_users (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_cloud_sessions_user_id ON public.cloud_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_cloud_user_route_states_user_updated ON public.cloud_user_route_states (user_id, updated_at);

ALTER TABLE public.cloud_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_user_route_states ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cloud_users FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.cloud_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.cloud_user_route_states FROM PUBLIC, anon, authenticated;

-- 2. Tabelle dati condivisi (lettura pubblica SELECT, scrittura SOLO tramite RPC)
CREATE TABLE IF NOT EXISTS public.cloud_walls (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  image_width INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  image_extension TEXT NOT NULL DEFAULT '.jpg',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.cloud_wall_images (
  wall_id INTEGER PRIMARY KEY REFERENCES public.cloud_walls(id) ON DELETE CASCADE,
  image_base64 TEXT NOT NULL,
  image_extension TEXT NOT NULL DEFAULT '.jpg',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cloud_holds (
  id TEXT PRIMARY KEY,
  wall_id INTEGER NOT NULL DEFAULT 1,
  shape_type TEXT NOT NULL CHECK (shape_type IN ('circle', 'polygon')),
  geometry_json JSONB NOT NULL,
  label TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.cloud_routes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('boulder', 'giro')),
  name TEXT NOT NULL,
  grade_font TEXT NOT NULL,
  secondary_grade_font TEXT,
  foot_rule TEXT NOT NULL CHECK (foot_rule IN ('obligated', 'free', 'marked_only')),
  setter_name TEXT,
  notes TEXT,
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_device_id TEXT,
  owner_user_id TEXT REFERENCES public.cloud_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.cloud_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  route_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.cloud_setters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_cloud_holds_updated_at ON public.cloud_holds (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_routes_updated_at ON public.cloud_routes (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_routes_type ON public.cloud_routes (type);
CREATE INDEX IF NOT EXISTS idx_cloud_routes_owner_user_id ON public.cloud_routes (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_cloud_lists_updated_at ON public.cloud_lists (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_setters_updated_at ON public.cloud_setters (updated_at);

-- Row Level Security: solo SELECT pubblico, nessuna scrittura diretta da anon/authenticated
ALTER TABLE public.cloud_walls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_wall_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_setters ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.cloud_walls, public.cloud_wall_images, public.cloud_holds, public.cloud_routes, public.cloud_lists, public.cloud_setters TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.cloud_walls, public.cloud_wall_images, public.cloud_holds, public.cloud_routes, public.cloud_lists, public.cloud_setters FROM anon, authenticated;

DROP POLICY IF EXISTS "Public read cloud_walls" ON public.cloud_walls;
CREATE POLICY "Public read cloud_walls" ON public.cloud_walls
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_wall_images" ON public.cloud_wall_images;
CREATE POLICY "Public read cloud_wall_images" ON public.cloud_wall_images
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_holds" ON public.cloud_holds;
CREATE POLICY "Public read cloud_holds" ON public.cloud_holds
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_routes" ON public.cloud_routes;
CREATE POLICY "Public read cloud_routes" ON public.cloud_routes
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_lists" ON public.cloud_lists;
CREATE POLICY "Public read cloud_lists" ON public.cloud_lists
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_setters" ON public.cloud_setters;
CREATE POLICY "Public read cloud_setters" ON public.cloud_setters
  FOR SELECT TO anon, authenticated USING (true);

-- 3. Helper interno validazione sessione (SECURITY DEFINER, non esposto direttamente)
CREATE OR REPLACE FUNCTION public._resolve_session_user(p_token TEXT)
RETURNS TABLE (
  user_id TEXT,
  username TEXT,
  role TEXT,
  created_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean TEXT;
  v_hash TEXT;
  v_now TIMESTAMPTZ := now();
  v_user_id TEXT;
  v_username TEXT;
  v_role TEXT;
  v_created_at TIMESTAMPTZ;
  v_user_last_seen TIMESTAMPTZ;
  v_session_last_seen TIMESTAMPTZ;
BEGIN
  v_clean := COALESCE(TRIM(p_token), '');
  IF v_clean = '' THEN
    RETURN;
  END IF;

  v_hash := encode(digest(v_clean, 'sha256'), 'hex');

  SELECT
    u.id,
    u.username,
    u.role,
    u.created_at,
    u.last_seen_at,
    s.last_seen_at
  INTO
    v_user_id,
    v_username,
    v_role,
    v_created_at,
    v_user_last_seen,
    v_session_last_seen
  FROM public.cloud_sessions s
  JOIN public.cloud_users u ON u.id = s.user_id
  WHERE s.token_hash = v_hash
    AND s.expires_at > v_now;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_session_last_seen < v_now - interval '1 minute' THEN
    UPDATE public.cloud_sessions
    SET last_seen_at = v_now
    WHERE token_hash = v_hash;
  END IF;

  IF v_user_last_seen < v_now - interval '1 minute' THEN
    UPDATE public.cloud_users
    SET last_seen_at = v_now
    WHERE id = v_user_id;
    v_user_last_seen := v_now;
  END IF;

  user_id := v_user_id;
  username := v_username;
  role := v_role;
  created_at := v_created_at;
  last_seen_at := v_user_last_seen;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_session_user(TEXT) FROM PUBLIC, anon, authenticated;

-- 4. RPC Autenticazione & Utenti
CREATE OR REPLACE FUNCTION public.register_user(
  p_username TEXT,
  p_password TEXT,
  p_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_username TEXT;
  v_username_lower TEXT;
  v_password TEXT;
  v_user_id TEXT;
  v_password_hash TEXT;
  v_token TEXT;
  v_token_hash TEXT;
  v_device_id TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_username := TRIM(COALESCE(p_username, ''));
  IF LENGTH(v_username) < 2 OR LENGTH(v_username) > 30 THEN
    RAISE EXCEPTION 'Il nome utente deve avere tra 2 e 30 caratteri.';
  END IF;

  IF POSITION(',' IN v_username) > 0 THEN
    RAISE EXCEPTION 'Il nome utente non può contenere virgole.';
  END IF;

  v_password := COALESCE(p_password, '');
  IF LENGTH(v_password) < 4 OR LENGTH(v_password) > 72 OR octet_length(v_password) > 72 THEN
    RAISE EXCEPTION 'La password deve avere tra 4 e 72 caratteri.';
  END IF;

  v_username_lower := LOWER(v_username);
  IF EXISTS (SELECT 1 FROM public.cloud_users WHERE username_lower = v_username_lower) THEN
    RAISE EXCEPTION 'Questo nome utente è già in uso.' USING ERRCODE = '23505';
  END IF;

  v_user_id := gen_random_uuid()::text;
  v_password_hash := crypt(v_password, gen_salt('bf', 10));
  v_device_id := NULLIF(TRIM(COALESCE(p_device_id, '')), '');

  BEGIN
    INSERT INTO public.cloud_users (
      id,
      username,
      username_lower,
      password_hash,
      role,
      created_at,
      last_seen_at
    )
    VALUES (
      v_user_id,
      v_username,
      v_username_lower,
      v_password_hash,
      'friend',
      v_now,
      v_now
    );
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Questo nome utente è già in uso.' USING ERRCODE = '23505';
  END;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_token, 'sha256'), 'hex');

  INSERT INTO public.cloud_sessions (
    token_hash,
    user_id,
    device_id,
    created_at,
    last_seen_at,
    expires_at
  )
  VALUES (
    v_token_hash,
    v_user_id,
    v_device_id,
    v_now,
    v_now,
    v_now + interval '180 days'
  );

  RETURN jsonb_build_object(
    'token', v_token,
    'user', jsonb_build_object(
      'id', v_user_id,
      'username', v_username,
      'role', 'friend',
      'createdAt', v_now,
      'lastSeenAt', v_now
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.login_user(
  p_username TEXT,
  p_password TEXT,
  p_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_username_lower TEXT;
  v_password TEXT;
  v_user RECORD;
  v_token TEXT;
  v_token_hash TEXT;
  v_device_id TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_username_lower := LOWER(TRIM(COALESCE(p_username, '')));
  v_password := COALESCE(p_password, '');

  SELECT id, username, password_hash, role, created_at
  INTO v_user
  FROM public.cloud_users
  WHERE username_lower = v_username_lower;

  IF NOT FOUND
     OR v_password = ''
     OR octet_length(v_password) > 72
     OR v_user.password_hash <> crypt(v_password, v_user.password_hash) THEN
    RAISE EXCEPTION 'Nome utente o password non validi.' USING ERRCODE = '42501';
  END IF;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_device_id := NULLIF(TRIM(COALESCE(p_device_id, '')), '');

  DELETE FROM public.cloud_sessions
  WHERE user_id = v_user.id AND expires_at <= v_now;

  INSERT INTO public.cloud_sessions (
    token_hash,
    user_id,
    device_id,
    created_at,
    last_seen_at,
    expires_at
  )
  VALUES (
    v_token_hash,
    v_user.id,
    v_device_id,
    v_now,
    v_now,
    v_now + interval '180 days'
  );

  UPDATE public.cloud_users
  SET last_seen_at = v_now
  WHERE id = v_user.id;

  RETURN jsonb_build_object(
    'token', v_token,
    'user', jsonb_build_object(
      'id', v_user.id,
      'username', v_user.username,
      'role', v_user.role,
      'createdAt', v_user.created_at,
      'lastSeenAt', v_now
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.logout_user(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := COALESCE(TRIM(p_token), '');
  IF v_clean <> '' THEN
    DELETE FROM public.cloud_sessions
    WHERE token_hash = encode(digest(v_clean, 'sha256'), 'hex');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_session(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'user', NULL);
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'user', jsonb_build_object(
      'id', v_user.user_id,
      'username', v_user.username,
      'role', v_user.role,
      'createdAt', v_user.created_at,
      'lastSeenAt', v_user.last_seen_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_cloud_users()
RETURNS TABLE (
  id TEXT,
  username TEXT,
  role TEXT,
  created_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    u.id,
    u.username,
    u.role,
    u.created_at,
    u.last_seen_at
  FROM public.cloud_users u
  ORDER BY u.last_seen_at DESC, LOWER(u.username) ASC;
$$;

-- 5. RPC Stati Personali Tracciati (Chiusi / Preferiti per utente)
CREATE OR REPLACE FUNCTION public.fetch_user_route_states(
  p_token TEXT,
  p_since TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  route_id TEXT,
  is_completed BOOLEAN,
  is_favorite BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    s.route_id,
    s.is_completed,
    s.is_favorite,
    s.updated_at
  FROM public.cloud_user_route_states s
  WHERE s.user_id = v_user.user_id
    AND (p_since IS NULL OR s.updated_at > p_since)
  ORDER BY s.updated_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_user_route_state(
  p_token TEXT,
  p_route_id TEXT,
  p_is_completed BOOLEAN,
  p_is_favorite BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_route_id TEXT;
  v_is_completed BOOLEAN := COALESCE(p_is_completed, false);
  v_is_favorite BOOLEAN := COALESCE(p_is_favorite, false);
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  v_route_id := NULLIF(TRIM(COALESCE(p_route_id, '')), '');
  IF v_route_id IS NULL THEN
    RAISE EXCEPTION 'ID tracciato mancante.';
  END IF;

  INSERT INTO public.cloud_user_route_states (
    user_id,
    route_id,
    is_completed,
    is_favorite,
    updated_at
  )
  VALUES (
    v_user.user_id,
    v_route_id,
    v_is_completed,
    v_is_favorite,
    v_now
  )
  ON CONFLICT (user_id, route_id) DO UPDATE SET
    is_completed = EXCLUDED.is_completed,
    is_favorite = EXCLUDED.is_favorite,
    updated_at = v_now;

  RETURN jsonb_build_object(
    'routeId', v_route_id,
    'isCompleted', v_is_completed,
    'isFavorite', v_is_favorite,
    'updatedAt', v_now
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.merge_user_route_states(
  p_token TEXT,
  p_states JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_item JSONB;
  v_route_id TEXT;
  v_is_completed BOOLEAN;
  v_is_favorite BOOLEAN;
  v_count INTEGER := 0;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  IF p_states IS NULL OR jsonb_typeof(p_states) <> 'array' THEN
    RETURN jsonb_build_object('merged', 0);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_states, '[]'::jsonb))
  LOOP
    v_route_id := NULLIF(TRIM(COALESCE(v_item->>'routeId', '')), '');
    IF v_route_id IS NULL THEN
      CONTINUE;
    END IF;

    v_is_completed := COALESCE((v_item->>'isCompleted')::boolean, false);
    v_is_favorite := COALESCE((v_item->>'isFavorite')::boolean, false);

    INSERT INTO public.cloud_user_route_states (
      user_id,
      route_id,
      is_completed,
      is_favorite,
      updated_at
    )
    VALUES (
      v_user.user_id,
      v_route_id,
      v_is_completed,
      v_is_favorite,
      v_now
    )
    ON CONFLICT (user_id, route_id) DO UPDATE SET
      is_completed = public.cloud_user_route_states.is_completed OR EXCLUDED.is_completed,
      is_favorite = public.cloud_user_route_states.is_favorite OR EXCLUDED.is_favorite,
      updated_at = v_now;

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('merged', v_count);
END;
$$;

-- 6. RPC Gestione Utenti (solo Admin)
CREATE OR REPLACE FUNCTION public.admin_reset_user_password(
  p_token TEXT,
  p_target_user_id TEXT,
  p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller RECORD;
  v_target_id TEXT;
  v_new_password TEXT;
  v_caller_hash TEXT;
BEGIN
  SELECT * INTO v_caller FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può reimpostare le password.' USING ERRCODE = '42501';
  END IF;

  v_target_id := NULLIF(TRIM(COALESCE(p_target_user_id, '')), '');
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'ID utente mancante.';
  END IF;

  v_new_password := COALESCE(p_new_password, '');
  IF LENGTH(v_new_password) < 4 OR LENGTH(v_new_password) > 72 OR octet_length(v_new_password) > 72 THEN
    RAISE EXCEPTION 'La password deve avere tra 4 e 72 caratteri.';
  END IF;

  UPDATE public.cloud_users
  SET password_hash = crypt(v_new_password, gen_salt('bf', 10))
  WHERE id = v_target_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato.';
  END IF;

  IF v_target_id <> v_caller.user_id THEN
    DELETE FROM public.cloud_sessions WHERE user_id = v_target_id;
  ELSE
    v_caller_hash := encode(digest(TRIM(p_token), 'sha256'), 'hex');
    DELETE FROM public.cloud_sessions
    WHERE user_id = v_target_id AND token_hash <> v_caller_hash;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_token TEXT,
  p_target_user_id TEXT,
  p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller RECORD;
  v_target_id TEXT;
  v_role TEXT;
  v_current_role TEXT;
  v_other_admins INTEGER;
BEGIN
  SELECT * INTO v_caller FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può modificare i ruoli.' USING ERRCODE = '42501';
  END IF;

  v_target_id := NULLIF(TRIM(COALESCE(p_target_user_id, '')), '');
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'ID utente mancante.';
  END IF;

  v_role := TRIM(COALESCE(p_role, ''));
  IF v_role NOT IN ('friend', 'admin') THEN
    RAISE EXCEPTION 'Ruolo non valido.';
  END IF;

  IF v_role = 'friend' THEN
    PERFORM id
    FROM public.cloud_users
    WHERE role = 'admin'
    ORDER BY id
    FOR UPDATE;
  END IF;

  SELECT role INTO v_current_role
  FROM public.cloud_users
  WHERE id = v_target_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato.';
  END IF;

  IF v_current_role = 'admin' AND v_role = 'friend' THEN
    SELECT COUNT(*) INTO v_other_admins
    FROM public.cloud_users
    WHERE role = 'admin' AND id <> v_target_id;

    IF v_other_admins < 1 THEN
      RAISE EXCEPTION 'Deve rimanere almeno un Admin attivo.';
    END IF;
  END IF;

  UPDATE public.cloud_users
  SET role = v_role
  WHERE id = v_target_id;

  RETURN jsonb_build_object('id', v_target_id, 'role', v_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_user(
  p_token TEXT,
  p_target_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller RECORD;
  v_target_id TEXT;
  v_target_role TEXT;
  v_other_admins INTEGER;
BEGIN
  SELECT * INTO v_caller FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può eliminare gli utenti.' USING ERRCODE = '42501';
  END IF;

  v_target_id := NULLIF(TRIM(COALESCE(p_target_user_id, '')), '');
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'ID utente mancante.';
  END IF;

  IF v_target_id = v_caller.user_id THEN
    RAISE EXCEPTION 'Non puoi eliminare il tuo stesso account.';
  END IF;

  PERFORM id
  FROM public.cloud_users
  WHERE role = 'admin'
  ORDER BY id
  FOR UPDATE;

  SELECT role INTO v_target_role
  FROM public.cloud_users
  WHERE id = v_target_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato.';
  END IF;

  IF v_target_role = 'admin' THEN
    SELECT COUNT(*) INTO v_other_admins
    FROM public.cloud_users
    WHERE role = 'admin' AND id <> v_target_id;

    IF v_other_admins < 1 THEN
      RAISE EXCEPTION 'Deve rimanere almeno un Admin attivo.';
    END IF;
  END IF;

  DELETE FROM public.cloud_users
  WHERE id = v_target_id;

  RETURN jsonb_build_object('id', v_target_id, 'deleted', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_rename_user(
  p_token TEXT,
  p_target_user_id TEXT,
  p_new_username TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller RECORD;
  v_target_id TEXT;
  v_new_username TEXT;
  v_new_lower TEXT;
  v_old_username TEXT;
  v_old_lower TEXT;
  v_now TIMESTAMPTZ := now();
  v_route RECORD;
  v_raw_token TEXT;
  v_token TEXT;
  v_token_lower TEXT;
  v_tokens TEXT[];
  v_seen TEXT[];
  v_changed BOOLEAN;
  v_next_setter TEXT;
  v_updated_routes INTEGER := 0;
BEGIN
  SELECT * INTO v_caller FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può rinominare gli utenti.' USING ERRCODE = '42501';
  END IF;

  v_target_id := NULLIF(TRIM(COALESCE(p_target_user_id, '')), '');
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'ID utente mancante.';
  END IF;

  v_new_username := TRIM(COALESCE(p_new_username, ''));
  IF LENGTH(v_new_username) < 2 OR LENGTH(v_new_username) > 30 THEN
    RAISE EXCEPTION 'Il nome utente deve avere tra 2 e 30 caratteri.';
  END IF;

  IF POSITION(',' IN v_new_username) > 0 THEN
    RAISE EXCEPTION 'Il nome utente non può contenere virgole.';
  END IF;

  SELECT username, username_lower
  INTO v_old_username, v_old_lower
  FROM public.cloud_users
  WHERE id = v_target_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato.';
  END IF;

  v_new_lower := LOWER(v_new_username);
  IF EXISTS (
    SELECT 1
    FROM public.cloud_users
    WHERE username_lower = v_new_lower
      AND id <> v_target_id
  ) THEN
    RAISE EXCEPTION 'Questo nome utente è già in uso.' USING ERRCODE = '23505';
  END IF;

  IF v_new_username = v_old_username THEN
    RETURN jsonb_build_object(
      'id', v_target_id,
      'username', v_new_username,
      'updatedRoutes', 0
    );
  END IF;

  BEGIN
    UPDATE public.cloud_users
    SET username = v_new_username,
        username_lower = v_new_lower
    WHERE id = v_target_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Questo nome utente è già in uso.' USING ERRCODE = '23505';
  END;

  FOR v_route IN
    SELECT id, setter_name
    FROM public.cloud_routes
    WHERE setter_name IS NOT NULL
      AND TRIM(setter_name) <> ''
      AND (
        owner_user_id = v_target_id
        OR POSITION(v_old_lower IN LOWER(setter_name)) > 0
      )
    ORDER BY id
    FOR UPDATE
  LOOP
    v_changed := false;
    v_tokens := ARRAY[]::TEXT[];
    v_seen := ARRAY[]::TEXT[];

    FOREACH v_raw_token IN ARRAY string_to_array(v_route.setter_name, ',')
    LOOP
      v_token := TRIM(COALESCE(v_raw_token, ''));
      IF v_token = '' THEN
        CONTINUE;
      END IF;

      IF LOWER(v_token) = v_old_lower THEN
        v_token := v_new_username;
        v_changed := true;
      END IF;

      v_token_lower := LOWER(v_token);
      IF NOT (v_token_lower = ANY(v_seen)) THEN
        v_seen := array_append(v_seen, v_token_lower);
        v_tokens := array_append(v_tokens, v_token);
      END IF;
    END LOOP;

    IF v_changed THEN
      v_next_setter := NULLIF(array_to_string(v_tokens, ', '), '');
      UPDATE public.cloud_routes
      SET setter_name = v_next_setter,
          updated_at = v_now
      WHERE id = v_route.id;

      v_updated_routes := v_updated_routes + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_target_id,
    'username', v_new_username,
    'oldUsername', v_old_username,
    'updatedRoutes', v_updated_routes
  );
END;
$$;

-- 7. RPC Pubblica: crea o modifica un tracciato (Amico: propri giri; Admin: tutti)
CREATE OR REPLACE FUNCTION public.upsert_cloud_route(
  p_token TEXT,
  p_device_id TEXT,
  p_route JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_id TEXT;
  v_existing_owner_device TEXT;
  v_existing_owner_user TEXT;
  v_owner_device TEXT;
  v_owner_user TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  v_id := NULLIF(TRIM(COALESCE(p_route->>'id', '')), '');
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'ID tracciato mancante.';
  END IF;

  SELECT owner_device_id, owner_user_id
  INTO v_existing_owner_device, v_existing_owner_user
  FROM public.cloud_routes
  WHERE id = v_id
  FOR UPDATE;

  IF FOUND AND v_user.role <> 'admin' THEN
    IF v_existing_owner_user IS NOT NULL THEN
      IF v_existing_owner_user <> v_user.user_id THEN
        RAISE EXCEPTION 'Puoi modificare solo i tracciati creati dal tuo account.' USING ERRCODE = '42501';
      END IF;
    ELSIF v_existing_owner_device IS NOT NULL AND v_existing_owner_device <> COALESCE(p_device_id, '') THEN
      RAISE EXCEPTION 'Puoi modificare solo i tracciati creati dal tuo account.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_owner_device := COALESCE(
    v_existing_owner_device,
    NULLIF(TRIM(COALESCE(p_route->>'ownerDeviceId', '')), ''),
    NULLIF(TRIM(COALESCE(p_device_id, '')), '')
  );

  IF v_existing_owner_user IS NOT NULL THEN
    v_owner_user := v_existing_owner_user;
  ELSIF v_user.role = 'admin'
        AND v_owner_device IS NOT NULL
        AND v_owner_device <> COALESCE(NULLIF(TRIM(COALESCE(p_device_id, '')), ''), '') THEN
    v_owner_user := NULL;
  ELSE
    v_owner_user := v_user.user_id;
  END IF;

  INSERT INTO public.cloud_routes (
    id,
    type,
    name,
    grade_font,
    secondary_grade_font,
    foot_rule,
    setter_name,
    notes,
    steps_json,
    owner_device_id,
    owner_user_id,
    created_at,
    updated_at,
    deleted_at
  )
  VALUES (
    v_id,
    p_route->>'type',
    p_route->>'name',
    p_route->>'gradeFont',
    NULLIF(TRIM(COALESCE(p_route->>'secondaryGradeFont', '')), ''),
    p_route->>'footRule',
    NULLIF(TRIM(COALESCE(p_route->>'setterName', '')), ''),
    NULLIF(COALESCE(p_route->>'notes', ''), ''),
    COALESCE(p_route->'steps', '[]'::jsonb),
    v_owner_device,
    v_owner_user,
    COALESCE((p_route->>'createdAt')::timestamptz, v_now),
    v_now,
    NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    type = EXCLUDED.type,
    name = EXCLUDED.name,
    grade_font = EXCLUDED.grade_font,
    secondary_grade_font = EXCLUDED.secondary_grade_font,
    foot_rule = EXCLUDED.foot_rule,
    setter_name = EXCLUDED.setter_name,
    notes = EXCLUDED.notes,
    steps_json = EXCLUDED.steps_json,
    owner_device_id = COALESCE(public.cloud_routes.owner_device_id, EXCLUDED.owner_device_id),
    owner_user_id = COALESCE(public.cloud_routes.owner_user_id, EXCLUDED.owner_user_id),
    updated_at = v_now,
    deleted_at = NULL;

  RETURN jsonb_build_object(
    'id', v_id,
    'ownerDeviceId', v_owner_device,
    'ownerUserId', v_owner_user,
    'updatedAt', v_now
  );
END;
$$;

-- 8. RPC Pubblica: elimina (soft-delete) un tracciato (Amico: propri giri; Admin: tutti)
CREATE OR REPLACE FUNCTION public.delete_cloud_route(
  p_token TEXT,
  p_device_id TEXT,
  p_route_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_existing_owner_device TEXT;
  v_existing_owner_user TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  SELECT owner_device_id, owner_user_id
  INTO v_existing_owner_device, v_existing_owner_user
  FROM public.cloud_routes
  WHERE id = p_route_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('id', p_route_id, 'deletedAt', v_now);
  END IF;

  IF v_user.role <> 'admin' THEN
    IF v_existing_owner_user IS NOT NULL THEN
      IF v_existing_owner_user <> v_user.user_id THEN
        RAISE EXCEPTION 'Puoi eliminare solo i tracciati creati dal tuo account.' USING ERRCODE = '42501';
      END IF;
    ELSIF v_existing_owner_device IS NOT NULL AND v_existing_owner_device <> COALESCE(p_device_id, '') THEN
      RAISE EXCEPTION 'Puoi eliminare solo i tracciati creati dal tuo account.' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.cloud_routes
  SET deleted_at = v_now, updated_at = v_now
  WHERE id = p_route_id;

  RETURN jsonb_build_object('id', p_route_id, 'deletedAt', v_now);
END;
$$;

-- 9. RPC Solo Admin: aggiorna muro e relativa foto
CREATE OR REPLACE FUNCTION public.upsert_cloud_wall(
  p_token TEXT,
  p_id INTEGER,
  p_name TEXT,
  p_image_width INTEGER,
  p_image_height INTEGER,
  p_image_base64 TEXT,
  p_image_extension TEXT DEFAULT '.jpg'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_now TIMESTAMPTZ := now();
  v_ext TEXT := COALESCE(NULLIF(TRIM(p_image_extension), ''), '.jpg');
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può modificare le foto del muro.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.cloud_walls (id, name, image_width, image_height, image_extension, updated_at, deleted_at)
  VALUES (p_id, p_name, p_image_width, p_image_height, v_ext, v_now, NULL)
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    image_width = EXCLUDED.image_width,
    image_height = EXCLUDED.image_height,
    image_extension = EXCLUDED.image_extension,
    updated_at = v_now,
    deleted_at = NULL;

  IF p_image_base64 IS NOT NULL AND LENGTH(p_image_base64) > 0 THEN
    INSERT INTO public.cloud_wall_images (wall_id, image_base64, image_extension, updated_at)
    VALUES (p_id, p_image_base64, v_ext, v_now)
    ON CONFLICT (wall_id) DO UPDATE SET
      image_base64 = EXCLUDED.image_base64,
      image_extension = EXCLUDED.image_extension,
      updated_at = v_now;
  END IF;

  RETURN jsonb_build_object('id', p_id, 'updatedAt', v_now);
END;
$$;

-- 10. RPC Solo Admin: rimuove muro secondario (id = 2)
CREATE OR REPLACE FUNCTION public.delete_cloud_secondary_wall(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può rimuovere il muro secondario.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cloud_walls
  SET deleted_at = v_now, updated_at = v_now
  WHERE id = 2;

  DELETE FROM public.cloud_wall_images WHERE wall_id = 2;

  UPDATE public.cloud_holds
  SET deleted_at = v_now, updated_at = v_now
  WHERE wall_id = 2 AND deleted_at IS NULL;

  RETURN jsonb_build_object('id', 2, 'deletedAt', v_now);
END;
$$;

-- 11. RPC Solo Admin: sincronizza l'elenco completo delle prese mappate
CREATE OR REPLACE FUNCTION public.replace_cloud_holds(
  p_token TEXT,
  p_holds JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_now TIMESTAMPTZ := now();
  v_item JSONB;
  v_ids TEXT[] := ARRAY[]::TEXT[];
  v_count INTEGER := 0;
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può modificare le prese del muro.' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_holds, '[]'::jsonb))
  LOOP
    v_ids := array_append(v_ids, v_item->>'id');
    v_count := v_count + 1;

    INSERT INTO public.cloud_holds (id, wall_id, shape_type, geometry_json, label, updated_at, deleted_at)
    VALUES (
      v_item->>'id',
      COALESCE((v_item->>'wallId')::integer, 1),
      v_item->>'shapeType',
      v_item->'geometry',
      NULLIF(COALESCE(v_item->>'label', ''), ''),
      v_now,
      NULL
    )
    ON CONFLICT (id) DO UPDATE SET
      wall_id = EXCLUDED.wall_id,
      shape_type = EXCLUDED.shape_type,
      geometry_json = EXCLUDED.geometry_json,
      label = EXCLUDED.label,
      updated_at = v_now,
      deleted_at = NULL;
  END LOOP;

  UPDATE public.cloud_holds
  SET deleted_at = v_now, updated_at = v_now
  WHERE deleted_at IS NULL AND NOT (id = ANY(v_ids));

  RETURN jsonb_build_object('count', v_count, 'updatedAt', v_now);
END;
$$;

-- 12. RPC Solo Admin: crea o aggiorna una lista di tracciati
CREATE OR REPLACE FUNCTION public.upsert_cloud_list(
  p_token TEXT,
  p_list JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_id TEXT;
  v_name TEXT;
  v_route_ids JSONB;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può gestire le liste.' USING ERRCODE = '42501';
  END IF;

  v_id := NULLIF(TRIM(COALESCE(p_list->>'id', '')), '');
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'ID lista mancante.';
  END IF;

  v_name := NULLIF(TRIM(COALESCE(p_list->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Nome lista mancante.';
  END IF;

  v_route_ids := CASE
    WHEN jsonb_typeof(p_list->'routeIds') = 'array' THEN p_list->'routeIds'
    ELSE '[]'::jsonb
  END;

  INSERT INTO public.cloud_lists (
    id,
    name,
    route_ids_json,
    created_at,
    updated_at,
    deleted_at
  )
  VALUES (
    v_id,
    v_name,
    v_route_ids,
    COALESCE((p_list->>'createdAt')::timestamptz, v_now),
    v_now,
    NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    route_ids_json = EXCLUDED.route_ids_json,
    updated_at = v_now,
    deleted_at = NULL;

  RETURN jsonb_build_object(
    'id', v_id,
    'updatedAt', v_now
  );
END;
$$;

-- 13. RPC Solo Admin: elimina (soft-delete) una lista di tracciati
CREATE OR REPLACE FUNCTION public.delete_cloud_list(
  p_token TEXT,
  p_list_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può eliminare le liste.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cloud_lists
  SET deleted_at = v_now, updated_at = v_now
  WHERE id = p_list_id;

  RETURN jsonb_build_object(
    'id', p_list_id,
    'deletedAt', v_now
  );
END;
$$;

-- 14. RPC Solo Admin: aggiunge o aggiorna un tracciatore condiviso (non registrato)
CREATE OR REPLACE FUNCTION public.upsert_cloud_setter(
  p_token TEXT,
  p_setter JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_id TEXT;
  v_name TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può gestire i tracciatori.' USING ERRCODE = '42501';
  END IF;

  v_id := NULLIF(TRIM(COALESCE(p_setter->>'id', '')), '');
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'ID tracciatore mancante.';
  END IF;

  v_name := NULLIF(TRIM(COALESCE(p_setter->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Nome tracciatore mancante.';
  END IF;

  IF POSITION(',' IN v_name) > 0 THEN
    RAISE EXCEPTION 'Il nome del tracciatore non può contenere virgole.';
  END IF;

  INSERT INTO public.cloud_setters (
    id,
    name,
    created_at,
    updated_at,
    deleted_at
  )
  VALUES (
    v_id,
    v_name,
    COALESCE((p_setter->>'createdAt')::timestamptz, v_now),
    v_now,
    NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    updated_at = v_now,
    deleted_at = NULL;

  RETURN jsonb_build_object(
    'id', v_id,
    'updatedAt', v_now
  );
END;
$$;

-- 15. RPC Solo Admin: rimuove (soft-delete) un tracciatore condiviso
CREATE OR REPLACE FUNCTION public.delete_cloud_setter(
  p_token TEXT,
  p_setter_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;
  IF v_user.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo l''Admin può eliminare i tracciatori.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cloud_setters
  SET deleted_at = v_now, updated_at = v_now
  WHERE id = p_setter_id;

  RETURN jsonb_build_object(
    'id', p_setter_id,
    'deletedAt', v_now
  );
END;
$$;

-- 16. RPC Pubblica (Amico / Admin): assegna il grado definitivo a un progetto (?)
CREATE OR REPLACE FUNCTION public.grade_cloud_project(
  p_token TEXT,
  p_route_id TEXT,
  p_grade_font TEXT,
  p_secondary_grade_font TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_valid_grades CONSTANT TEXT[] := ARRAY[
    '4', '4+', '5', '5+',
    '6A', '6A+', '6B', '6B+', '6C', '6C+',
    '7A', '7A+', '7B', '7B+', '7C', '7C+',
    '8A', '8A+', '8B', '8B+', '8C', '8C+'
  ];
  v_user RECORD;
  v_type TEXT;
  v_current_grade TEXT;
  v_current_secondary TEXT;
  v_next_grade TEXT;
  v_next_secondary TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_user FROM public._resolve_session_user(p_token);
  IF NOT FOUND OR v_user.role NOT IN ('friend', 'admin') THEN
    RAISE EXCEPTION 'Sessione non valida o scaduta.' USING ERRCODE = '42501';
  END IF;

  SELECT type, grade_font, secondary_grade_font
  INTO v_type, v_current_grade, v_current_secondary
  FROM public.cloud_routes
  WHERE id = p_route_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tracciato non trovato.';
  END IF;

  IF v_current_grade <> '?' AND COALESCE(v_current_secondary, '') <> '?' THEN
    RAISE EXCEPTION 'Questo tracciato è già stato gradato.' USING ERRCODE = '42501';
  END IF;

  v_next_grade := NULLIF(TRIM(COALESCE(p_grade_font, '')), '');
  v_next_secondary := NULLIF(TRIM(COALESCE(p_secondary_grade_font, '')), '');

  IF v_next_grade IS NULL OR NOT (v_next_grade = ANY(v_valid_grades)) THEN
    RAISE EXCEPTION 'Seleziona un grado valido diverso da ?.';
  END IF;

  IF v_type <> 'giro' OR v_next_secondary = v_next_grade THEN
    v_next_secondary := NULL;
  END IF;

  IF v_next_secondary IS NOT NULL AND NOT (v_next_secondary = ANY(v_valid_grades)) THEN
    RAISE EXCEPTION 'Seleziona un grado valido diverso da ?.';
  END IF;

  IF v_user.role <> 'admin' AND v_current_grade <> '?' AND v_next_grade <> v_current_grade THEN
    RAISE EXCEPTION 'Puoi assegnare solo il grado mancante (?).' USING ERRCODE = '42501';
  END IF;

  IF v_user.role <> 'admin'
     AND v_current_secondary IS NOT NULL
     AND v_current_secondary <> '?'
     AND COALESCE(v_next_secondary, '') <> v_current_secondary
     AND NOT (v_next_secondary IS NULL AND v_next_grade = v_current_secondary) THEN
    RAISE EXCEPTION 'Puoi assegnare solo il grado mancante (?).' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cloud_routes
  SET
    grade_font = v_next_grade,
    secondary_grade_font = v_next_secondary,
    updated_at = v_now
  WHERE id = p_route_id;

  RETURN jsonb_build_object(
    'id', p_route_id,
    'gradeFont', v_next_grade,
    'secondaryGradeFont', v_next_secondary,
    'updatedAt', v_now
  );
END;
$$;

-- 17. Permessi di esecuzione RPC (principio del privilegio minimo)
REVOKE ALL ON FUNCTION public.register_user(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.login_user(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logout_user(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_session(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_cloud_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fetch_user_route_states(TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_user_route_state(TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.merge_user_route_states(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_reset_user_password(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_user_role(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_user(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_rename_user(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_cloud_route(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_route(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_cloud_wall(TEXT, INTEGER, TEXT, INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_secondary_wall(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_cloud_holds(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_cloud_list(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_list(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_cloud_setter(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_setter(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grade_cloud_project(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.register_user(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_user(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.logout_user(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_session(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_cloud_users() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fetch_user_route_states(TEXT, TIMESTAMPTZ) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_user_route_state(TEXT, TEXT, BOOLEAN, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_user_route_states(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_user_password(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_user(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_route(TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_route(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_wall(TEXT, INTEGER, TEXT, INTEGER, INTEGER, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_secondary_wall(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_cloud_holds(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_list(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_list(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_setter(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_setter(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grade_cloud_project(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Dopo esserti registrato in app, esegui questa riga per diventare Admin:
-- UPDATE public.cloud_users SET role = 'admin' WHERE username_lower = LOWER('TUO_USERNAME');
