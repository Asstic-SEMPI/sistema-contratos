import type { ParsedEmpenhosResult } from './siafe-empenhos';
import type { ParsedExecucaoResult } from './siafe-execucao';
import {
  formatCompetenciaMesAno,
  formatYearFromISO,
  normalizeChaveSiga,
} from './text-normalize';
import type {
  EmpenhoDeleteCandidate,
  EmpenhoInsertPayload,
  EmpenhoUpdatePayload,
  EventoDeleteCandidate,
  EventoUpsertPayload,
  FieldChange,
  FinanceiroDiffPreview,
  IgnoredItem,
  ImportIssue,
  LiquidacaoDeleteCandidate,
  LiquidacaoInsertPayload,
  LiquidacaoUpdatePayload,
} from './types';
import type {
  StatusInstrumento,
  TipoAlteracao,
  TipoEventoEmpenho,
} from '../types/database.types';

export interface SnapshotAlteracao {
  id: string;
  procedimento: string;
  tipo: TipoAlteracao;
  vigencia_termo_inicio: string | null;
  vigencia_termo_fim: string | null;
}

export interface SnapshotContrato {
  id: string;
  chave_siga_contrato: string;
  processo_sei: string;
  contratada_cnpj: string;
  numero_contrato: string | null;
  status: StatusInstrumento;
  data_vigencia_inicio_original: string;
  data_vigencia_fim_original: string;
  alteracoes_contratuais: SnapshotAlteracao[];
}

export interface SnapshotEvento {
  id: string;
  empenho_original_id: string;
  tipo_evento: TipoEventoEmpenho;
  numero_ne_evento: string;
  processo_sei: string;
  chave_siga: string | null;
  data_evento: string;
  valor_evento: number;
  motivo: string;
}

export interface SnapshotLiquidacao {
  id: string;
  empenho_id: string;
  processo_sei: string;
  numero_nota_fiscal: string;
  data_emissao_nota_fiscal: string;
  competencia_mes_ano: string;
  numero_nota_liquidacao: string;
  data_emissao_nl: string;
  valor_liquidado: number;
  ordem_bancaria?: string | null;
  valor_pago?: number;
}

export interface SnapshotEmpenho {
  id: string;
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
  unidade_orcamentaria?: string | null;
  credor?: string | null;
  acao_descricao?: string | null;
  fonte_descricao?: string | null;
  marcador_fonte?: string | null;
  tipo_licitacao_siafe?: string | null;
  nota_reserva?: string | null;
  financeiro_empenhos_eventos?: SnapshotEvento[];
  financeiro_liquidacoes?: SnapshotLiquidacao[];
  atas_consumo_empenhos?: Array<{ id: string }>;
}

export interface FinanceiroSnapshot {
  contratos: SnapshotContrato[];
  empenhos: SnapshotEmpenho[];
}

function numbersEqual(a: number | null | undefined, b: number | null | undefined): boolean {
  const na = Number(a ?? 0);
  const nb = Number(b ?? 0);
  return Math.abs(na - nb) < 0.005;
}

function stringsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? '').trim() === (b ?? '').trim();
}

export function matchContratoByChaveSiga(
  chaveRegistroNorm: string,
  contratos: SnapshotContrato[]
): { contrato: SnapshotContrato | null; ambiguo: SnapshotContrato[] } {
  if (!chaveRegistroNorm) return { contrato: null, ambiguo: [] };

  const candidatos = contratos
    .map((c) => ({
      contrato: c,
      chaveNorm: normalizeChaveSiga(c.chave_siga_contrato),
    }))
    .filter(({ chaveNorm }) => {
      if (chaveNorm.length < 6) return false;
      if (chaveNorm.startsWith('SIGA-DRAFT')) return false;
      return chaveRegistroNorm.includes(chaveNorm);
    });

  if (candidatos.length === 0) {
    return { contrato: null, ambiguo: [] };
  }

  candidatos.sort((a, b) => b.chaveNorm.length - a.chaveNorm.length);
  const maxLen = candidatos[0].chaveNorm.length;
  const empatados = candidatos
    .filter((c) => c.chaveNorm.length === maxLen)
    .map((c) => c.contrato);

  if (empatados.length > 1) {
    return { contrato: null, ambiguo: empatados };
  }

  return { contrato: candidatos[0].contrato, ambiguo: [] };
}

