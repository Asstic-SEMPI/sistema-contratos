-- ============================================================================
-- SGC-SEMPI / RJ: Migração 0006 — Importação de Execução Financeira e Captura
-- INSTRUÇÃO: Executar manualmente no SQL Editor do Supabase antes de utilizar
-- o módulo /importacoes em produção.
-- ============================================================================

-- ============================================================================
-- 1. NOVAS COLUNAS NAS TABELAS FINANCEIRAS (SIAFE-Rio)
-- ============================================================================

ALTER TABLE public.financeiro_empenhos
  ADD COLUMN IF NOT EXISTS unidade_orcamentaria TEXT,
  ADD COLUMN IF NOT EXISTS credor TEXT,
  ADD COLUMN IF NOT EXISTS acao_descricao TEXT,
  ADD COLUMN IF NOT EXISTS fonte_descricao TEXT,
  ADD COLUMN IF NOT EXISTS marcador_fonte TEXT,
  ADD COLUMN IF NOT EXISTS tipo_licitacao_siafe TEXT,
  ADD COLUMN IF NOT EXISTS nota_reserva VARCHAR(30),
  ADD COLUMN IF NOT EXISTS origem_registro VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS importado_em TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.financeiro_empenhos
    ADD CONSTRAINT chk_empenhos_origem_registro
    CHECK (origem_registro IN ('MANUAL', 'IMPORTACAO_SIAFE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.financeiro_empenhos_eventos
  ADD COLUMN IF NOT EXISTS origem_registro VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS importado_em TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.financeiro_empenhos_eventos
    ADD CONSTRAINT chk_eventos_origem_registro
    CHECK (origem_registro IN ('MANUAL', 'IMPORTACAO_SIAFE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.financeiro_liquidacoes
  ADD COLUMN IF NOT EXISTS ordem_bancaria TEXT,
  ADD COLUMN IF NOT EXISTS valor_pago NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS origem_registro VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS dados_nf_pendentes BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS importado_em TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.financeiro_liquidacoes
    ADD CONSTRAINT chk_liquidacoes_valor_pago_nonneg
    CHECK (valor_pago >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.financeiro_liquidacoes
    ADD CONSTRAINT chk_liquidacoes_origem_registro
    CHECK (origem_registro IN ('MANUAL', 'IMPORTACAO_SIAFE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 2. HISTÓRICO DE LOTES DE IMPORTAÇÃO (Somente Leitura + Append-Only)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.importacoes_lotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo VARCHAR(30) NOT NULL CHECK (tipo IN ('EXECUCAO_FINANCEIRA', 'CARGA_CONTRATOS')),
  arquivos TEXT[] NOT NULL DEFAULT '{}',
  hash_previa VARCHAR(64) NOT NULL,
  resumo JSONB NOT NULL DEFAULT '{}'::jsonb,
  usuario_id UUID REFERENCES public.perfis_usuarios(id) DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_importacoes_lotes_created_at
  ON public.importacoes_lotes(created_at DESC);

ALTER TABLE public.importacoes_lotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura de lotes de importacao" ON public.importacoes_lotes;
CREATE POLICY "Leitura de lotes de importacao"
  ON public.importacoes_lotes
  FOR SELECT
  USING (public.fn_get_my_role() IN ('ADMIN', 'GESTOR_CONTRATOS', 'FINANCEIRO', 'CONSULTA_TCE'));

DROP POLICY IF EXISTS "Insercao de lotes de importacao" ON public.importacoes_lotes;
CREATE POLICY "Insercao de lotes de importacao"
  ON public.importacoes_lotes
  FOR INSERT
  WITH CHECK (
    public.fn_get_my_role() IN ('ADMIN', 'GESTOR_CONTRATOS', 'FINANCEIRO')
    AND usuario_id = auth.uid()
  );

DROP TRIGGER IF EXISTS audit_importacoes_lotes ON public.importacoes_lotes;
CREATE TRIGGER audit_importacoes_lotes
  AFTER INSERT OR UPDATE OR DELETE ON public.importacoes_lotes
  FOR EACH ROW EXECUTE FUNCTION public.fn_process_audit_log();

-- ============================================================================
-- 3. RECÁLCULO CENTRALIZADO DE CONTRATOS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_recalcular_contrato(p_contrato_id UUID)
RETURNS VOID AS $$
DECLARE
  v_soma_diferencas NUMERIC(15,2);
  v_maior_data_fim DATE;
BEGIN
  SELECT COALESCE(SUM(valor_diferenca), 0) INTO v_soma_diferencas
  FROM public.alteracoes_contratuais
  WHERE contrato_id = p_contrato_id;

  SELECT MAX(vigencia_termo_fim) INTO v_maior_data_fim
  FROM public.alteracoes_contratuais
  WHERE contrato_id = p_contrato_id
    AND tipo IN ('ADITIVO_PRAZO', 'ADITIVO_MISTO');

  UPDATE public.contratos
  SET
    valor_atualizado = valor_inicial + v_soma_diferencas,
    data_vigencia_fim_atual = COALESCE(v_maior_data_fim, data_vigencia_fim_original),
    updated_at = NOW()
  WHERE id = p_contrato_id;
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public;

CREATE OR REPLACE FUNCTION public.fn_atualizar_contrato_pos_aditivo()
RETURNS TRIGGER AS $$
BEGIN
  PERFORM public.fn_recalcular_contrato(COALESCE(NEW.contrato_id, OLD.contrato_id));
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 4. RPC TRANSACIONAL: IMPORTAÇÃO DE EXECUÇÃO FINANCEIRA (SIAFE-Rio)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_importar_execucao_financeira(p_payload JSONB)
RETURNS JSONB AS $$
DECLARE
  v_role public.user_role;
  v_item JSONB;
  v_id UUID;
  v_empenho_id UUID;
  v_row_count INTEGER;
  v_now TIMESTAMPTZ := NOW();
  v_uid UUID := auth.uid();
  v_lote JSONB := COALESCE(p_payload->'lote', '{}'::jsonb);
  v_lote_id UUID;
  v_resumo JSONB;

  v_emp_ins_count INTEGER := 0;
  v_emp_upd_count INTEGER := 0;
  v_emp_del_count INTEGER := 0;
  v_evt_ins_count INTEGER := 0;
  v_evt_upd_count INTEGER := 0;
  v_evt_del_count INTEGER := 0;
  v_liq_ins_count INTEGER := 0;
  v_liq_upd_count INTEGER := 0;
  v_liq_del_count INTEGER := 0;

  v_nes_tocadas TEXT[] := ARRAY[]::TEXT[];
  v_alertas_fora_vigencia TEXT[] := ARRAY[]::TEXT[];
BEGIN
  v_role := public.fn_get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('ADMIN', 'FINANCEIRO') THEN
    RAISE EXCEPTION 'Permissão negada para importar execução financeira.' USING ERRCODE = '42501';
  END IF;

  -- (1) DELETE liquidações selecionadas
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'liquidacoes_delete', '[]'::jsonb)) LOOP
    v_id := (v_item #>> '{}')::UUID;
    DELETE FROM public.financeiro_liquidacoes WHERE id = v_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_liquidacoes: %', v_id;
    END IF;
    v_liq_del_count := v_liq_del_count + 1;
  END LOOP;

  -- (2) DELETE eventos não-REFORCO (libera saldo antes de eventual redução/remoção de reforço)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'eventos_delete', '[]'::jsonb)) LOOP
    v_id := (v_item #>> '{}')::UUID;
    DELETE FROM public.financeiro_empenhos_eventos
    WHERE id = v_id AND tipo_evento <> 'REFORCO';
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count = 1 THEN
      v_evt_del_count := v_evt_del_count + 1;
    END IF;
  END LOOP;

  -- (3) DELETE empenhos selecionados (em cascata apaga eventos/liquidações/consumo)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'empenhos_delete', '[]'::jsonb)) LOOP
    v_id := (v_item #>> '{}')::UUID;
    DELETE FROM public.financeiro_empenhos WHERE id = v_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_empenhos: %', v_id;
    END IF;
    v_emp_del_count := v_emp_del_count + 1;
  END LOOP;

  -- (4) INSERT empenhos originais (triggers calculam alteracao_id / vinculo_automatico_detectado)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'empenhos_insert', '[]'::jsonb)) LOOP
    INSERT INTO public.financeiro_empenhos (
      contrato_id,
      processo_sei,
      chave_siga,
      numero_nota_empenho,
      tipo_empenho,
      data_emissao,
      data_referencia_vigencia,
      programa_trabalho,
      natureza_despesa,
      fonte_recurso,
      valor_empenhado_inicial,
      unidade_orcamentaria,
      credor,
      acao_descricao,
      fonte_descricao,
      marcador_fonte,
      tipo_licitacao_siafe,
      nota_reserva,
      origem_registro,
      importado_em,
      created_by
    ) VALUES (
      (v_item->>'contrato_id')::UUID,
      v_item->>'processo_sei',
      v_item->>'chave_siga',
      v_item->>'numero_nota_empenho',
      COALESCE(v_item->>'tipo_empenho', 'ORDINARIO'),
      (v_item->>'data_emissao')::DATE,
      COALESCE((v_item->>'data_referencia_vigencia')::DATE, (v_item->>'data_emissao')::DATE),
      v_item->>'programa_trabalho',
      COALESCE(v_item->>'natureza_despesa', 'NAO INFORMADA'),
      v_item->>'fonte_recurso',
      (v_item->>'valor_empenhado_inicial')::NUMERIC(15,2),
      NULLIF(v_item->>'unidade_orcamentaria', ''),
      NULLIF(v_item->>'credor', ''),
      NULLIF(v_item->>'acao_descricao', ''),
      NULLIF(v_item->>'fonte_descricao', ''),
      NULLIF(v_item->>'marcador_fonte', ''),
      NULLIF(v_item->>'tipo_licitacao_siafe', ''),
      NULLIF(v_item->>'nota_reserva', ''),
      'IMPORTACAO_SIAFE',
      v_now,
      v_uid
    );
    v_nes_tocadas := array_append(v_nes_tocadas, v_item->>'numero_nota_empenho');
    v_emp_ins_count := v_emp_ins_count + 1;
  END LOOP;

  -- (5) UPDATE empenhos existentes (preserva processo_sei, data_referencia_vigencia e alteracao_id)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'empenhos_update', '[]'::jsonb)) LOOP
    v_id := (v_item->>'id')::UUID;
    UPDATE public.financeiro_empenhos
    SET
      contrato_id = (v_item->>'contrato_id')::UUID,
      chave_siga = v_item->>'chave_siga',
      tipo_empenho = COALESCE(v_item->>'tipo_empenho', tipo_empenho),
      data_emissao = (v_item->>'data_emissao')::DATE,
      programa_trabalho = v_item->>'programa_trabalho',
      fonte_recurso = v_item->>'fonte_recurso',
      valor_empenhado_inicial = (v_item->>'valor_empenhado_inicial')::NUMERIC(15,2),
      unidade_orcamentaria = NULLIF(v_item->>'unidade_orcamentaria', ''),
      credor = NULLIF(v_item->>'credor', ''),
      acao_descricao = NULLIF(v_item->>'acao_descricao', ''),
      fonte_descricao = NULLIF(v_item->>'fonte_descricao', ''),
      marcador_fonte = NULLIF(v_item->>'marcador_fonte', ''),
      tipo_licitacao_siafe = NULLIF(v_item->>'tipo_licitacao_siafe', ''),
      nota_reserva = NULLIF(v_item->>'nota_reserva', ''),
      importado_em = v_now
    WHERE id = v_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_empenhos: %', v_id;
    END IF;
    v_nes_tocadas := array_append(v_nes_tocadas, v_item->>'numero_nota_empenho');
    v_emp_upd_count := v_emp_upd_count + 1;
  END LOOP;

  -- (6) UPSERT eventos REFORCO (aumenta saldo antes de anulações/remoções)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'eventos_upsert', '[]'::jsonb)) LOOP
    IF (v_item->>'tipo_evento') = 'REFORCO' THEN
      SELECT id INTO v_empenho_id
      FROM public.financeiro_empenhos
      WHERE numero_nota_empenho = v_item->>'numero_ne_original';

      IF v_empenho_id IS NULL THEN
        RAISE EXCEPTION 'Nota de Empenho original não encontrada para o reforço %: %',
          v_item->>'numero_ne_evento', v_item->>'numero_ne_original';
      END IF;

      IF NULLIF(v_item->>'id', '') IS NOT NULL THEN
        v_id := (v_item->>'id')::UUID;
        UPDATE public.financeiro_empenhos_eventos
        SET
          empenho_original_id = v_empenho_id,
          tipo_evento = (v_item->>'tipo_evento')::public.tipo_evento_empenho,
          chave_siga = NULLIF(v_item->>'chave_siga', ''),
          data_evento = (v_item->>'data_evento')::DATE,
          valor_evento = (v_item->>'valor_evento')::NUMERIC(15,2),
          motivo = v_item->>'motivo',
          importado_em = v_now
        WHERE id = v_id;
        GET DIAGNOSTICS v_row_count = ROW_COUNT;
        IF v_row_count <> 1 THEN
          RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_empenhos_eventos: %', v_id;
        END IF;
        v_evt_upd_count := v_evt_upd_count + 1;
      ELSE
        INSERT INTO public.financeiro_empenhos_eventos (
          empenho_original_id,
          tipo_evento,
          numero_ne_evento,
          processo_sei,
          chave_siga,
          data_evento,
          valor_evento,
          motivo,
          origem_registro,
          importado_em,
          created_by
        ) VALUES (
          v_empenho_id,
          (v_item->>'tipo_evento')::public.tipo_evento_empenho,
          v_item->>'numero_ne_evento',
          v_item->>'processo_sei',
          NULLIF(v_item->>'chave_siga', ''),
          (v_item->>'data_evento')::DATE,
          (v_item->>'valor_evento')::NUMERIC(15,2),
          v_item->>'motivo',
          'IMPORTACAO_SIAFE',
          v_now,
          v_uid
        );
        v_evt_ins_count := v_evt_ins_count + 1;
      END IF;
    END IF;
  END LOOP;

  -- (7) DELETE eventos REFORCO selecionados
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'eventos_delete', '[]'::jsonb)) LOOP
    v_id := (v_item #>> '{}')::UUID;
    IF EXISTS (SELECT 1 FROM public.financeiro_empenhos_eventos WHERE id = v_id AND tipo_evento = 'REFORCO') THEN
      DELETE FROM public.financeiro_empenhos_eventos WHERE id = v_id;
      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      IF v_row_count <> 1 THEN
        RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_empenhos_eventos: %', v_id;
      END IF;
      v_evt_del_count := v_evt_del_count + 1;
    ELSIF EXISTS (SELECT 1 FROM public.financeiro_empenhos_eventos WHERE id = v_id) THEN
      -- Já deveria ter sido removido no passo 2, mas garante erro caso não tenha sido
      RAISE EXCEPTION 'Falha inesperada ao excluir evento %', v_id;
    END IF;
  END LOOP;

  -- (8) UPSERT eventos de anulação / cancelamento
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'eventos_upsert', '[]'::jsonb)) LOOP
    IF (v_item->>'tipo_evento') <> 'REFORCO' THEN
      SELECT id INTO v_empenho_id
      FROM public.financeiro_empenhos
      WHERE numero_nota_empenho = v_item->>'numero_ne_original';

      IF v_empenho_id IS NULL THEN
        RAISE EXCEPTION 'Nota de Empenho original não encontrada para o evento %: %',
          v_item->>'numero_ne_evento', v_item->>'numero_ne_original';
      END IF;

      IF NULLIF(v_item->>'id', '') IS NOT NULL THEN
        v_id := (v_item->>'id')::UUID;
        UPDATE public.financeiro_empenhos_eventos
        SET
          empenho_original_id = v_empenho_id,
          tipo_evento = (v_item->>'tipo_evento')::public.tipo_evento_empenho,
          chave_siga = NULLIF(v_item->>'chave_siga', ''),
          data_evento = (v_item->>'data_evento')::DATE,
          valor_evento = (v_item->>'valor_evento')::NUMERIC(15,2),
          motivo = v_item->>'motivo',
          importado_em = v_now
        WHERE id = v_id;
        GET DIAGNOSTICS v_row_count = ROW_COUNT;
        IF v_row_count <> 1 THEN
          RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_empenhos_eventos: %', v_id;
        END IF;
        v_evt_upd_count := v_evt_upd_count + 1;
      ELSE
        INSERT INTO public.financeiro_empenhos_eventos (
          empenho_original_id,
          tipo_evento,
          numero_ne_evento,
          processo_sei,
          chave_siga,
          data_evento,
          valor_evento,
          motivo,
          origem_registro,
          importado_em,
          created_by
        ) VALUES (
          v_empenho_id,
          (v_item->>'tipo_evento')::public.tipo_evento_empenho,
          v_item->>'numero_ne_evento',
          v_item->>'processo_sei',
          NULLIF(v_item->>'chave_siga', ''),
          (v_item->>'data_evento')::DATE,
          (v_item->>'valor_evento')::NUMERIC(15,2),
          v_item->>'motivo',
          'IMPORTACAO_SIAFE',
          v_now,
          v_uid
        );
        v_evt_ins_count := v_evt_ins_count + 1;
      END IF;
    END IF;
  END LOOP;

  -- (9) INSERT liquidações
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'liquidacoes_insert', '[]'::jsonb)) LOOP
    SELECT id INTO v_empenho_id
    FROM public.financeiro_empenhos
    WHERE numero_nota_empenho = v_item->>'numero_ne';

    IF v_empenho_id IS NULL THEN
      RAISE EXCEPTION 'Nota de Empenho não encontrada para a liquidação %: %',
        v_item->>'numero_nota_liquidacao', v_item->>'numero_ne';
    END IF;

    INSERT INTO public.financeiro_liquidacoes (
      empenho_id,
      processo_sei,
      numero_nota_fiscal,
      data_emissao_nota_fiscal,
      competencia_mes_ano,
      numero_nota_liquidacao,
      data_emissao_nl,
      valor_liquidado,
      ordem_bancaria,
      valor_pago,
      dados_nf_pendentes,
      origem_registro,
      importado_em,
      created_by
    ) VALUES (
      v_empenho_id,
      v_item->>'processo_sei',
      COALESCE(NULLIF(v_item->>'numero_nota_fiscal', ''), 'A INFORMAR'),
      (v_item->>'data_emissao_nota_fiscal')::DATE,
      v_item->>'competencia_mes_ano',
      v_item->>'numero_nota_liquidacao',
      (v_item->>'data_emissao_nl')::DATE,
      (v_item->>'valor_liquidado')::NUMERIC(15,2),
      NULLIF(v_item->>'ordem_bancaria', ''),
      COALESCE((v_item->>'valor_pago')::NUMERIC(15,2), 0),
      true,
      'IMPORTACAO_SIAFE',
      v_now,
      v_uid
    );
    v_liq_ins_count := v_liq_ins_count + 1;
  END LOOP;

  -- (10) UPDATE liquidações existentes (preserva dados de NF se preenchidos)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'liquidacoes_update', '[]'::jsonb)) LOOP
    v_id := (v_item->>'id')::UUID;
    SELECT id INTO v_empenho_id
    FROM public.financeiro_empenhos
    WHERE numero_nota_empenho = v_item->>'numero_ne';

    IF v_empenho_id IS NULL THEN
      RAISE EXCEPTION 'Nota de Empenho não encontrada para atualizar liquidação %: %',
        v_id, v_item->>'numero_ne';
    END IF;

    UPDATE public.financeiro_liquidacoes
    SET
      empenho_id = v_empenho_id,
      ordem_bancaria = NULLIF(v_item->>'ordem_bancaria', ''),
      valor_liquidado = (v_item->>'valor_liquidado')::NUMERIC(15,2),
      valor_pago = COALESCE((v_item->>'valor_pago')::NUMERIC(15,2), 0),
      importado_em = v_now
    WHERE id = v_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION 'Operação bloqueada pelo RLS ou registro inexistente em financeiro_liquidacoes: %', v_id;
    END IF;
    v_liq_upd_count := v_liq_upd_count + 1;
  END LOOP;

  -- Coleta alertas de fora de vigência entre NEs tocadas
  IF array_length(v_nes_tocadas, 1) IS NOT NULL THEN
    SELECT COALESCE(array_agg(numero_nota_empenho), ARRAY[]::TEXT[])
    INTO v_alertas_fora_vigencia
    FROM public.financeiro_empenhos
    WHERE numero_nota_empenho = ANY(v_nes_tocadas)
      AND vinculo_automatico_detectado = 'ALERTA_FORA_DE_VIGENCIA';
  END IF;

  v_resumo := jsonb_build_object(
    'empenhos_insert', v_emp_ins_count,
    'empenhos_update', v_emp_upd_count,
    'empenhos_delete', v_emp_del_count,
    'eventos_insert', v_evt_ins_count,
    'eventos_update', v_evt_upd_count,
    'eventos_delete', v_evt_del_count,
    'liquidacoes_insert', v_liq_ins_count,
    'liquidacoes_update', v_liq_upd_count,
    'liquidacoes_delete', v_liq_del_count,
    'alertas_fora_vigencia', to_jsonb(v_alertas_fora_vigencia)
  );

  -- (11) Registro do lote de importação
  INSERT INTO public.importacoes_lotes (tipo, arquivos, hash_previa, resumo, usuario_id)
  VALUES (
    'EXECUCAO_FINANCEIRA',
    COALESCE(
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_lote->'arquivos', '[]'::jsonb))),
      ARRAY[]::TEXT[]
    ),
    COALESCE(v_lote->>'hash', ''),
    COALESCE(v_lote->'resumo', '{}'::jsonb) || v_resumo,
    v_uid
  )
  RETURNING id INTO v_lote_id;

  RETURN v_resumo || jsonb_build_object('lote_id', v_lote_id);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public;

