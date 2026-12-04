import type { ParsedCsvRow } from './csv-parser';
import {
  extractCNPJ,
  extractNumeroNE,
  normalizeChaveSiga,
  normalizeHeader,
  parseBRDate,
  parseBRNumber,
  stripAccents,
} from './text-normalize';
import type { ImportIssue } from './types';
import type { TipoEventoEmpenho } from '../types/database.types';

export const COLUNAS_EMPENHOS = [
  'Unidade Orçamentária',
  'Chave SIGA',
  'Data Emissão',
  'Nota de Empenho',
  'Credor',
  'Ação',
  'Fonte',
  'Marcador de Fonte',
  'Modalidade do Empenho',
  'Tipo licitação',
  'Documento Alterado NE',
  'Tipo Alteração NE',
  'Nota de Reserva',
  'Valor',
] as const;

export interface ParsedEmpenhoOriginal {
  linha: number;
  unidade_orcamentaria: string | null;
  chave_siga: string;
  chave_siga_norm: string;
  data_emissao: string;
  numero_nota_empenho: string;
  credor: string | null;
  credor_cnpj: string | null;
  programa_trabalho: string;
  acao_descricao: string | null;
  fonte_recurso: string;
  fonte_descricao: string | null;
  marcador_fonte: string | null;
  tipo_empenho: 'ORDINARIO' | 'ESTIMATIVO' | 'GLOBAL';
  tipo_licitacao_siafe: string | null;
  nota_reserva: string | null;
  valor_empenhado_inicial: number;
}

export interface ParsedEmpenhoEvento {
  linha: number;
  chave_siga: string | null;
  chave_siga_norm: string;
  data_evento: string;
  numero_ne_evento: string;
  numero_ne_original: string;
  tipo_evento: TipoEventoEmpenho;
  valor_evento: number;
  motivo: string;
}

export interface ParsedEmpenhosResult {
  erros: ImportIssue[];
  avisos: ImportIssue[];
  originais: ParsedEmpenhoOriginal[];
  eventos: ParsedEmpenhoEvento[];
  totalLinhas: number;
}

export function validarCabecalho(
  headerCells: string[],
  esperadas: readonly string[]
): {
  indexMap: Record<string, number>;
  erros: ImportIssue[];
  avisos: ImportIssue[];
} {
  const erros: ImportIssue[] = [];
  const avisos: ImportIssue[] = [];
  const indexMap: Record<string, number> = {};

  const normHeaderCells = headerCells.map((h) => normalizeHeader(h));
  const normEsperadas = esperadas.map((e) => ({
    original: e,
    norm: normalizeHeader(e),
  }));

  const faltantes: string[] = [];
  for (const exp of normEsperadas) {
    const idx = normHeaderCells.indexOf(exp.norm);
    if (idx === -1) {
      faltantes.push(exp.original);
    } else {
      indexMap[exp.original] = idx;
    }
  }

  if (faltantes.length > 0) {
    erros.push({
      linha: 1,
      mensagem: `Colunas obrigatórias ausentes no arquivo: ${faltantes.join(', ')}.`,
      severidade: 'ERRO',
    });
  }

  const expectedSet = new Set(normEsperadas.map((e) => e.norm));
  const extras = headerCells
    .map((h) => h.trim())
    .filter((h) => h && !expectedSet.has(normalizeHeader(h)));

  if (extras.length > 0) {
    avisos.push({
      linha: 1,
      mensagem: `Colunas extras ignoradas: ${extras.join(', ')}.`,
      severidade: 'AVISO',
    });
  }

  return { indexMap, erros, avisos };
}

function mapModalidadeEmpenho(
  raw: string,
  linha: number,
  avisos: ImportIssue[]
): 'ORDINARIO' | 'ESTIMATIVO' | 'GLOBAL' {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (norm.includes('ORDIN')) return 'ORDINARIO';
  if (norm.includes('ESTIM')) return 'ESTIMATIVO';
  if (norm.includes('GLOBAL')) return 'GLOBAL';
  if (norm) {
    avisos.push({
      linha,
      coluna: 'Modalidade do Empenho',
      mensagem: `Modalidade "${raw.trim()}" não reconhecida; assumido ORDINARIO.`,
      severidade: 'AVISO',
    });
  }
  return 'ORDINARIO';
}

