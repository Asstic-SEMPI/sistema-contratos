export function traduzirErroPg(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return 'Erro desconhecido no banco de dados.';
  const code = error.code || '';
  const msg = error.message || '';

  if (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('Could not find the function') ||
    msg.includes('importacoes_lotes')
  ) {
    return 'Migração 0006 não aplicada: execute supabase/migrations/0006_importacao_execucao_e_captura.sql no SQL Editor do Supabase.';
  }

  if (msg.includes('chk_anulacao_limite')) {
    return 'Operação bloqueada pela auditoria contábil: as anulações superam o saldo empenhado da NE.';
  }

  if (msg.includes('chk_empenho_nao_excede_cota')) {
    return 'Operação bloqueada: o consumo ultrapassa a cota da SEMPI na Ata de Registro de Preços.';
  }

  if (code === '23505') {
    if (msg.includes('numero_nota_empenho')) {
      return 'Duplicidade detectada: já existe uma Nota de Empenho (NE) cadastrada com esse número.';
    }
    if (msg.includes('numero_ne_evento')) {
      return 'Duplicidade detectada: já existe um evento de empenho registrado com esse número de NE.';
    }
    if (msg.includes('numero_nota_liquidacao')) {
      return 'Duplicidade detectada: já existe uma Nota de Liquidação (NL) cadastrada com esse número.';
    }
    if (msg.includes('chave_siga_contrato')) {
      return 'Duplicidade detectada: já existe um contrato cadastrado com esta Chave SIGA.';
    }
    if (msg.includes('numero_contrato')) {
      return 'Duplicidade detectada: já existe um contrato cadastrado com este número.';
    }
    return `Registro duplicado no banco de dados: ${msg}`;
  }

  if (code === '42501') {
    return 'Permissão negada pelo controle de acesso (RBAC / RLS) do banco de dados.';
  }

  if (code === 'P0001') {
    return msg;
  }

  return msg || 'Falha ao gravar alterações no banco de dados.';
}