-- ============================================================================
-- 5. RPC TRANSACIONAL: CARGA / ATUALIZAÇÃO EM LOTE DE CONTRATOS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_importar_contratos_lote(p_payload JSONB)
RETURNS JSONB AS $$
DECLARE
  v_role public.user_role;
  v_item JSONB;
  v_id UUID;
  v_row_count INTEGER;
  v_uid UUID := auth.uid();
  v_lote JSONB := COALESCE(p_payload->'lote', '{}'::jsonb);
  v_lote_id UUID;
  v_ins_count INTEGER := 0;
  v_upd_count INTEGER := 0;
  v_resumo JSONB;
BEGIN
  v_role := public.fn_get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('ADMIN', 'GESTOR_CONTRATOS') THEN
    RAISE EXCEPTION 'Permissão negada para importar contratos em lote.' USING ERRCODE = '42501';
  END IF;

  -- INSERT contratos novos
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'contratos_insert', '[]'::jsonb)) LOOP
    INSERT INTO public.contratos (
      tipo_formalizacao,
      tipo_contrato,
      tipo_licitacao,
      emergencial,
      numero_contrato,
      processo_sei,
      chave_siga_contrato,
      contratada_cnpj,
      contratada_razao_social,
      objeto,
      valor_inicial,
      valor_atualizado,
      data_publicacao_pncp,
      data_vigencia_inicio_original,
      data_vigencia_fim_original,
      data_vigencia_fim_atual,
      observacoes,
      status,
      created_by
    ) VALUES (
      (v_item->>'tipo_formalizacao')::public.tipo_instrumento,
      COALESCE(v_item->>'tipo_contrato', 'CONTINUO')::public.tipo_contrato,
      COALESCE(v_item->>'tipo_licitacao', 'PREGAO_ELETRONICO')::public.tipo_licitacao,
      COALESCE((v_item->>'emergencial')::BOOLEAN, false),
      NULLIF(v_item->>'numero_contrato', ''),
      v_item->>'processo_sei',
      v_item->>'chave_siga_contrato',
      v_item->>'contratada_cnpj',
      v_item->>'contratada_razao_social',
      v_item->>'objeto',
      (v_item->>'valor_inicial')::NUMERIC(15,2),
      (v_item->>'valor_inicial')::NUMERIC(15,2),
      (v_item->>'data_publicacao_pncp')::DATE,
      (v_item->>'data_vigencia_inicio_original')::DATE,
      (v_item->>'data_vigencia_fim_original')::DATE,
      (v_item->>'data_vigencia_fim_original')::DATE,
      NULLIF(v_item->>'observacoes', ''),
      COALESCE(v_item->>'status', 'VIGENTE')::public.status_instrumento,
      v_uid
    );
    v_ins_count := v_ins_count + 1;
  END LOOP;

  -- UPDATE contratos existentes (preserva aditivos/apostilamentos e recalcula totais)
  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'contratos_update', '[]'::jsonb)) LOOP
    v_id := (v_item->>'id')::UUID;
    UPDATE public.contratos
    SET
      tipo_formalizacao = COALESCE(NULLIF(v_item->>'tipo_formalizacao', '')::public.tipo_instrumento, tipo_formalizacao),
      tipo_contrato = COALESCE(NULLIF(v_item->>'tipo_contrato', '')::public.tipo_contrato, tipo_contrato),
      tipo_licitacao = COALESCE(NULLIF(v_item->>'tipo_licitacao', '')::public.tipo_licitacao, tipo_licitacao),
      emergencial = COALESCE((v_item->>'emergencial')::BOOLEAN, emergencial),
      numero_contrato = CASE
        WHEN v_item ? 'numero_contrato' THEN NULLIF(v_item->>'numero_contrato', '')
        ELSE numero_contrato
      END,
      processo_sei = COALESCE(NULLIF(v_item->>'processo_sei', ''), processo_sei),
      contratada_cnpj = COALESCE(NULLIF(v_item->>'contratada_cnpj', ''), contratada_cnpj),
      contratada_razao_social = COALESCE(NULLIF(v_item->>'contratada_razao_social', ''), contratada_razao_social),
      objeto = COALESCE(NULLIF(v_item->>'objeto', ''), objeto),
      valor_inicial = COALESCE((v_item->>'valor_inicial')::NUMERIC(15,2), valor_inicial),
      data_publicacao_pncp = COALESCE((v_item->>'data_publicacao_pncp')::DATE, data_publicacao_pncp),
      data_vigencia_inicio_original = COALESCE((v_item->>'data_vigencia_inicio_original')::DATE, data_vigencia_inicio_original),
      data_vigencia_fim_original = COALESCE((v_item->>'data_vigencia_fim_original')::DATE, data_vigencia_fim_original),
      observacoes = CASE
        WHEN v_item ? 'observacoes' THEN NULLIF(v_item->>'observacoes', '')
        ELSE observacoes
      END,
      status = COALESCE(NULLIF(v_item->>'status', '')::public.status_instrumento, status)
    WHERE id = v_id;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION 'Operação bloqueada pelo RLS ou contrato inexistente: %', v_id;
    END IF;

    PERFORM public.fn_recalcular_contrato(v_id);
    v_upd_count := v_upd_count + 1;
  END LOOP;

  v_resumo := jsonb_build_object(
    'contratos_insert', v_ins_count,
    'contratos_update', v_upd_count
  );

  INSERT INTO public.importacoes_lotes (tipo, arquivos, hash_previa, resumo, usuario_id)
  VALUES (
    'CARGA_CONTRATOS',
    COALESCE(
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_lote->'arquivos', '[]'::jsonb))),
      ARRAY[]::TEXT[]
    ),
    COALESCE(v_lote->>'hash', ''),
    COALESCE(v_lote->'resumo', '{}'::jsonb) || v_resumo,
    v_uid
  )
  RETURNING id INTO v_lote_id;

  RETURN v_resumo || jsonb_build_object('lote_id', v_lote_id);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public;

-- ============================================================================
-- 6. PERMISSÕES DE EXECUÇÃO DAS FUNÇÕES
-- ============================================================================

REVOKE ALL ON FUNCTION public.fn_recalcular_contrato(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_recalcular_contrato(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.fn_importar_execucao_financeira(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_importar_execucao_financeira(JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.fn_importar_contratos_lote(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_importar_contratos_lote(JSONB) TO authenticated;
