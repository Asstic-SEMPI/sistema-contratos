import type { TipoAlteracao } from '../types/database.types';

export function calcularValorDiferencaTermo(params: {
  tipo: TipoAlteracao;
  isContinuo: boolean;
  valorInicial: number;
  acrescimo: number;
}): number {
  const { tipo, isContinuo, valorInicial, acrescimo } = params;
  const parcelaRenovacaoPrazo =
    isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO')
      ? valorInicial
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
  limitePercentual?: number;
}): {
  tetoLegal: number;
  valorQueConsomeTeto: number;
  percentualConsumo: number;
  estouraTeto: boolean;
} {
  const { tipo, valorInicial, acrescimo, limitePercentual = 25 } = params;
  const tetoLegal = valorInicial * (limitePercentual / 100);
  const valorQueConsomeTeto =
    tipo === 'ADITIVO_MISTO' || tipo === 'ADITIVO_VALOR' ? acrescimo : 0;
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
