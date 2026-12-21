-- ============================================================================
-- Bclimb — Migrazione idempotente Gradazione Progetti (?) (Amici e Admin)
-- Istruzioni:
-- Incolla questo script nel SQL Editor di Supabase su un progetto già configurato
-- con `supabase/schema.sql` e clicca "Run". È sicuro rieseguirlo più volte.
-- ============================================================================

-- 1. RPC Pubblica (Amico / Admin): assegna il grado definitivo a un progetto (?)
CREATE OR REPLACE FUNCTION public.grade_cloud_project(
  p_pin TEXT,
  p_route_id TEXT,
  p_grade_font TEXT,
  p_secondary_grade_font TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_valid_grades CONSTANT TEXT[] := ARRAY[
    '4', '4+', '5', '5+',
    '6A', '6A+', '6B', '6B+', '6C', '6C+',
    '7A', '7A+', '7B', '7B+', '7C', '7C+',
    '8A', '8A+', '8B', '8B+', '8C', '8C+'
  ];
  v_role TEXT;
  v_type TEXT;
  v_current_grade TEXT;
  v_current_secondary TEXT;
  v_next_grade TEXT;
  v_next_secondary TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_role := public._resolve_pin_role(p_pin);
  IF v_role NOT IN ('friend', 'admin') THEN
    RAISE EXCEPTION 'PIN non valido.' USING ERRCODE = '42501';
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

  IF v_role <> 'admin' AND v_current_grade <> '?' AND v_next_grade <> v_current_grade THEN
    RAISE EXCEPTION 'Puoi assegnare solo il grado mancante (?).' USING ERRCODE = '42501';
  END IF;

  IF v_role <> 'admin'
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

-- 2. Permessi esecuzione RPC per anon e authenticated
REVOKE ALL ON FUNCTION public.grade_cloud_project(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.grade_cloud_project(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
