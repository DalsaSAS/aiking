-- ============================================================================
-- Bclimb — Migrazione idempotente Rinomina Utente Admin (+ cascata setter_name)
-- Istruzioni:
-- Incolla questo script nel SQL Editor di Supabase su un progetto già configurato
-- con `supabase/schema.sql` e clicca "Run". È sicuro rieseguirlo più volte.
-- ============================================================================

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

REVOKE ALL ON FUNCTION public.admin_rename_user(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_rename_user(TEXT, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
