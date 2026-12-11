import type { TipoAlteracao } from '../types/database.types';

export interface AlteracaoCalcItem {
  tipo: TipoAlteracao;
  valor_diferenca: number;
  reajuste_indice?: boolean | null;
  renovacao_parcial?: boolean | null;
  valor_renovacao_prazo?: number | null;
}

export interface ResultadoRenovacaoProporcional {
  diasPadrao: number;
  diasTermo: number;
  fatorProporcional: number;
  percentualPeriodo: number;
  valorSugerido: number;
  ehPeriodoInferior: boolean;
}

function parseIsoDateUtcMs(value?: string | null): number | null {
  if (!value) return null;
  const datePart = value.split('T')[0];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Calcula o valor sugerido proporcional para prorrogações por período inferior ao ciclo padrão pactuado.
 */
export function calcularValorRenovacaoProporcional(params: {
  baseCicloPadrao: number;
  vigenciaOriginalInicio?: string | null;
  vigenciaOriginalFim?: string | null;
  vigenciaTermoInicio?: string | null;
  vigenciaTermoFim?: string | null;
}): ResultadoRenovacaoProporcional | null {
  const {
    baseCicloPadrao,
    vigenciaOriginalInicio,
    vigenciaOriginalFim,
    vigenciaTermoInicio,
    vigenciaTermoFim,
  } = params;

  if (baseCicloPadrao <= 0) return null;

  const origIni = parseIsoDateUtcMs(vigenciaOriginalInicio);
  const origFim = parseIsoDateUtcMs(vigenciaOriginalFim);
  const termoIni = parseIsoDateUtcMs(vigenciaTermoInicio);
  const termoFim = parseIsoDateUtcMs(vigenciaTermoFim);

  if (origIni === null || origFim === null || termoIni === null || termoFim === null) {
    return null;
  }

  const MS_PER_DAY = 86_400_000;
  const diasPadrao = Math.round((origFim - origIni) / MS_PER_DAY);
  const diasTermo = Math.round((termoFim - termoIni) / MS_PER_DAY);

  if (diasPadrao <= 0 || diasTermo <= 0) {
    return null;
  }

  const fatorProporcional = diasTermo / diasPadrao;
  const percentualPeriodo = fatorProporcional * 100;
  const valorSugerido = Math.round(baseCicloPadrao * fatorProporcional * 100) / 100;
  const ehPeriodoInferior = diasTermo < diasPadrao * 0.95;

  return {
    diasPadrao,
    diasTermo,
    fatorProporcional,
    percentualPeriodo,
    valorSugerido,
    ehPeriodoInferior,
  };
}

/**
 * Calcula a base vigente de renovação considerando as alterações anteriores em ordem cronológica.
 * - ADITIVO_PRAZO / ADITIVO_MISTO: o valor_diferenca positivo passa a ser a nova base anual do ciclo,
 *   exceto quando marcado como renovacao_parcial (que preserva a base integral anterior).
 * - ADITIVO_VALOR / APOSTILAMENTO: soma/subtrai sobre a base do ciclo atual.
 */
export function obterBaseRenovacao(
  valorInicial: number,
  alteracoesAnteriores: AlteracaoCalcItem[]
): number {
  let base = Number(valorInicial) || 0;
  for (const alt of alteracoesAnteriores) {
    const val = Number(alt.valor_diferenca) || 0;
    if (alt.tipo === 'ADITIVO_PRAZO' || alt.tipo === 'ADITIVO_MISTO') {
      if (!alt.renovacao_parcial && val > 0) {
        base = val;
      }
    } else if (alt.tipo === 'ADITIVO_VALOR' || alt.tipo === 'APOSTILAMENTO') {
      base = Math.max(0, base + val);
    }
  }
  return base > 0 ? base : Number(valorInicial) || 0;
}

export function calcularValorDiferencaTermo(params: {
  tipo: TipoAlteracao;
  isContinuo: boolean;
  valorInicial: number;
  valorBaseRenovacao?: number;
  acrescimo: number;
  renovacaoParcial?: boolean;
  valorRenovacaoParcial?: number | null;
}): number {
  const {
    tipo,
    isContinuo,
    valorInicial,
    valorBaseRenovacao,
    acrescimo,
    renovacaoParcial = false,
    valorRenovacaoParcial,
  } = params;
  const baseRenovacao = valorBaseRenovacao ?? valorInicial;
  const parcelaRenovacaoPrazo =
    isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO')
      ? renovacaoParcial && valorRenovacaoParcial != null
        ? Number(valorRenovacaoParcial) || 0
        : baseRenovacao
      : 0;

  if (tipo === 'ADITIVO_PRAZO') {
    return parcelaRenovacaoPrazo;
  }
  if (tipo === 'ADITIVO_MISTO') {
    return parcelaRenovacaoPrazo + acrescimo;
  }
  return acrescimo;
}

export function calcularConsumoTeto(params: {
  tipo: TipoAlteracao;
  valorInicial: number;
  acrescimo: number;
  reajusteIndice?: boolean;
  limitePercentual?: number;
}): {
  tetoLegal: number;
  valorQueConsomeTeto: number;
  percentualConsumo: number;
  estouraTeto: boolean;
} {
  const {
    tipo,
    valorInicial,
    acrescimo,
    reajusteIndice = false,
    limitePercentual = 25,
  } = params;
  // O teto legal de 25% (Art. 125) incide SEMPRE sobre o Valor Base Inicial do contrato
  const tetoLegal = valorInicial * (limitePercentual / 100);
  const valorQueConsomeTeto =
    (tipo === 'ADITIVO_MISTO' || tipo === 'ADITIVO_VALOR') && !reajusteIndice
      ? acrescimo
      : 0;
  const percentualConsumo =
    valorInicial > 0 ? (valorQueConsomeTeto / valorInicial) * 100 : 0;
  const estouraTeto = valorQueConsomeTeto > tetoLegal;

  return {
    tetoLegal,
    valorQueConsomeTeto,
    percentualConsumo,
    estouraTeto,
  };
}

export function calcularConsumoTetoAcumulado(
  valorInicial: number,
  isContinuo: boolean,
  alteracoes: AlteracaoCalcItem[]
): {
  acrescimoQueConsomeTetoTotal: number;
  percentualConsumoTetoLegal: number;
  ultimaBaseRenovacao: number;
} {
  let baseCiclo = Number(valorInicial) || 0;
  let acrescimoQueConsomeTetoTotal = 0;

  for (const alt of alteracoes) {
    const valorDif = Number(alt.valor_diferenca) || 0;
    const isIndice = Boolean(alt.reajuste_indice);

    if (isContinuo) {
      if (alt.tipo === 'ADITIVO_PRAZO') {
        if (!alt.renovacao_parcial && valorDif > 0) baseCiclo = valorDif;
      } else if (alt.tipo === 'ADITIVO_MISTO') {
        const parcelaRen =
          alt.renovacao_parcial && alt.valor_renovacao_prazo != null
            ? Number(alt.valor_renovacao_prazo) || 0
            : baseCiclo;
        if (!isIndice) {
          acrescimoQueConsomeTetoTotal += Math.max(0, valorDif - parcelaRen);
        }
        if (!alt.renovacao_parcial && valorDif > 0) baseCiclo = valorDif;
      } else if (alt.tipo === 'ADITIVO_VALOR') {
        if (!isIndice) {
          acrescimoQueConsomeTetoTotal += valorDif;
        }
        baseCiclo = Math.max(0, baseCiclo + valorDif);
      } else if (alt.tipo === 'APOSTILAMENTO') {
        baseCiclo = Math.max(0, baseCiclo + valorDif);
      }
    } else {
      if ((alt.tipo === 'ADITIVO_VALOR' || alt.tipo === 'ADITIVO_MISTO') && !isIndice) {
        acrescimoQueConsomeTetoTotal += valorDif;
      }
      if (alt.tipo === 'ADITIVO_VALOR' || alt.tipo === 'APOSTILAMENTO') {
        baseCiclo = Math.max(0, baseCiclo + valorDif);
      } else if (valorDif > 0) {
        baseCiclo = valorDif;
      }
    }
  }

  const baseInicialNum = Number(valorInicial) || 0;
  const percentualConsumoTetoLegal =
    baseInicialNum > 0 ? (acrescimoQueConsomeTetoTotal / baseInicialNum) * 100 : 0;

  return {
    acrescimoQueConsomeTetoTotal,
    percentualConsumoTetoLegal,
    ultimaBaseRenovacao: baseCiclo > 0 ? baseCiclo : baseInicialNum,
  };
}
