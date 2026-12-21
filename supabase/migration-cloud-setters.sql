-- ============================================================================
-- Bclimb — Migrazione idempotente Tracciatori Condivisi (solo Admin)
-- Istruzioni:
-- Incolla questo script nel SQL Editor di Supabase su un progetto già configurato
-- con `supabase/schema.sql` e clicca "Run". È sicuro rieseguirlo più volte.
-- ============================================================================

-- 1. Tabella tracciatori condivisi non loggati (lettura pubblica SELECT, scrittura SOLO tramite RPC Admin)
CREATE TABLE IF NOT EXISTS public.cloud_setters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_cloud_setters_updated_at ON public.cloud_setters (updated_at);

-- 2. Row Level Security + privilegi minimi (solo SELECT pubblico)
ALTER TABLE public.cloud_setters ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.cloud_setters TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.cloud_setters FROM anon, authenticated;

DROP POLICY IF EXISTS "Public read cloud_setters" ON public.cloud_setters;
CREATE POLICY "Public read cloud_setters" ON public.cloud_setters
  FOR SELECT TO anon, authenticated USING (true);

-- 3. RPC Solo Admin: aggiunge o aggiorna un tracciatore condiviso
CREATE OR REPLACE FUNCTION public.upsert_cloud_setter(
  p_pin TEXT,
  p_setter JSONB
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
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role <> 'admin' THEN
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

-- 4. RPC Solo Admin: rimuove (soft-delete) un tracciatore condiviso
CREATE OR REPLACE FUNCTION public.delete_cloud_setter(
  p_pin TEXT,
  p_setter_id TEXT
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

-- 5. Permessi esecuzione RPC per anon e authenticated
REVOKE ALL ON FUNCTION public.upsert_cloud_setter(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_cloud_setter(TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.upsert_cloud_setter(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cloud_setter(TEXT, TEXT) TO anon, authenticated;
