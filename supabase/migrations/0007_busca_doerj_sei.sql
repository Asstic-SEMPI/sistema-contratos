-- ============================================================================
-- SGC-SEMPI/RJ — Migration 0007
-- Busca somente-leitura no schema `doerj` por Processo SEI
-- Abrange:
--   - doerj.extrato_instrumento_contratual
--   - doerj.extrato_termo_aditivo
--   - doerj.extrato_termo
-- via view/tabela unificada `doerj.extratos_unificados`.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_buscar_doerj_por_sei(
  p_processo_sei text,
  p_tabela text DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  tabela text,
  id_registro bigint,
  tipo text,
  data_publicacao date,
  ano smallint,
  texto text,
  arquivo_origem text,
  imported_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, doerj, pg_temp
AS $$
DECLARE
  v_raw text;
  v_core text;
  v_limit integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;

  v_raw := btrim(coalesce(p_processo_sei, ''));
  IF length(v_raw) < 4 THEN
    RAISE EXCEPTION 'Informe ao menos 4 caracteres do Processo SEI.' USING ERRCODE = '22023';
  END IF;

  v_core := regexp_replace(v_raw, '^SEI[- ]*', '', 'i');
  IF length(v_core) < 4 THEN
    v_core := v_raw;
  END IF;

  IF p_tabela IS NOT NULL AND p_tabela NOT IN (
    'extrato_instrumento_contratual',
    'extrato_termo_aditivo',
    'extrato_termo'
  ) THEN
    RAISE EXCEPTION 'Tabela DOERJ inválida: %', p_tabela USING ERRCODE = '22023';
  END IF;

  v_limit := LEAST(GREATEST(coalesce(p_limit, 50), 1), 100);

  RETURN QUERY
  SELECT
    u.tabela,
    u.id_registro,
    u.tipo,
    u.data_publicacao,
    u.ano,
    u.texto,
    u.arquivo_origem,
    u.imported_at
  FROM doerj.extratos_unificados u
  WHERE (p_tabela IS NULL OR u.tabela = p_tabela)
    AND (
      u.texto ILIKE '%' || v_core || '%'
      OR (v_raw <> v_core AND u.texto ILIKE '%' || v_raw || '%')
    )
  ORDER BY u.data_publicacao DESC NULLS LAST, u.id_registro DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_buscar_doerj_por_sei(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_buscar_doerj_por_sei(text, text, integer) TO authenticated;
