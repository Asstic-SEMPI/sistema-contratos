import type { TipoAlteracao } from '../types/database.types';

export interface AlteracaoCalcItem {
  tipo: TipoAlteracao;
  valor_diferenca: number;
  reajuste_indice?: boolean | null;
}

/**
 * Calcula a base vigente de renovação considerando as alterações anteriores em ordem cronológica.
 * - ADITIVO_PRAZO / ADITIVO_MISTO: o valor_diferenca positivo passa a ser a nova base anual do ciclo.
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
      if (val > 0) {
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
}): number {
  const { tipo, isContinuo, valorInicial, valorBaseRenovacao, acrescimo } = params;
  const baseRenovacao = valorBaseRenovacao ?? valorInicial;
  const parcelaRenovacaoPrazo =
    isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO')
      ? baseRenovacao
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
        if (valorDif > 0) baseCiclo = valorDif;
      } else if (alt.tipo === 'ADITIVO_MISTO') {
        if (!isIndice) {
          acrescimoQueConsomeTetoTotal += Math.max(0, valorDif - baseCiclo);
        }
        if (valorDif > 0) baseCiclo = valorDif;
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