function mapTipoAlteracaoNE(raw: string): TipoEventoEmpenho | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (!norm) return null;
  if (norm.includes('REFOR')) return 'REFORCO';
  if (norm.includes('ANULA') && norm.includes('TOTAL')) return 'ANULACAO_TOTAL';
  if (norm.includes('ANULA')) return 'ANULACAO_PARCIAL';
  if (norm.includes('CANCEL')) return 'CANCELAMENTO_RP';
  return null;
}

function cleanSiafeEmpty(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^[-\s]+$/.test(trimmed)) return '';
  return trimmed;
}

function extractPrefixCode(raw: string, maxLen: number, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parts = trimmed.split(' - ');
  const code = (parts[0] || trimmed).trim();
  return (code || fallback).slice(0, maxLen);
}

export function parseSiafeEmpenhosRows(rows: ParsedCsvRow[]): ParsedEmpenhosResult {
  const erros: ImportIssue[] = [];
  const avisos: ImportIssue[] = [];
  const originais: ParsedEmpenhoOriginal[] = [];
  const eventos: ParsedEmpenhoEvento[] = [];

  if (rows.length === 0) {
    erros.push({
      linha: null,
      mensagem: 'O arquivo de Empenhos/Chaves SIGA está vazio.',
      severidade: 'ERRO',
    });
    return { erros, avisos, originais, eventos, totalLinhas: 0 };
  }

  const headerRow = rows[0];
  const { indexMap, erros: headerErros, avisos: headerAvisos } = validarCabecalho(
    headerRow.cells,
    COLUNAS_EMPENHOS
  );
  erros.push(...headerErros);
  avisos.push(...headerAvisos);

  if (headerErros.length > 0) {
    return { erros, avisos, originais, eventos, totalLinhas: Math.max(0, rows.length - 1) };
  }

  const seenOriginais = new Map<string, string>();
  const seenEventos = new Set<string>();
  const get = (row: ParsedCsvRow, col: (typeof COLUNAS_EMPENHOS)[number]): string => {
    const idx = indexMap[col];
    return idx !== undefined ? (row.cells[idx] ?? '').trim() : '';
  };

  let totalLinhas = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.cells.every((c) => c.trim() === '')) continue;

    const firstCell = (row.cells[0] ?? '').trim();
    if (/^total\b/i.test(stripAccents(firstCell))) {
      avisos.push({
        linha: row.lineNumber,
        mensagem: 'Linha de totalização ("Total") ignorada automaticamente.',
        severidade: 'AVISO',
      });
      continue;
    }

    totalLinhas++;
    const linha = row.lineNumber;

    const rawUO = get(row, 'Unidade Orçamentária');
    const rawChaveSiga = get(row, 'Chave SIGA');
    const rawDataEmissao = get(row, 'Data Emissão');
    const rawNE = get(row, 'Nota de Empenho');
    const rawCredor = get(row, 'Credor');
    const rawAcao = get(row, 'Ação');
    const rawFonte = get(row, 'Fonte');
    const rawMarcador = get(row, 'Marcador de Fonte');
    const rawModalidade = get(row, 'Modalidade do Empenho');
    const rawTipoLicitacao = get(row, 'Tipo licitação');
    const rawDocAlterado = cleanSiafeEmpty(get(row, 'Documento Alterado NE'));
    const rawTipoAlteracao = cleanSiafeEmpty(get(row, 'Tipo Alteração NE'));
    const rawNotaReserva = cleanSiafeEmpty(get(row, 'Nota de Reserva'));
    const rawValor = get(row, 'Valor');

    const chaveSigaNorm = normalizeChaveSiga(rawChaveSiga);
    const dataEmissao = parseBRDate(rawDataEmissao);
    if (!dataEmissao) {
      erros.push({
        linha,
        coluna: 'Data Emissão',
        mensagem: `Data de emissão inválida: "${rawDataEmissao}".`,
        severidade: 'ERRO',
      });
    }

    const numeroNE = extractNumeroNE(rawNE);
    if (!numeroNE) {
      erros.push({
        linha,
        coluna: 'Nota de Empenho',
        mensagem: `Número da Nota de Empenho inválido: "${rawNE}".`,
        severidade: 'ERRO',
      });
    }

    const valorParsed = parseBRNumber(rawValor);
    if (valorParsed === null) {
      erros.push({
        linha,
        coluna: 'Valor',
        mensagem: `Valor numérico inválido: "${rawValor}".`,
        severidade: 'ERRO',
      });
    }

    if (!rawTipoAlteracao) {
      // Empenho original
      if (!chaveSigaNorm) {
        erros.push({
          linha,
          coluna: 'Chave SIGA',
          mensagem: 'Chave SIGA obrigatória para Nota de Empenho original.',
          severidade: 'ERRO',
        });
      }
      if (valorParsed !== null && valorParsed <= 0) {
        erros.push({
          linha,
          coluna: 'Valor',
          mensagem: `Empenho original deve possuir valor maior que zero (recebido ${valorParsed}).`,
          severidade: 'ERRO',
        });
      }
      if (numeroNE) {
        const chaveAnterior = seenOriginais.get(numeroNE);
        if (chaveAnterior !== undefined) {
          if (chaveAnterior === chaveSigaNorm) {
            erros.push({
              linha,
              coluna: 'Nota de Empenho',
              mensagem: `Nota de Empenho original duplicada no arquivo com a mesma Chave SIGA: ${numeroNE}.`,
              severidade: 'ERRO',
            });
          } else {
            avisos.push({
              linha,
              coluna: 'Nota de Empenho',
              mensagem: `Nota de Empenho ${numeroNE} aparece com Chaves SIGA distintas (${chaveAnterior} e ${chaveSigaNorm}); será validada apenas entre as vinculadas a contratos.`,
              severidade: 'AVISO',
            });
          }
        } else {
          seenOriginais.set(numeroNE, chaveSigaNorm);
        }
      }

      if (dataEmissao && numeroNE && chaveSigaNorm && valorParsed !== null && valorParsed > 0) {
        originais.push({
          linha,
          unidade_orcamentaria: rawUO || null,
          chave_siga: chaveSigaNorm,
          chave_siga_norm: chaveSigaNorm,
          data_emissao: dataEmissao,
          numero_nota_empenho: numeroNE,
          credor: rawCredor || null,
          credor_cnpj: extractCNPJ(rawCredor),
          programa_trabalho: extractPrefixCode(rawAcao, 40, 'NAO INFORMADO'),
          acao_descricao: rawAcao || null,
          fonte_recurso: extractPrefixCode(rawFonte, 20, 'NAO INFORMADA'),
          fonte_descricao: rawFonte || null,
          marcador_fonte: rawMarcador || null,
          tipo_empenho: mapModalidadeEmpenho(rawModalidade, linha, avisos),
          tipo_licitacao_siafe: rawTipoLicitacao || null,
          nota_reserva: rawNotaReserva ? rawNotaReserva.slice(0, 30) : null,
          valor_empenhado_inicial: Number(valorParsed.toFixed(2)),
        });
      }
    } else {
      // Evento (Reforço ou Anulação)
      const tipoEvento = mapTipoAlteracaoNE(rawTipoAlteracao);
      if (!tipoEvento) {
        erros.push({
          linha,
          coluna: 'Tipo Alteração NE',
          mensagem: `Tipo de alteração de NE não reconhecido: "${rawTipoAlteracao}".`,
          severidade: 'ERRO',
        });
      }

      const neOriginal = extractNumeroNE(rawDocAlterado);
      if (!neOriginal) {
        erros.push({
          linha,
          coluna: 'Documento Alterado NE',
          mensagem: `Evento "${rawTipoAlteracao}" exige Documento Alterado NE válido (recebido "${rawDocAlterado}").`,
          severidade: 'ERRO',
        });
      }

      if (valorParsed !== null && valorParsed === 0) {
        erros.push({
          linha,
          coluna: 'Valor',
          mensagem: 'Evento de empenho não pode possuir valor zero.',
          severidade: 'ERRO',
        });
      }

      if (numeroNE) {
        if (seenEventos.has(numeroNE)) {
          erros.push({
            linha,
            coluna: 'Nota de Empenho',
            mensagem: `NE de evento duplicada no arquivo: ${numeroNE}.`,
            severidade: 'ERRO',
          });
        }
        seenEventos.add(numeroNE);
      }

      if (
        tipoEvento &&
        neOriginal &&
        dataEmissao &&
        numeroNE &&
        valorParsed !== null &&
        valorParsed !== 0
      ) {
        eventos.push({
          linha,
          chave_siga: chaveSigaNorm || null,
          chave_siga_norm: chaveSigaNorm,
          data_evento: dataEmissao,
          numero_ne_evento: numeroNE,
          numero_ne_original: neOriginal,
          tipo_evento: tipoEvento,
          valor_evento: Number(Math.abs(valorParsed).toFixed(2)),
          motivo: `Importação SIAFE-Rio (${rawTipoAlteracao})`,
        });
      }
    }
  }

  return { erros, avisos, originais, eventos, totalLinhas };
}
