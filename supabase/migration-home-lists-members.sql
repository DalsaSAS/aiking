-- ============================================================================
-- Bclimb — Migrazione idempotente Home: Liste Tracciati + Utenti Cloud Loggati
-- Istruzioni:
-- Incolla questo script nel SQL Editor di Supabase su un progetto già configurato
-- con `supabase/schema.sql` e clicca "Run". È sicuro rieseguirlo più volte.
-- ============================================================================

-- 1. Nuove tabelle (lettura pubblica SELECT, scrittura SOLO tramite RPC)
CREATE TABLE IF NOT EXISTS public.cloud_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  route_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.cloud_members (
  device_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('friend', 'admin')),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cloud_lists_updated_at ON public.cloud_lists (updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_members_last_seen_at ON public.cloud_members (last_seen_at DESC);

-- 2. Row Level Security + privilegi minimi (solo SELECT pubblico)
ALTER TABLE public.cloud_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_members ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.cloud_lists, public.cloud_members TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.cloud_lists, public.cloud_members FROM anon, authenticated;

DROP POLICY IF EXISTS "Public read cloud_lists" ON public.cloud_lists;
CREATE POLICY "Public read cloud_lists" ON public.cloud_lists
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read cloud_members" ON public.cloud_members;
CREATE POLICY "Public read cloud_members" ON public.cloud_members
  FOR SELECT TO anon, authenticated USING (true);

-- 3. RPC Solo Admin: crea o aggiorna una lista di tracciati
CREATE OR REPLACE FUNCTION public.upsert_cloud_list(
  p_pin TEXT,
  p_list JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_id TEXT;
  v_name TEXT;
  v_route_ids JSONB;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role <> 'admin' THEN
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

-- 4. RPC Solo Admin: elimina (soft-delete) una lista di tracciati
CREATE OR REPLACE FUNCTION public.delete_cloud_list(
  p_pin TEXT,
  p_list_id TEXT
)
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

-- 5. RPC Pubblica (Amico / Admin): registra o aggiorna la presenza utente loggato
CREATE OR REPLACE FUNCTION public.register_cloud_member(
  p_pin TEXT,
  p_device_id TEXT,
  p_display_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_device_id TEXT;
  v_display_name TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role NOT IN ('friend', 'admin') THEN
    RAISE EXCEPTION 'PIN non valido.' USING ERRCODE = '42501';
  END IF;

  v_device_id := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  IF v_device_id IS NULL THEN
    RAISE EXCEPTION 'ID dispositivo mancante.';
  END IF;

  v_display_name := COALESCE(
    NULLIF(TRIM(COALESCE(p_display_name, '')), ''),
    CASE WHEN v_role = 'admin' THEN 'Admin' ELSE 'Amico' END
  );

  INSERT INTO public.cloud_members (
    device_id,
    display_name,
    role,
    last_seen_at
  )
  VALUES (
    v_device_id,
    v_display_name,
    v_role,
    v_now
  )
  ON CONFLICT (device_id) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    role = EXCLUDED.role,
    last_seen_at = v_now;

  RETURN jsonb_build_object(
    'deviceId', v_device_id,
    'displayName', v_display_name,
    'role', v_role,
    'lastSeenAt', v_now
  );
END;
$$;

-- 6. Permessi esecuzione RPC per anon e authenticated
REVOKE ALL ON FUNCTION public.upsert_cloud_list(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_list(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.register_cloud_member(TEXT, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.upsert_cloud_list(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_list(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_cloud_member(TEXT, TEXT, TEXT) TO anon, authenticated;
