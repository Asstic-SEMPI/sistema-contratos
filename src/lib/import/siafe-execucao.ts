import type { ParsedCsvRow } from './csv-parser';
import { validarCabecalho } from './siafe-empenhos';
import {
  extractNumeroNE,
  extractNumeroNL,
  parseBRNumber,
  stripAccents,
} from './text-normalize';
import type { ImportIssue } from './types';

export const COLUNAS_EXECUCAO = [
  'Nota de Empenho',
  'Credor',
  'Nota de Liquidação',
  'Ordem Bancária',
  'Despesas Empenhadas',
  'Despesas Liquidadas',
  'Despesas Pagas',
] as const;

export interface ParsedLiquidacaoAgrupada {
  linha: number;
  numero_ne: string;
  numero_nota_liquidacao: string;
  credor: string | null;
  ordem_bancaria: string | null;
  valor_liquidado: number;
  valor_pago: number;
}

export interface ParsedExecucaoResult {
  erros: ImportIssue[];
  avisos: ImportIssue[];
  liquidacoes: ParsedLiquidacaoAgrupada[];
  despesasEmpenhadasPorNE: Record<string, number>;
  nesPresentes: string[];
  totalLinhas: number;
}

function isSiafeEmptyCode(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^(\d+\s*-\s*)?[-\s]+$/.test(trimmed);
}

export function parseSiafeExecucaoRows(rows: ParsedCsvRow[]): ParsedExecucaoResult {
  const erros: ImportIssue[] = [];
  const avisos: ImportIssue[] = [];
  const despesasEmpenhadasPorNE: Record<string, number> = {};
  const nesPresentesSet = new Set<string>();

  if (rows.length === 0) {
    erros.push({
      linha: null,
      mensagem: 'O arquivo de Execução / Liquidações está vazio.',
      severidade: 'ERRO',
    });
    return {
      erros,
      avisos,
      liquidacoes: [],
      despesasEmpenhadasPorNE,
      nesPresentes: [],
      totalLinhas: 0,
    };
  }

  const headerRow = rows[0];
  const { indexMap, erros: headerErros, avisos: headerAvisos } = validarCabecalho(
    headerRow.cells,
    COLUNAS_EXECUCAO
  );
  erros.push(...headerErros);
  avisos.push(...headerAvisos);

  if (headerErros.length > 0) {
    return {
      erros,
      avisos,
      liquidacoes: [],
      despesasEmpenhadasPorNE,
      nesPresentes: [],
      totalLinhas: Math.max(0, rows.length - 1),
    };
  }

  const get = (row: ParsedCsvRow, col: (typeof COLUNAS_EXECUCAO)[number]): string => {
    const idx = indexMap[col];
    return idx !== undefined ? (row.cells[idx] ?? '').trim() : '';
  };

  interface NlGroup {
    linha: number;
    numero_ne: string;
    numero_nota_liquidacao: string;
    credor: string | null;
    obs: Set<string>;
    valorLiquidado: number;
    valorPago: number;
  }

  const nlGroups = new Map<string, NlGroup>();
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

    const rawNE = get(row, 'Nota de Empenho');
    const rawCredor = get(row, 'Credor');
    const rawNL = get(row, 'Nota de Liquidação');
    const rawOB = get(row, 'Ordem Bancária');
    const rawEmp = get(row, 'Despesas Empenhadas');
    const rawLiq = get(row, 'Despesas Liquidadas');
    const rawPago = get(row, 'Despesas Pagas');

    const numeroNE = extractNumeroNE(rawNE);
    if (!numeroNE) {
      erros.push({
        linha,
        coluna: 'Nota de Empenho',
        mensagem: `Nota de Empenho inválida na execução: "${rawNE}".`,
        severidade: 'ERRO',
      });
      continue;
    }
    nesPresentesSet.add(numeroNE);

    const valEmp = rawEmp ? parseBRNumber(rawEmp) : 0;
    if (rawEmp && valEmp === null) {
      erros.push({
        linha,
        coluna: 'Despesas Empenhadas',
        mensagem: `Valor inválido em Despesas Empenhadas: "${rawEmp}".`,
        severidade: 'ERRO',
      });
    } else if (valEmp !== null) {
      despesasEmpenhadasPorNE[numeroNE] = Number(
        ((despesasEmpenhadasPorNE[numeroNE] ?? 0) + valEmp).toFixed(2)
      );
    }

    // Linhas sem NL servem apenas para conferência de Despesas Empenhadas
    if (isSiafeEmptyCode(rawNL)) {
      continue;
    }

    const numeroNL = extractNumeroNL(rawNL);
    if (!numeroNL) {
      erros.push({
        linha,
        coluna: 'Nota de Liquidação',
        mensagem: `Nota de Liquidação inválida: "${rawNL}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const valLiq = rawLiq ? parseBRNumber(rawLiq) : 0;
    if (rawLiq && valLiq === null) {
      erros.push({
        linha,
        coluna: 'Despesas Liquidadas',
        mensagem: `Valor inválido em Despesas Liquidadas: "${rawLiq}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const valPago = rawPago ? parseBRNumber(rawPago) : 0;
    if (rawPago && valPago === null) {
      erros.push({
        linha,
        coluna: 'Despesas Pagas',
        mensagem: `Valor inválido em Despesas Pagas: "${rawPago}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const obLimpa = isSiafeEmptyCode(rawOB) ? '' : rawOB;
    const groupKey = `${numeroNE}::${numeroNL}`;
    const existing = nlGroups.get(groupKey);
    if (existing) {
      if (obLimpa) existing.obs.add(obLimpa);
      existing.valorLiquidado += valLiq ?? 0;
      existing.valorPago += valPago ?? 0;
    } else {
      const obs = new Set<string>();
      if (obLimpa) obs.add(obLimpa);
      nlGroups.set(groupKey, {
        linha,
        numero_ne: numeroNE,
        numero_nota_liquidacao: numeroNL,
        credor: rawCredor || null,
        obs,
        valorLiquidado: valLiq ?? 0,
        valorPago: valPago ?? 0,
      });
    }
  }

  const liquidacoes: ParsedLiquidacaoAgrupada[] = [];
  for (const group of nlGroups.values()) {
    const numeroNL = group.numero_nota_liquidacao;
    const valorLiquidado = Number(group.valorLiquidado.toFixed(2));
    const valorPago = Number(Math.max(0, group.valorPago).toFixed(2));
    if (valorLiquidado <= 0) {
      avisos.push({
        linha: group.linha,
        coluna: 'Nota de Liquidação',
        mensagem: `NL ${numeroNL} ignorada porque o valor liquidado somado é <= 0 (${valorLiquidado}).`,
        severidade: 'AVISO',
      });
      continue;
    }
    liquidacoes.push({
      linha: group.linha,
      numero_ne: group.numero_ne,
      numero_nota_liquidacao: numeroNL,
      credor: group.credor,
      ordem_bancaria: group.obs.size > 0 ? Array.from(group.obs).join(', ') : null,
      valor_liquidado: valorLiquidado,
      valor_pago: valorPago,
    });
  }

  return {
    erros,
    avisos,
    liquidacoes,
    despesasEmpenhadasPorNE,
    nesPresentes: Array.from(nesPresentesSet),
    totalLinhas,
  };
}