export function preverClassificacaoVigencia(
  dataRef: string,
  contrato: SnapshotContrato
): string {
  const aditivosPrazo = [...(contrato.alteracoes_contratuais || [])]
    .filter(
      (a) =>
        (a.tipo === 'ADITIVO_PRAZO' || a.tipo === 'ADITIVO_MISTO') &&
        a.vigencia_termo_inicio &&
        a.vigencia_termo_fim
    )
    .sort((a, b) =>
      (b.vigencia_termo_inicio || '').localeCompare(a.vigencia_termo_inicio || '')
    );

  const matchAditivo = aditivosPrazo.find(
    (a) =>
      dataRef >= (a.vigencia_termo_inicio || '') &&
      dataRef <= (a.vigencia_termo_fim || '')
  );

  if (matchAditivo) {
    return `${matchAditivo.procedimento} (prévia — confirmada pela trigger)`;
  }

  if (
    dataRef >= contrato.data_vigencia_inicio_original &&
    dataRef <= contrato.data_vigencia_fim_original
  ) {
    return 'CONTRATO_INICIAL (prévia — confirmada pela trigger)';
  }

  return 'ALERTA_FORA_DE_VIGENCIA';
}

export function computeFinanceiroDiff(
  parsedStep1: ParsedEmpenhosResult | null,
  parsedStep2: ParsedExecucaoResult | null,
  snapshot: FinanceiroSnapshot,
  dataBaseExtrato: string
): FinanceiroDiffPreview {
  const erros: ImportIssue[] = [];
  const avisos: ImportIssue[] = [];
  const ignorados: IgnoredItem[] = [];

  if (parsedStep1) {
    erros.push(...parsedStep1.erros);
    avisos.push(...parsedStep1.avisos);
  }
  if (parsedStep2) {
    erros.push(...parsedStep2.erros);
    avisos.push(...parsedStep2.avisos);
  }

  const empenhosByNE = new Map<string, SnapshotEmpenho>();
  const eventosByNE = new Map<string, { evento: SnapshotEvento; empenho: SnapshotEmpenho }>();
  const liquidacoesByNL = new Map<string, { liq: SnapshotLiquidacao; empenho: SnapshotEmpenho }>();

  for (const emp of snapshot.empenhos) {
    empenhosByNE.set(emp.numero_nota_empenho.toUpperCase(), emp);
    for (const evt of emp.financeiro_empenhos_eventos || []) {
      eventosByNE.set(evt.numero_ne_evento.toUpperCase(), { evento: evt, empenho: emp });
    }
    for (const liq of emp.financeiro_liquidacoes || []) {
      liquidacoesByNL.set(liq.numero_nota_liquidacao.toUpperCase(), { liq, empenho: emp });
    }
  }

  const contratoById = new Map<string, SnapshotContrato>();
  for (const c of snapshot.contratos) {
    contratoById.set(c.id, c);
  }

  const empenhosInserts: EmpenhoInsertPayload[] = [];
  const empenhosUpdates: EmpenhoUpdatePayload[] = [];
  const empenhosDeleteCandidates: EmpenhoDeleteCandidate[] = [];

  const eventosInserts: EventoUpsertPayload[] = [];
  const eventosUpdates: EventoUpsertPayload[] = [];
  const eventosDeleteCandidates: EventoDeleteCandidate[] = [];

  const liquidacoesInserts: LiquidacaoInsertPayload[] = [];
  const liquidacoesUpdates: LiquidacaoUpdatePayload[] = [];
  const liquidacoesDeleteCandidates: LiquidacaoDeleteCandidate[] = [];

  const contratosCasadosIds = new Set<string>();
  const anosArquivoEmpenhos = new Set<string>();
  const nesOriginaisNoArquivo = new Set<string>();
  const nesEventosNoArquivo = new Set<string>();
  const empenhoOriginalContratoMap = new Map<string, SnapshotContrato>();

  for (const emp of snapshot.empenhos) {
    const c = contratoById.get(emp.contrato_id);
    if (c) empenhoOriginalContratoMap.set(emp.numero_nota_empenho.toUpperCase(), c);
  }

  // 1. Processamento do Passo 1 (Empenhos originais + Eventos)
  if (parsedStep1) {
    for (const item of parsedStep1.originais) {
      anosArquivoEmpenhos.add(formatYearFromISO(item.data_emissao));

      const match = matchContratoByChaveSiga(item.chave_siga_norm, snapshot.contratos);
      if (match.ambiguo.length > 0) {
        erros.push({
          linha: item.linha,
          coluna: 'Chave SIGA',
          mensagem: `Chave SIGA ambígua para NE ${item.numero_nota_empenho}: corresponde a ${match.ambiguo.map((c) => c.chave_siga_contrato).join(' e ')}.`,
          severidade: 'ERRO',
        });
        continue;
      }

      if (!match.contrato) {
        ignorados.push({
          origem: 'EMPENHO',
          linha: item.linha,
          identificador: item.numero_nota_empenho,
          chave_siga: item.chave_siga,
          motivo: 'Nenhum contrato cadastrado contém esta Chave SIGA.',
        });
        avisos.push({
          linha: item.linha,
          coluna: 'Chave SIGA',
          mensagem: `NE ${item.numero_nota_empenho} ignorada: Chave SIGA "${item.chave_siga}" não vinculada a nenhum contrato.`,
          severidade: 'AVISO',
        });
        continue;
      }

      const contrato = match.contrato;
      if (nesOriginaisNoArquivo.has(item.numero_nota_empenho)) {
        erros.push({
          linha: item.linha,
          coluna: 'Nota de Empenho',
          mensagem: `Nota de Empenho ${item.numero_nota_empenho} duplicada entre registros vinculados a contratos.`,
          severidade: 'ERRO',
        });
        continue;
      }
      contratosCasadosIds.add(contrato.id);
      nesOriginaisNoArquivo.add(item.numero_nota_empenho);
      empenhoOriginalContratoMap.set(item.numero_nota_empenho, contrato);

      const contratoCNPJ = contrato.contratada_cnpj.replace(/\D/g, '');
      if (item.credor_cnpj && contratoCNPJ && item.credor_cnpj !== contratoCNPJ) {
        avisos.push({
          linha: item.linha,
          coluna: 'Credor',
          mensagem: `NE ${item.numero_nota_empenho}: CNPJ do credor (${item.credor_cnpj}) diverge do CNPJ do contrato (${contratoCNPJ}).`,
          severidade: 'AVISO',
        });
      }

      const existente = empenhosByNE.get(item.numero_nota_empenho);
      const classificacaoPrevista = preverClassificacaoVigencia(
        existente ? existente.data_referencia_vigencia : item.data_emissao,
        contrato
      );

      if (!existente) {
        empenhosInserts.push({
          contrato_id: contrato.id,
          processo_sei: contrato.processo_sei,
          chave_siga: item.chave_siga,
          numero_nota_empenho: item.numero_nota_empenho,
          tipo_empenho: item.tipo_empenho,
          data_emissao: item.data_emissao,
          data_referencia_vigencia: item.data_emissao,
          programa_trabalho: item.programa_trabalho,
          natureza_despesa: 'NAO INFORMADA',
          fonte_recurso: item.fonte_recurso,
          valor_empenhado_inicial: item.valor_empenhado_inicial,
          unidade_orcamentaria: item.unidade_orcamentaria,
          credor: item.credor,
          acao_descricao: item.acao_descricao,
          fonte_descricao: item.fonte_descricao,
          marcador_fonte: item.marcador_fonte,
          tipo_licitacao_siafe: item.tipo_licitacao_siafe,
          nota_reserva: item.nota_reserva,
          classificacao_prevista: classificacaoPrevista,
        });
      } else {
        const changes: FieldChange[] = [];
        if (existente.contrato_id !== contrato.id) {
          changes.push({ campo: 'contrato_id', antes: existente.contrato_id, depois: contrato.id });
          avisos.push({
            linha: item.linha,
            coluna: 'Chave SIGA',
            mensagem: `NE ${item.numero_nota_empenho} sofrerá revinculação de contrato.`,
            severidade: 'AVISO',
          });
        }
        if (!stringsEqual(existente.chave_siga, item.chave_siga)) {
          changes.push({ campo: 'chave_siga', antes: existente.chave_siga, depois: item.chave_siga });
        }
        if (existente.tipo_empenho !== item.tipo_empenho) {
          changes.push({ campo: 'tipo_empenho', antes: existente.tipo_empenho, depois: item.tipo_empenho });
        }
        if (existente.data_emissao !== item.data_emissao) {
          changes.push({ campo: 'data_emissao', antes: existente.data_emissao, depois: item.data_emissao });
        }
        if (!stringsEqual(existente.programa_trabalho, item.programa_trabalho)) {
          changes.push({
            campo: 'programa_trabalho',
            antes: existente.programa_trabalho,
            depois: item.programa_trabalho,
          });
        }
        if (!stringsEqual(existente.fonte_recurso, item.fonte_recurso)) {
          changes.push({ campo: 'fonte_recurso', antes: existente.fonte_recurso, depois: item.fonte_recurso });
        }
        if (!numbersEqual(existente.valor_empenhado_inicial, item.valor_empenhado_inicial)) {
          changes.push({
            campo: 'valor_empenhado_inicial',
            antes: existente.valor_empenhado_inicial,
            depois: item.valor_empenhado_inicial,
          });
        }
        if (!stringsEqual(existente.unidade_orcamentaria, item.unidade_orcamentaria)) {
          changes.push({
            campo: 'unidade_orcamentaria',
            antes: existente.unidade_orcamentaria ?? null,
            depois: item.unidade_orcamentaria,
          });
        }
        if (!stringsEqual(existente.credor, item.credor)) {
          changes.push({ campo: 'credor', antes: existente.credor ?? null, depois: item.credor });
        }
        if (!stringsEqual(existente.acao_descricao, item.acao_descricao)) {
          changes.push({
            campo: 'acao_descricao',
            antes: existente.acao_descricao ?? null,
            depois: item.acao_descricao,
          });
        }
        if (!stringsEqual(existente.fonte_descricao, item.fonte_descricao)) {
          changes.push({
            campo: 'fonte_descricao',
            antes: existente.fonte_descricao ?? null,
            depois: item.fonte_descricao,
          });
        }
        if (!stringsEqual(existente.marcador_fonte, item.marcador_fonte)) {
          changes.push({
            campo: 'marcador_fonte',
            antes: existente.marcador_fonte ?? null,
            depois: item.marcador_fonte,
          });
        }
        if (!stringsEqual(existente.tipo_licitacao_siafe, item.tipo_licitacao_siafe)) {
          changes.push({
            campo: 'tipo_licitacao_siafe',
            antes: existente.tipo_licitacao_siafe ?? null,
            depois: item.tipo_licitacao_siafe,
          });
        }
        if (!stringsEqual(existente.nota_reserva, item.nota_reserva)) {
          changes.push({
            campo: 'nota_reserva',
            antes: existente.nota_reserva ?? null,
            depois: item.nota_reserva,
          });
        }

        if (changes.length > 0) {
          empenhosUpdates.push({
            id: existente.id,
            contrato_id: contrato.id,
            processo_sei: existente.processo_sei,
            chave_siga: item.chave_siga,
            numero_nota_empenho: item.numero_nota_empenho,
            tipo_empenho: item.tipo_empenho,
            data_emissao: item.data_emissao,
            data_referencia_vigencia: existente.data_referencia_vigencia,
            programa_trabalho: item.programa_trabalho,
            natureza_despesa: existente.natureza_despesa,
            fonte_recurso: item.fonte_recurso,
            valor_empenhado_inicial: item.valor_empenhado_inicial,
            unidade_orcamentaria: item.unidade_orcamentaria,
            credor: item.credor,
            acao_descricao: item.acao_descricao,
            fonte_descricao: item.fonte_descricao,
            marcador_fonte: item.marcador_fonte,
            tipo_licitacao_siafe: item.tipo_licitacao_siafe,
            nota_reserva: item.nota_reserva,
            classificacao_prevista: classificacaoPrevista,
            changes,
          });
        }
      }
    }

    // Eventos (Reforço / Anulação)
    for (const evt of parsedStep1.eventos) {
      anosArquivoEmpenhos.add(formatYearFromISO(evt.data_evento));
      const contratoOriginal = empenhoOriginalContratoMap.get(evt.numero_ne_original);
      if (!contratoOriginal) {
        ignorados.push({
          origem: 'EVENTO',
          linha: evt.linha,
          identificador: evt.numero_ne_evento,
          chave_siga: evt.chave_siga || undefined,
          motivo: `NE original ${evt.numero_ne_original} não encontrada no arquivo nem no banco.`,
        });
        avisos.push({
          linha: evt.linha,
          coluna: 'Documento Alterado NE',
          mensagem: `Evento ${evt.numero_ne_evento} ignorado: NE original ${evt.numero_ne_original} não encontrada.`,
          severidade: 'AVISO',
        });
        continue;
      }

      nesEventosNoArquivo.add(evt.numero_ne_evento);
      contratosCasadosIds.add(contratoOriginal.id);

      const existente = eventosByNE.get(evt.numero_ne_evento);
      if (!existente) {
        eventosInserts.push({
          numero_ne_original: evt.numero_ne_original,
          tipo_evento: evt.tipo_evento,
          numero_ne_evento: evt.numero_ne_evento,
          processo_sei: contratoOriginal.processo_sei,
          chave_siga: evt.chave_siga,
          data_evento: evt.data_evento,
          valor_evento: evt.valor_evento,
          motivo: evt.motivo,
        });
      } else {
        const changes: FieldChange[] = [];
        if (existente.empenho.numero_nota_empenho !== evt.numero_ne_original) {
          changes.push({
            campo: 'numero_ne_original',
            antes: existente.empenho.numero_nota_empenho,
            depois: evt.numero_ne_original,
          });
        }
        if (existente.evento.tipo_evento !== evt.tipo_evento) {
          changes.push({
            campo: 'tipo_evento',
            antes: existente.evento.tipo_evento,
            depois: evt.tipo_evento,
          });
        }
        if (!stringsEqual(existente.evento.chave_siga, evt.chave_siga)) {
          changes.push({
            campo: 'chave_siga',
            antes: existente.evento.chave_siga ?? null,
            depois: evt.chave_siga,
          });
        }
        if (existente.evento.data_evento !== evt.data_evento) {
          changes.push({
            campo: 'data_evento',
            antes: existente.evento.data_evento,
            depois: evt.data_evento,
          });
        }
        if (!numbersEqual(existente.evento.valor_evento, evt.valor_evento)) {
          changes.push({
            campo: 'valor_evento',
            antes: existente.evento.valor_evento,
            depois: evt.valor_evento,
          });
        }

        if (changes.length > 0) {
          eventosUpdates.push({
            id: existente.evento.id,
            numero_ne_original: evt.numero_ne_original,
            tipo_evento: evt.tipo_evento,
            numero_ne_evento: evt.numero_ne_evento,
            processo_sei: existente.evento.processo_sei,
            chave_siga: evt.chave_siga,
            data_evento: evt.data_evento,
            valor_evento: evt.valor_evento,
            motivo: evt.motivo,
            changes,
          });
        }
      }
    }

    // Recorte de candidatos a DELETE de empenhos e eventos
    for (const emp of snapshot.empenhos) {
      const anoEmp = formatYearFromISO(emp.data_emissao);
      const empenhoNoRecorte =
        contratosCasadosIds.has(emp.contrato_id) && anosArquivoEmpenhos.has(anoEmp);

      if (empenhoNoRecorte && !nesOriginaisNoArquivo.has(emp.numero_nota_empenho)) {
        empenhosDeleteCandidates.push({
          id: emp.id,
          numero_nota_empenho: emp.numero_nota_empenho,
          contrato_id: emp.contrato_id,
          chave_siga: emp.chave_siga,
          data_emissao: emp.data_emissao,
          valor_empenhado_inicial: emp.valor_empenhado_inicial,
          eventosCount: (emp.financeiro_empenhos_eventos || []).length,
          liquidacoesCount: (emp.financeiro_liquidacoes || []).length,
          temConsumoAta: (emp.atas_consumo_empenhos || []).length > 0,
        });
      } else if (empenhoNoRecorte || nesOriginaisNoArquivo.has(emp.numero_nota_empenho)) {
        for (const evt of emp.financeiro_empenhos_eventos || []) {
          const anoEvt = formatYearFromISO(evt.data_evento);
          if (
            anosArquivoEmpenhos.has(anoEvt) &&
            !nesEventosNoArquivo.has(evt.numero_ne_evento)
          ) {
            eventosDeleteCandidates.push({
              id: evt.id,
              numero_ne_evento: evt.numero_ne_evento,
              numero_ne_original: emp.numero_nota_empenho,
              tipo_evento: evt.tipo_evento,
              data_evento: evt.data_evento,
              valor_evento: evt.valor_evento,
            });
          }
        }
      }
    }
  }

  // 2. Processamento do Passo 2 (Execução / Liquidações / OBs)
  if (parsedStep2) {
    const eventoParaOriginalMap = new Map<string, string>();
    for (const emp of snapshot.empenhos) {
      for (const evt of emp.financeiro_empenhos_eventos || []) {
        eventoParaOriginalMap.set(evt.numero_ne_evento, emp.numero_nota_empenho);
      }
    }
    if (parsedStep1) {
      for (const evt of parsedStep1.eventos) {
        if (empenhoOriginalContratoMap.has(evt.numero_ne_original)) {
          eventoParaOriginalMap.set(evt.numero_ne_evento, evt.numero_ne_original);
        }
      }
    }

    const resolverNEFinal = (ne: string): string | null => {
      if (empenhoOriginalContratoMap.has(ne)) return ne;
      const orig = eventoParaOriginalMap.get(ne);
      if (orig && empenhoOriginalContratoMap.has(orig)) return orig;
      return null;
    };

    const nesPresentesResolvidas = new Set<string>();
    const nlsNoArquivo = new Set<string>();

    for (const ne of parsedStep2.nesPresentes) {
      const resolvida = resolverNEFinal(ne);
      if (resolvida) nesPresentesResolvidas.add(resolvida);
    }

    for (const liq of parsedStep2.liquidacoes) {
      const neResolvida = resolverNEFinal(liq.numero_ne);
      if (!neResolvida) {
        ignorados.push({
          origem: 'LIQUIDACAO',
          linha: liq.linha,
          identificador: liq.numero_nota_liquidacao,
          motivo: `NE ${liq.numero_ne} não encontrada entre os empenhos vinculados.`,
        });
        avisos.push({
          linha: liq.linha,
          coluna: 'Nota de Empenho',
          mensagem: `NL ${liq.numero_nota_liquidacao} ignorada: NE ${liq.numero_ne} não vinculada a contrato.`,
          severidade: 'AVISO',
        });
        continue;
      }

      const contrato = empenhoOriginalContratoMap.get(neResolvida)!;
      if (nlsNoArquivo.has(liq.numero_nota_liquidacao)) {
        erros.push({
          linha: liq.linha,
          coluna: 'Nota de Liquidação',
          mensagem: `Nota de Liquidação ${liq.numero_nota_liquidacao} duplicada entre liquidações vinculadas a contratos.`,
          severidade: 'ERRO',
        });
        continue;
      }
      nlsNoArquivo.add(liq.numero_nota_liquidacao);

      const existente = liquidacoesByNL.get(liq.numero_nota_liquidacao);
      if (!existente) {
        liquidacoesInserts.push({
          numero_ne: neResolvida,
          processo_sei: contrato.processo_sei,
          numero_nota_fiscal: 'A INFORMAR',
          data_emissao_nota_fiscal: dataBaseExtrato,
          competencia_mes_ano: formatCompetenciaMesAno(dataBaseExtrato),
          numero_nota_liquidacao: liq.numero_nota_liquidacao,
          data_emissao_nl: dataBaseExtrato,
          valor_liquidado: liq.valor_liquidado,
          ordem_bancaria: liq.ordem_bancaria,
          valor_pago: liq.valor_pago,
        });
      } else {
        const changes: FieldChange[] = [];
        if (existente.empenho.numero_nota_empenho !== neResolvida) {
          changes.push({
            campo: 'numero_ne',
            antes: existente.empenho.numero_nota_empenho,
            depois: neResolvida,
          });
        }
        if (!stringsEqual(existente.liq.ordem_bancaria, liq.ordem_bancaria)) {
          changes.push({
            campo: 'ordem_bancaria',
            antes: existente.liq.ordem_bancaria ?? null,
            depois: liq.ordem_bancaria,
          });
        }
        if (!numbersEqual(existente.liq.valor_liquidado, liq.valor_liquidado)) {
          changes.push({
            campo: 'valor_liquidado',
            antes: existente.liq.valor_liquidado,
            depois: liq.valor_liquidado,
          });
        }
        if (!numbersEqual(existente.liq.valor_pago ?? 0, liq.valor_pago)) {
          changes.push({
            campo: 'valor_pago',
            antes: existente.liq.valor_pago ?? 0,
            depois: liq.valor_pago,
          });
        }

        if (changes.length > 0) {
          liquidacoesUpdates.push({
            id: existente.liq.id,
            numero_ne: neResolvida,
            numero_nota_liquidacao: liq.numero_nota_liquidacao,
            ordem_bancaria: liq.ordem_bancaria,
            valor_liquidado: liq.valor_liquidado,
            valor_pago: liq.valor_pago,
            changes,
          });
        }
      }
    }

    // Candidatos a DELETE de liquidações das NEs presentes no Passo 2
    for (const emp of snapshot.empenhos) {
      if (!nesPresentesResolvidas.has(emp.numero_nota_empenho)) continue;
      for (const liq of emp.financeiro_liquidacoes || []) {
        if (!nlsNoArquivo.has(liq.numero_nota_liquidacao)) {
          liquidacoesDeleteCandidates.push({
            id: liq.id,
            numero_nota_liquidacao: liq.numero_nota_liquidacao,
            numero_ne: emp.numero_nota_empenho,
            valor_liquidado: liq.valor_liquidado,
            ordem_bancaria: liq.ordem_bancaria ?? null,
          });
        }
      }
    }

    // Conferência de Despesas Empenhadas vs Saldo Líquido Projetado
    const saldoProjetadoPorNE = new Map<string, number>();
    for (const emp of snapshot.empenhos) {
      let saldo = Number(emp.valor_empenhado_inicial);
      for (const evt of emp.financeiro_empenhos_eventos || []) {
        if (evt.tipo_evento === 'REFORCO') saldo += Number(evt.valor_evento);
        else saldo -= Number(evt.valor_evento);
      }
      saldoProjetadoPorNE.set(emp.numero_nota_empenho, saldo);
    }
    for (const ins of empenhosInserts) {
      saldoProjetadoPorNE.set(ins.numero_nota_empenho, ins.valor_empenhado_inicial);
    }
    for (const upd of empenhosUpdates) {
      const emp = empenhosByNE.get(upd.numero_nota_empenho);
      let saldo = upd.valor_empenhado_inicial;
      if (emp) {
        for (const evt of emp.financeiro_empenhos_eventos || []) {
          if (evt.tipo_evento === 'REFORCO') saldo += Number(evt.valor_evento);
          else saldo -= Number(evt.valor_evento);
        }
      }
      saldoProjetadoPorNE.set(upd.numero_nota_empenho, saldo);
    }
    for (const evt of eventosInserts) {
      const cur = saldoProjetadoPorNE.get(evt.numero_ne_original) ?? 0;
      saldoProjetadoPorNE.set(
        evt.numero_ne_original,
        evt.tipo_evento === 'REFORCO' ? cur + evt.valor_evento : cur - evt.valor_evento
      );
    }

    for (const [ne, despEmp] of Object.entries(parsedStep2.despesasEmpenhadasPorNE)) {
      const neResolvida = resolverNEFinal(ne);
      if (!neResolvida) continue;
      const saldo = saldoProjetadoPorNE.get(neResolvida);
      if (saldo !== undefined && Math.abs(saldo - despEmp) > 0.01) {
        avisos.push({
          linha: null,
          coluna: 'Despesas Empenhadas',
          mensagem: `Divergência contábil na NE ${neResolvida}: total empenhado projetado (R$ ${saldo.toFixed(2)}) difere de Despesas Empenhadas no extrato (R$ ${despEmp.toFixed(2)}).`,
          severidade: 'AVISO',
        });
      }
    }
  }

  const eventosUpsert = [...eventosInserts, ...eventosUpdates];
  const alertasForaVigenciaPrevistos =
    empenhosInserts.filter((e) => e.classificacao_prevista === 'ALERTA_FORA_DE_VIGENCIA').length +
    empenhosUpdates.filter((e) => e.classificacao_prevista === 'ALERTA_FORA_DE_VIGENCIA').length;

  return {
    erros,
    avisos,
    empenhos: {
      inserts: empenhosInserts,
      updates: empenhosUpdates,
      deleteCandidates: empenhosDeleteCandidates,
    },
    eventos: {
      inserts: eventosInserts,
      updates: eventosUpdates,
      deleteCandidates: eventosDeleteCandidates,
    },
    liquidacoes: {
      inserts: liquidacoesInserts,
      updates: liquidacoesUpdates,
      deleteCandidates: liquidacoesDeleteCandidates,
    },
    ignorados,
    resumo: {
      totalLinhasEmpenhos: parsedStep1?.totalLinhas ?? 0,
      totalLinhasExecucao: parsedStep2?.totalLinhas ?? 0,
      empenhosInsert: empenhosInserts.length,
      empenhosUpdate: empenhosUpdates.length,
      empenhosDeleteCandidatos: empenhosDeleteCandidates.length,
      eventosInsert: eventosInserts.length,
      eventosUpdate: eventosUpdates.length,
      eventosDeleteCandidatos: eventosDeleteCandidates.length,
      liquidacoesInsert: liquidacoesInserts.length,
      liquidacoesUpdate: liquidacoesUpdates.length,
      liquidacoesDeleteCandidatos: liquidacoesDeleteCandidates.length,
      ignorados: ignorados.length,
      alertasForaVigenciaPrevistos,
    },
    ops: {
      empenhos_insert: empenhosInserts,
      empenhos_update: empenhosUpdates,
      eventos_upsert: eventosUpsert,
      liquidacoes_insert: liquidacoesInserts,
      liquidacoes_update: liquidacoesUpdates,
    },
  };
}
