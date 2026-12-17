-- ============================================================================
-- Bclimb — Schema Supabase Cloud + Sicurezza 2-PIN (Amici / Admin)
-- Istruzioni:
-- 1. Sostituisci i due PIN qui sotto ('1234' e '9999') con quelli che scegli.
-- 2. Incolla l'intero script nel SQL Editor di Supabase e clicca "Run".
-- ============================================================================

-- 1. Tabella segreta per i PIN (ZERO accesso pubblico via Data API)
CREATE TABLE IF NOT EXISTS public.app_secrets (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_secrets FROM PUBLIC, anon, authenticated;

-- >>> PERSONALIZZA QUI I TUOI 2 PIN <<<
INSERT INTO public.app_secrets (key, value)
VALUES
  ('friend_pin', '1234'),
  ('admin_pin', '9999')
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  updated_at = now();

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_cloud_holds_updated_at ON public.cloud_holds (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_routes_updated_at ON public.cloud_routes (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_routes_type ON public.cloud_routes (type);

-- Row Level Security: solo SELECT pubblico, nessuna scrittura diretta da anon/authenticated
ALTER TABLE public.cloud_walls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_wall_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_routes ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.cloud_walls, public.cloud_wall_images, public.cloud_holds, public.cloud_routes TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.cloud_walls, public.cloud_wall_images, public.cloud_holds, public.cloud_routes FROM anon, authenticated;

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

-- 3. Helper interno validazione PIN (SECURITY DEFINER, non esposto direttamente)
CREATE OR REPLACE FUNCTION public._resolve_pin_role(p_pin TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin TEXT;
  v_friend TEXT;
  v_clean TEXT;
BEGIN
  v_clean := COALESCE(TRIM(p_pin), '');
  IF v_clean = '' THEN
    RETURN 'invalid';
  END IF;

  SELECT value INTO v_admin FROM public.app_secrets WHERE key = 'admin_pin';
  IF v_admin IS NOT NULL AND v_clean = v_admin THEN
    RETURN 'admin';
  END IF;

  SELECT value INTO v_friend FROM public.app_secrets WHERE key = 'friend_pin';
  IF v_friend IS NOT NULL AND v_clean = v_friend THEN
    RETURN 'friend';
  END IF;

  RETURN 'invalid';
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_pin_role(TEXT) FROM PUBLIC, anon, authenticated;

-- 4. RPC Pubblica: verifica PIN -> 'admin' | 'friend' | 'invalid'
CREATE OR REPLACE FUNCTION public.verify_pin(p_pin TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public._resolve_pin_role(p_pin);
$$;

-- 5. RPC Pubblica: crea o modifica un tracciato (Amico: propri giri; Admin: tutti)
CREATE OR REPLACE FUNCTION public.upsert_cloud_route(
  p_pin TEXT,
  p_device_id TEXT,
  p_route JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_id TEXT;
  v_existing_owner TEXT;
  v_owner TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role = 'invalid' THEN
    RAISE EXCEPTION 'PIN non valido.' USING ERRCODE = '42501';
  END IF;

  v_id := NULLIF(TRIM(COALESCE(p_route->>'id', '')), '');
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'ID tracciato mancante.';
  END IF;

  SELECT owner_device_id INTO v_existing_owner
  FROM public.cloud_routes
  WHERE id = v_id;

  IF FOUND AND v_role <> 'admin' THEN
    IF v_existing_owner IS NOT NULL AND v_existing_owner <> COALESCE(p_device_id, '') THEN
      RAISE EXCEPTION 'Puoi modificare solo i tracciati creati da questo dispositivo.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_owner := COALESCE(
    NULLIF(TRIM(COALESCE(p_route->>'ownerDeviceId', '')), ''),
    v_existing_owner,
    NULLIF(TRIM(COALESCE(p_device_id, '')), '')
  );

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
    v_owner,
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
    updated_at = v_now,
    deleted_at = NULL;

  RETURN jsonb_build_object(
    'id', v_id,
    'ownerDeviceId', v_owner,
    'updatedAt', v_now
  );
END;
$$;

-- 6. RPC Pubblica: elimina (soft-delete) un tracciato (Amico: propri giri; Admin: tutti)
CREATE OR REPLACE FUNCTION public.delete_cloud_route(
  p_pin TEXT,
  p_device_id TEXT,
  p_route_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_existing_owner TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role = 'invalid' THEN
    RAISE EXCEPTION 'PIN non valido.' USING ERRCODE = '42501';
  END IF;

  SELECT owner_device_id INTO v_existing_owner
  FROM public.cloud_routes
  WHERE id = p_route_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('id', p_route_id, 'deletedAt', v_now);
  END IF;

  IF v_role <> 'admin' AND v_existing_owner IS NOT NULL AND v_existing_owner <> COALESCE(p_device_id, '') THEN
    RAISE EXCEPTION 'Puoi eliminare solo i tracciati creati da questo dispositivo.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cloud_routes
  SET deleted_at = v_now, updated_at = v_now
  WHERE id = p_route_id;

  RETURN jsonb_build_object('id', p_route_id, 'deletedAt', v_now);
END;
$$;

-- 7. RPC Solo Admin: aggiorna muro e relativa foto
CREATE OR REPLACE FUNCTION public.upsert_cloud_wall(
  p_pin TEXT,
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
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_now TIMESTAMPTZ := now();
  v_ext TEXT := COALESCE(NULLIF(TRIM(p_image_extension), ''), '.jpg');
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role <> 'admin' THEN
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

-- 8. RPC Solo Admin: rimuove muro secondario (id = 2)
CREATE OR REPLACE FUNCTION public.delete_cloud_secondary_wall(p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role <> 'admin' THEN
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

-- 9. RPC Solo Admin: sincronizza l'elenco completo delle prese mappate
CREATE OR REPLACE FUNCTION public.replace_cloud_holds(
  p_pin TEXT,
  p_holds JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_now TIMESTAMPTZ := now();
  v_item JSONB;
  v_ids TEXT[] := ARRAY[]::TEXT[];
  v_count INTEGER := 0;
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role <> 'admin' THEN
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

-- Permessi di esecuzione RPC per anon e authenticated
GRANT EXECUTE ON FUNCTION public.verify_pin(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_route(TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_route(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_cloud_wall(TEXT, INTEGER, TEXT, INTEGER, INTEGER, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_secondary_wall(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_cloud_holds(TEXT, JSONB) TO anon, authenticated;
