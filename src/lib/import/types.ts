import type {
  StatusInstrumento,
  TipoAlteracao,
  TipoContrato,
  TipoEventoEmpenho,
  TipoInstrumento,
  TipoLicitacao,
} from '../types/database.types';

export interface ImportIssue {
  linha: number | null;
  coluna?: string;
  mensagem: string;
  severidade: 'ERRO' | 'AVISO';
}

export interface FieldChange {
  campo: string;
  antes: string | number | boolean | null;
  depois: string | number | boolean | null;
}

export interface EmpenhoInsertPayload {
  contrato_id: string;
  processo_sei: string;
  chave_siga: string;
  numero_nota_empenho: string;
  tipo_empenho: 'ORDINARIO' | 'ESTIMATIVO' | 'GLOBAL';
  data_emissao: string;
  data_referencia_vigencia: string;
  programa_trabalho: string;
  natureza_despesa: string;
  fonte_recurso: string;
  valor_empenhado_inicial: number;
  unidade_orcamentaria: string | null;
  credor: string | null;
  acao_descricao: string | null;
  fonte_descricao: string | null;
  marcador_fonte: string | null;
  tipo_licitacao_siafe: string | null;
  nota_reserva: string | null;
  classificacao_prevista?: string;
}

export interface EmpenhoUpdatePayload extends EmpenhoInsertPayload {
  id: string;
  changes: FieldChange[];
}

export interface EmpenhoDeleteCandidate {
  id: string;
  numero_nota_empenho: string;
  contrato_id: string;
  chave_siga: string;
  data_emissao: string;
  valor_empenhado_inicial: number;
  eventosCount: number;
  liquidacoesCount: number;
  temConsumoAta: boolean;
}

export interface EventoUpsertPayload {
  id?: string;
  numero_ne_original: string;
  tipo_evento: TipoEventoEmpenho;
  numero_ne_evento: string;
  processo_sei: string;
  chave_siga: string | null;
  data_evento: string;
  valor_evento: number;
  motivo: string;
  changes?: FieldChange[];
}

export interface EventoDeleteCandidate {
  id: string;
  numero_ne_evento: string;
  numero_ne_original: string;
  tipo_evento: TipoEventoEmpenho;
  data_evento: string;
  valor_evento: number;
}

export interface LiquidacaoInsertPayload {
  numero_ne: string;
  processo_sei: string;
  numero_nota_fiscal: string;
  data_emissao_nota_fiscal: string;
  competencia_mes_ano: string;
  numero_nota_liquidacao: string;
  data_emissao_nl: string;
  valor_liquidado: number;
  ordem_bancaria: string | null;
  valor_pago: number;
}

export interface LiquidacaoUpdatePayload {
  id: string;
  numero_ne: string;
  numero_nota_liquidacao: string;
  ordem_bancaria: string | null;
  valor_liquidado: number;
  valor_pago: number;
  changes: FieldChange[];
}

export interface LiquidacaoDeleteCandidate {
  id: string;
  numero_nota_liquidacao: string;
  numero_ne: string;
  valor_liquidado: number;
  ordem_bancaria: string | null;
}

export interface IgnoredItem {
  origem: 'EMPENHO' | 'EVENTO' | 'LIQUIDACAO';
  linha: number | null;
  identificador: string;
  chave_siga?: string;
  motivo: string;
}

export interface FinanceiroDiffOps {
  empenhos_insert: EmpenhoInsertPayload[];
  empenhos_update: EmpenhoUpdatePayload[];
  eventos_upsert: EventoUpsertPayload[];
  liquidacoes_insert: LiquidacaoInsertPayload[];
  liquidacoes_update: LiquidacaoUpdatePayload[];
}

