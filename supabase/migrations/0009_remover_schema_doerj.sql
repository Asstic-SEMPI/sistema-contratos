-- ============================================================================
-- SGC-SEMPI/RJ — Migration 0009
-- Remove o schema `doerj` e as funções RPC antigas de busca em banco.
-- A busca passa a ser feita ao vivo no portal oficial do IOERJ.
-- ============================================================================

DROP FUNCTION IF EXISTS public.fn_buscar_doerj_por_sei(text, text, integer);
DROP FUNCTION IF EXISTS public.fn_buscar_doerj_por_sei(text, text, integer, text, text);
DROP SCHEMA IF EXISTS doerj CASCADE;
