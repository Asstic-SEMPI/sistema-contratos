-- ============================================================================
-- SGC-SEMPI/RJ — Migration 0010
-- Adiciona flag `reajuste_indice` em `alteracoes_contratuais` para indicar
-- que o acréscimo em ADITIVO_VALOR / ADITIVO_MISTO decorre de reajuste por
-- índice oficial / repactuação (Art. 136 Lei 14.133/2021), não consumindo
-- o teto legal de 25% do Art. 125.
-- ============================================================================

ALTER TABLE public.alteracoes_contratuais
  ADD COLUMN IF NOT EXISTS reajuste_indice BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.alteracoes_contratuais.reajuste_indice IS
  'Indica se o acréscimo em ADITIVO_VALOR ou ADITIVO_MISTO é oriundo de reajuste por índice/repactuação (Art. 136 Lei 14.133/21), não consumindo o teto legal de 25% do Art. 125.';
