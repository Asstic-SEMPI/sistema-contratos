-- ============================================================================
-- SGC-SEMPI/RJ — Migration 0008
-- Busca no schema `doerj` por Processo SEI, Nº do Contrato SEMPI e Termo Livre.
-- Nota: `doerj.extratos_unificados.texto_tsv` indexa palavras (GIN), mas NÃO
-- indexa tokens numéricos; por isso buscas de SEI usam ILIKE + regex tolerante
-- a espaços/zeros, e buscas de Contrato SEMPI filtram primeiro por palavras
-- do órgão no índice GIN (`mulher | sempi | vitima`) + regex do contrato.
-- ============================================================================

DROP FUNCTION IF EXISTS public.fn_buscar_doerj_por_sei(text, text, integer);
DROP FUNCTION IF EXISTS public.fn_buscar_doerj_por_sei(text, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.fn_buscar_doerj_por_sei(
  p_processo_sei text DEFAULT NULL,
  p_tabela text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_numero_contrato text DEFAULT NULL,
  p_termo_livre text DEFAULT NULL
)
RETURNS TABLE (
  tabela text,
  id_registro bigint,
  tipo text,
  data_publicacao date,
  ano smallint,
  texto text,
  arquivo_origem text,
  imported_at timestamptz,
  match_origem text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, doerj, pg_temp
AS $$
DECLARE
  v_sei_raw text;
  v_sei_core text;
  v_sei_parts text[];
  v_org text;
  v_seq text;
  v_seq_nz text;
  v_ano text;
  v_sei_regex text;

  v_contrato_raw text;
  v_contrato_parts text[];
  v_cnum text;
  v_cnum_nz text;
  v_cano text;
  v_contrato_tsq tsquery;
  v_contrato_regex text;

  v_termo_raw text;
  v_termo_has_digits boolean := false;
  v_termo_tsq tsquery;

  v_limit integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;

  IF p_tabela IS NOT NULL AND p_tabela NOT IN (
    'extrato_instrumento_contratual',
    'extrato_termo_aditivo',
    'extrato_termo'
  ) THEN
    RAISE EXCEPTION 'Tabela DOERJ inválida: %', p_tabela USING ERRCODE = '22023';
  END IF;

  v_sei_raw := btrim(coalesce(p_processo_sei, ''));
  v_contrato_raw := btrim(coalesce(p_numero_contrato, ''));
  v_termo_raw := btrim(coalesce(p_termo_livre, ''));

  IF length(v_sei_raw) < 3 AND length(v_contrato_raw) < 3 AND length(v_termo_raw) < 3 THEN
    RAISE EXCEPTION 'Informe ao menos 3 caracteres no Processo SEI, Nº do Contrato ou Termo Livre.' USING ERRCODE = '22023';
  END IF;

  v_limit := LEAST(GREATEST(coalesce(p_limit, 50), 1), 100);

  -- 1) Preparar busca por Processo SEI (tolerante a espaços após SEI- e zeros à esquerda)
  IF length(v_sei_raw) >= 3 THEN
    v_sei_core := regexp_replace(v_sei_raw, '^SEI[- ]*', '', 'i');
    IF length(v_sei_core) < 3 THEN
      v_sei_core := v_sei_raw;
    END IF;

    v_sei_parts := regexp_match(v_sei_core, '([0-9]{4,7})[^0-9]+([0-9]{1,7})[^0-9]+([0-9]{4})');
    IF v_sei_parts IS NOT NULL THEN
      v_org := v_sei_parts[1];
      v_seq := v_sei_parts[2];
      v_seq_nz := coalesce(nullif(ltrim(v_seq, '0'), ''), '0');
      v_ano := v_sei_parts[3];
      v_sei_regex := v_org || '[^0-9]{1,6}0*' || v_seq_nz || '[^0-9]{1,6}' || v_ano;
    END IF;
  END IF;

  -- 2) Preparar busca complementar por Nº do Contrato (filtra palavras do órgão via GIN + regex do contrato)
  IF length(v_contrato_raw) >= 3 THEN
    v_contrato_parts := regexp_match(v_contrato_raw, '([0-9]{1,4})[^0-9]+([0-9]{4})');
    IF v_contrato_parts IS NOT NULL THEN
      v_cnum := v_contrato_parts[1];
      v_cnum_nz := coalesce(nullif(ltrim(v_cnum, '0'), ''), '0');
      v_cano := v_contrato_parts[2];

      v_contrato_tsq := to_tsquery('portuguese', 'mulher | sempi | vitima');
      v_contrato_regex := 'contrato[^0-9]{1,40}0*' || v_cnum_nz || '\s*/\s*' || v_cano;
    END IF;
  END IF;

  -- 3) Preparar busca por termo livre (palavras usam GIN; dígitos usam ILIKE)
  IF length(v_termo_raw) >= 3 THEN
    v_termo_has_digits := v_termo_raw ~ '[0-9]';
    IF NOT v_termo_has_digits THEN
      v_termo_tsq := websearch_to_tsquery('portuguese', v_termo_raw);
    END IF;
  END IF;

  RETURN QUERY
  WITH candidatos AS (
    -- Origem 1: Processo SEI
    SELECT
      u.tabela,
      u.id_registro,
      u.tipo,
      u.data_publicacao,
      u.ano,
      u.texto,
      u.arquivo_origem,
      u.imported_at,
      'PROCESSO_SEI'::text AS match_origem,
      1 AS prioridade
    FROM doerj.extratos_unificados u
    WHERE length(v_sei_raw) >= 3
      AND (p_tabela IS NULL OR u.tabela = p_tabela)
      AND (
        (
          v_sei_regex IS NOT NULL
          AND u.texto ILIKE '%' || v_org || '%'
          AND u.texto ILIKE '%' || v_ano || '%'
          AND u.texto ~* v_sei_regex
        )
        OR (
          v_sei_regex IS NULL
          AND (
            u.texto ILIKE '%' || v_sei_core || '%'
            OR (v_sei_raw <> v_sei_core AND u.texto ILIKE '%' || v_sei_raw || '%')
          )
        )
      )

    UNION ALL

    -- Origem 2: Nº do Contrato SEMPI (para matérias que omitiram o nº do SEI)
    SELECT
      u.tabela,
      u.id_registro,
      u.tipo,
      u.data_publicacao,
      u.ano,
      u.texto,
      u.arquivo_origem,
      u.imported_at,
      'CONTRATO_SEMPI'::text AS match_origem,
      2 AS prioridade
    FROM doerj.extratos_unificados u
    WHERE v_contrato_tsq IS NOT NULL
      AND (p_tabela IS NULL OR u.tabela = p_tabela)
      AND u.texto_tsv @@ v_contrato_tsq
      AND u.texto ~* v_contrato_regex

    UNION ALL

    -- Origem 3: Termo livre (Empresa / Objeto / Palavra-chave)
    SELECT
      u.tabela,
      u.id_registro,
      u.tipo,
      u.data_publicacao,
      u.ano,
      u.texto,
      u.arquivo_origem,
      u.imported_at,
      'TERMO_LIVRE'::text AS match_origem,
      3 AS prioridade
    FROM doerj.extratos_unificados u
    WHERE length(v_termo_raw) >= 3
      AND (p_tabela IS NULL OR u.tabela = p_tabela)
      AND (
        (v_termo_has_digits AND u.texto ILIKE '%' || v_termo_raw || '%')
        OR (NOT v_termo_has_digits AND v_termo_tsq IS NOT NULL AND u.texto_tsv @@ v_termo_tsq)
      )
  ),
  dedup AS (
    SELECT DISTINCT ON (c.tabela, c.id_registro)
      c.tabela,
      c.id_registro,
      c.tipo,
      c.data_publicacao,
      c.ano,
      c.texto,
      c.arquivo_origem,
      c.imported_at,
      c.match_origem,
      c.prioridade
    FROM candidatos c
    ORDER BY c.tabela, c.id_registro, c.prioridade ASC
  )
  SELECT
    d.tabela,
    d.id_registro,
    d.tipo,
    d.data_publicacao,
    d.ano,
    d.texto,
    d.arquivo_origem,
    d.imported_at,
    d.match_origem
  FROM dedup d
  ORDER BY d.prioridade ASC, d.data_publicacao DESC NULLS LAST, d.id_registro DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_buscar_doerj_por_sei(text, text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_buscar_doerj_por_sei(text, text, integer, text, text) TO authenticated;