export interface FinanceiroDiffPreview {
  erros: ImportIssue[];
  avisos: ImportIssue[];
  empenhos: {
    inserts: EmpenhoInsertPayload[];
    updates: EmpenhoUpdatePayload[];
    deleteCandidates: EmpenhoDeleteCandidate[];
  };
  eventos: {
    inserts: EventoUpsertPayload[];
    updates: EventoUpsertPayload[];
    deleteCandidates: EventoDeleteCandidate[];
  };
  liquidacoes: {
    inserts: LiquidacaoInsertPayload[];
    updates: LiquidacaoUpdatePayload[];
    deleteCandidates: LiquidacaoDeleteCandidate[];
  };
  ignorados: IgnoredItem[];
  resumo: {
    totalLinhasEmpenhos: number;
    totalLinhasExecucao: number;
    empenhosInsert: number;
    empenhosUpdate: number;
    empenhosDeleteCandidatos: number;
    eventosInsert: number;
    eventosUpdate: number;
    eventosDeleteCandidatos: number;
    liquidacoesInsert: number;
    liquidacoesUpdate: number;
    liquidacoesDeleteCandidatos: number;
    ignorados: number;
    alertasForaVigenciaPrevistos: number;
  };
  ops: FinanceiroDiffOps;
}

export interface ContratoInsertPayload {
  tipo_formalizacao: TipoInstrumento;
  tipo_contrato: TipoContrato;
  tipo_licitacao: TipoLicitacao;
  emergencial: boolean;
  numero_contrato: string | null;
  processo_sei: string;
  chave_siga_contrato: string;
  contratada_cnpj: string;
  contratada_razao_social: string;
  objeto: string;
  valor_inicial: number;
  data_publicacao_pncp: string;
  data_vigencia_inicio_original: string;
  data_vigencia_fim_original: string;
  observacoes: string | null;
  status: StatusInstrumento;
}

export interface ContratoUpdatePayload extends ContratoInsertPayload {
  id: string;
  changes: FieldChange[];
}

export interface ContratosDiffPreview {
  erros: ImportIssue[];
  avisos: ImportIssue[];
  inserts: ContratoInsertPayload[];
  updates: ContratoUpdatePayload[];
  ausentesNoArquivo: Array<{
    id: string;
    numero_contrato: string | null;
    chave_siga_contrato: string;
    contratada_razao_social: string;
  }>;
  resumo: {
    totalLinhas: number;
    inserts: number;
    updates: number;
    ausentes: number;
  };
}

export interface DocumentoSugestoes {
  tipoDetectado: 'ALTERACAO' | 'FISCAIS' | 'CONTRATO';
  contrato: {
    numero_contrato?: string;
    processo_sei?: string;
    chave_siga_contrato?: string;
    contratada_cnpj?: string;
    contratada_razao_social?: string;
    objeto?: string;
    valor_inicial?: number;
    data_vigencia_inicio_original?: string;
    data_vigencia_fim_original?: string;
    data_publicacao_pncp?: string;
  };
  alteracao: {
    procedimento?: string;
    processo_sei?: string;
    chave_siga_termo?: string;
    tipo?: TipoAlteracao;
    justificativa_resumo?: string;
    valor_diferenca?: number;
    data_assinatura?: string;
    vigencia_termo_inicio?: string;
    vigencia_termo_fim?: string;
    publicacao_doerj_data?: string;
    publicacao_doerj_pagina?: string;
    publicacao_pncp_data?: string;
  };
  fiscais: Array<{
    nome: string;
    id_funcional: string;
    funcao: 'GESTOR' | 'FISCAL_TECNICO' | 'FISCAL_ADMINISTRATIVO' | 'SUPLENTE';
    portaria_designacao?: string;
    data_publicacao_doerj?: string;
    data_inicio?: string;
  }>;
  evidencias: Record<
    string,
    {
      trecho: string;
      confianca: 'ALTA' | 'MEDIA' | 'BAIXA';
    }
  >;
}

export type DoerjTabela =
  | 'extrato_instrumento_contratual'
  | 'extrato_termo_aditivo'
  | 'extrato_termo';

export interface DoerjRegistro {
  tabela: DoerjTabela;
  id_registro: number;
  tipo: string | null;
  data_publicacao: string | null;
  ano: number | null;
  texto: string;
  arquivo_origem: string | null;
  imported_at: string | null;
  pagina?: string | null;
  jornal?: string | null;
  url_origem?: string | null;
  view_path?: string | null;
  snippet?: string | null;
  texto_carregado?: boolean;
  match_origem?: 'PROCESSO_SEI' | 'CONTRATO_SEMPI' | 'TERMO_LIVRE';
}

export interface DoerjRegistroEnriquecido extends DoerjRegistro {
  sugestoes: DocumentoSugestoes;
  jaRegistrado?: {
    id: string;
    procedimento: string;
  } | null;
}
