-- ============================================================================
-- SGC-SEMPI/RJ — Migration 0011
-- Adiciona suporte a Renovação de Prazo Parcial / Proporcional em
-- `alteracoes_contratuais` (para prorrogações de contratos contínuos por
-- período inferior ao ciclo padrão pactuado, preservando a base integral de
-- renovação e a apuração correta do teto de 25% do Art. 125).
-- ============================================================================

ALTER TABLE public.alteracoes_contratuais
  ADD COLUMN IF NOT EXISTS renovacao_parcial BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS valor_renovacao_prazo NUMERIC(15,2);

COMMENT ON COLUMN public.alteracoes_contratuais.renovacao_parcial IS
  'Indica se o aditivo de prazo/misto em contrato contínuo corresponde a renovação por período inferior ao ciclo padrão pactuado, usando valor proporcional/customizado em vez do valor integral da base.';

COMMENT ON COLUMN public.alteracoes_contratuais.valor_renovacao_prazo IS
  'Valor específico da parcela de renovação de prazo quando renovacao_parcial = true (usado como referência no ADITIVO_PRAZO e para separar a parcela de prazo do acréscimo no ADITIVO_MISTO).';
