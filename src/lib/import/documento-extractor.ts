import { extractCNPJ, parseBRDate, parseBRNumber, stripAccents } from './text-normalize';
import type { DocumentoSugestoes } from './types';

const MESES_PT: Record<string, string> = {
  janeiro: '01',
  fevereiro: '02',
  marco: '03',
  abril: '04',
  maio: '05',
  junho: '06',
  julho: '07',
  agosto: '08',
  setembro: '09',
  outubro: '10',
  novembro: '11',
  dezembro: '12',
};

function parseDataExtenso(raw: string): string | null {
  const norm = stripAccents(raw).toLowerCase().trim();
  const match = norm.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (!match) return null;
  const mes = MESES_PT[match[2]];
  if (!mes) return null;
  const dia = match[1].padStart(2, '0');
  return parseBRDate(`${dia}/${mes}/${match[3]}`);
}

function getSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 35);
  const end = Math.min(text.length, index + length + 35);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

export function extrairSugestoes(texto: string): DocumentoSugestoes {
  const evidencias: DocumentoSugestoes['evidencias'] = {};
  const contrato: DocumentoSugestoes['contrato'] = {};
  const alteracao: DocumentoSugestoes['alteracao'] = {};
  const fiscais: DocumentoSugestoes['fiscais'] = [];

  const normText = stripAccents(texto).toLowerCase();

  // 1. Processo SEI
  const seiMatch = texto.match(/SEI[-\s]?[A-Z]?-?\d{2,6}\/\d{3,6}\/\d{4}/i);
  if (seiMatch) {
    const sei = seiMatch[0].replace(/\s+/g, '').toUpperCase();
    contrato.processo_sei = sei;
    alteracao.processo_sei = sei;
    evidencias.processo_sei = {
      trecho: getSnippet(texto, seiMatch.index ?? 0, seiMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 2. Número do contrato
  const contratoMatch = texto.match(/contrato\s+n[º°o.]*\s*(\d{1,4}\/\d{4})/i);
  if (contratoMatch) {
    contrato.numero_contrato = contratoMatch[1];
    evidencias.numero_contrato = {
      trecho: getSnippet(texto, contratoMatch.index ?? 0, contratoMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 3. CNPJ
  const cnpjMatch = texto.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
  if (cnpjMatch) {
    const cnpj = extractCNPJ(cnpjMatch[0]);
    if (cnpj) {
      contrato.contratada_cnpj = cnpj;
      evidencias.contratada_cnpj = {
        trecho: getSnippet(texto, cnpjMatch.index ?? 0, cnpjMatch[0].length),
        confianca: 'ALTA',
      };
    }
  }

  // 4. Procedimento (Termo Aditivo / Apostilamento)
  const aditivoMatch = texto.match(/(\d+)\s*[º°o]?\s*termo\s+aditivo/i);
  const apostilMatch = texto.match(/(\d+)\s*[º°o]?\s*apostilamento/i);
  if (aditivoMatch) {
    alteracao.procedimento = `${aditivoMatch[1]}º Termo Aditivo`;
    evidencias.procedimento = {
      trecho: getSnippet(texto, aditivoMatch.index ?? 0, aditivoMatch[0].length),
      confianca: 'ALTA',
    };
  } else if (apostilMatch) {
    alteracao.procedimento = `${apostilMatch[1]}º Apostilamento`;
    evidencias.procedimento = {
      trecho: getSnippet(texto, apostilMatch.index ?? 0, apostilMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 5. Tipo de alteração
  const temApostil = /apostil|reajuste|repactua/.test(normText);
  const temProrroga = /prorroga|vigencia/.test(normText);
  const temAcrescimo = /acrescimo|aditivo de valor/.test(normText);
  const temSupressao = /supressao|reducao/.test(normText);
  const temValorAlt = temAcrescimo || temSupressao;

  if (temApostil && !aditivoMatch) {
    alteracao.tipo = 'APOSTILAMENTO';
  } else if (temProrroga && temValorAlt) {
    alteracao.tipo = 'ADITIVO_MISTO';
  } else if (temProrroga && aditivoMatch) {
    alteracao.tipo = 'ADITIVO_PRAZO';
  } else if (temValorAlt) {
    alteracao.tipo = 'ADITIVO_VALOR';
  }

  // 6. Valores monetários (R$)
  const valorRegex = /R\$\s?([\d.]+,\d{2})/gi;
  const valoresEncontrados: Array<{ valor: number; index: number; raw: string; contexto: string }> = [];
  for (const m of texto.matchAll(valorRegex)) {
    const parsed = parseBRNumber(m[1]);
    if (parsed !== null) {
      const idx = m.index ?? 0;
      const ctx = stripAccents(texto.slice(Math.max(0, idx - 60), idx + 30)).toLowerCase();
      valoresEncontrados.push({ valor: parsed, index: idx, raw: m[0], contexto: ctx });
    }
  }

  if (valoresEncontrados.length > 0) {
    const preferido =
      valoresEncontrados.find((v) =>
        /acrescimo|supressao|valor global|valor total|reajuste/.test(v.contexto)
      ) ?? valoresEncontrados[0];

    const valorFinal = temSupressao && !temAcrescimo ? -Math.abs(preferido.valor) : preferido.valor;
    alteracao.valor_diferenca = valorFinal;
    contrato.valor_inicial = Math.abs(preferido.valor);
    evidencias.valor = {
      trecho: getSnippet(texto, preferido.index, preferido.raw.length),
      confianca: preferido !== valoresEncontrados[0] ? 'ALTA' : 'MEDIA',
    };
  }

  // 7. Janela de vigência (DD/MM/YYYY a/até DD/MM/YYYY)
  const vigenciaMatch = texto.match(
    /(?:per[ií]odo|prazo|vig[êe]ncia)[^.]{0,80}?(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[ée])\s*(\d{2}\/\d{2}\/\d{4})/i
  );
  if (vigenciaMatch) {
    const ini = parseBRDate(vigenciaMatch[1]);
    const fim = parseBRDate(vigenciaMatch[2]);
    if (ini && fim) {
      alteracao.vigencia_termo_inicio = ini;
      alteracao.vigencia_termo_fim = fim;
      contrato.data_vigencia_inicio_original = ini;
      contrato.data_vigencia_fim_original = fim;
      evidencias.vigencia = {
        trecho: getSnippet(texto, vigenciaMatch.index ?? 0, vigenciaMatch[0].length),
        confianca: 'ALTA',
      };
    }
  }

  // 8. DOERJ: página e data
  const paginaMatch = texto.match(/p[áa]g(?:ina)?\.?\s*(\d+)/i);
  if (paginaMatch) {
    alteracao.publicacao_doerj_pagina = paginaMatch[1];
    evidencias.publicacao_doerj_pagina = {
      trecho: getSnippet(texto, paginaMatch.index ?? 0, paginaMatch[0].length),
      confianca: 'ALTA',
    };
  }

  const doerjDataMatch =
    texto.match(/DOERJ[^.\n]{0,60}?(\d{2}\/\d{2}\/\d{4})/i) ??
    texto.match(/(\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})/i);

  let dataDoerj: string | undefined;
  if (doerjDataMatch) {
    dataDoerj = parseBRDate(doerjDataMatch[1]) ?? parseDataExtenso(doerjDataMatch[1]) ?? undefined;
    if (dataDoerj) {
      alteracao.publicacao_doerj_data = dataDoerj;
      evidencias.publicacao_doerj_data = {
        trecho: getSnippet(texto, doerjDataMatch.index ?? 0, doerjDataMatch[0].length),
        confianca: 'MEDIA',
      };
    }
  }

  const assinaturaMatch = texto.match(/assinatura[^.\n]{0,40}?(\d{2}\/\d{2}\/\d{4})/i);
  if (assinaturaMatch) {
    const dt = parseBRDate(assinaturaMatch[1]);
    if (dt) alteracao.data_assinatura = dt;
  }

  // 9. Portaria e Fiscais
  const portariaMatch = texto.match(/portaria\s+[A-Z\/\s]*n[º°o.]*\s*([\w\/.-]+)/i);
  const portariaNumero = portariaMatch ? portariaMatch[1] : undefined;

  const fiscalRegex =
    /([A-ZÀ-Ú][A-Za-zÀ-ú\s]{4,60}?)\s*[,(-]?\s*(?:ID|Id\.?\s*Funcional|matr[ií]cula)\s*[:nº°.\s]*([\d.\-\/]+)/gi;

  for (const m of texto.matchAll(fiscalRegex)) {
    const nome = m[1].replace(/\s+/g, ' ').trim();
    const idFuncional = m[2].replace(/[.\s]+$/g, '').trim();
    const pos = m.index ?? 0;
    const startJanela = Math.max(0, pos - 120);
    const endJanela = Math.min(texto.length, pos + m[0].length + 120);
    const janela = stripAccents(texto.slice(startJanela, endJanela)).toLowerCase();
    const posNaJanela = pos - startJanela;

    const keywords: Array<{
      term: string;
      funcao: DocumentoSugestoes['fiscais'][number]['funcao'];
    }> = [
      { term: 'suplente', funcao: 'SUPLENTE' },
      { term: 'fiscal administrativo', funcao: 'FISCAL_ADMINISTRATIVO' },
      { term: 'fiscal tecnico', funcao: 'FISCAL_TECNICO' },
      { term: 'gestor', funcao: 'GESTOR' },
    ];

    let funcao: DocumentoSugestoes['fiscais'][number]['funcao'] = 'FISCAL_TECNICO';
    let bestDist = Infinity;

    for (const kw of keywords) {
      let searchFrom = 0;
      while (true) {
        const idx = janela.indexOf(kw.term, searchFrom);
        if (idx === -1) break;
        const dist = Math.abs(posNaJanela - idx);
        if (dist < bestDist) {
          bestDist = dist;
          funcao = kw.funcao;
        }
        searchFrom = idx + kw.term.length;
      }
    }

    fiscais.push({
      nome,
      id_funcional: idFuncional,
      funcao,
      portaria_designacao: portariaNumero,
      data_publicacao_doerj: dataDoerj,
      data_inicio: dataDoerj,
    });
  }

  if (fiscais.length > 0) {
    evidencias.fiscais = {
      trecho: `${fiscais.length} servidor(es) identificado(s) com ID Funcional.`,
      confianca: 'ALTA',
    };
  }

  // 10. Justificativa resumida
  if (alteracao.procedimento || alteracao.tipo) {
    const primeiraLinha = texto.split(/\r?\n/).find((l) => l.trim().length > 15);
    if (primeiraLinha) {
      alteracao.justificativa_resumo = primeiraLinha.trim().slice(0, 250);
    }
  }

  // 11. Determinação do tipoDetectado
  let tipoDetectado: DocumentoSugestoes['tipoDetectado'] = 'CONTRATO';
  if (alteracao.procedimento || alteracao.tipo) {
    tipoDetectado = 'ALTERACAO';
  } else if (fiscais.length > 0 || portariaMatch) {
    tipoDetectado = 'FISCAIS';
  }

  return {
    tipoDetectado,
    contrato,
    alteracao,
    fiscais,
    evidencias,
  };
}
