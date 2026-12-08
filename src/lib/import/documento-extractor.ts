import { extractCNPJ, parseBRDate, parseBRNumber, stripAccents } from './text-normalize';
import type { DoerjRegistro, DocumentoSugestoes } from './types';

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

const ORDINAIS_PT: Record<string, string> = {
  primeiro: '1',
  segundo: '2',
  terceiro: '3',
  quarto: '4',
  quinto: '5',
  sexto: '6',
  setimo: '7',
  oitavo: '8',
  nono: '9',
  decimo: '10',
};

function parseDataExtenso(raw: string): string | null {
  const norm = stripAccents(raw).toLowerCase().trim();
  const match = norm.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (!match) return null;
  const year = Number(match[3]);
  if (year < 2018 || year > 2036) return null;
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

function addDurationToIsoDate(
  isoStart: string,
  amount: number,
  unit: 'meses' | 'dias' | 'anos'
): string | null {
  const parts = isoStart.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (unit === 'meses') {
    dt.setUTCMonth(dt.getUTCMonth() + amount);
    dt.setUTCDate(dt.getUTCDate() - 1);
  } else if (unit === 'anos') {
    dt.setUTCFullYear(dt.getUTCFullYear() + amount);
    dt.setUTCDate(dt.getUTCDate() - 1);
  } else {
    dt.setUTCDate(dt.getUTCDate() + Math.max(0, amount - 1));
  }
  return dt.toISOString().slice(0, 10);
}

function extractRazaoSocialPartes(texto: string): { razao: string; trecho: string } | null {
  // Une quebras de linha suaves dentro de parágrafos (comum em colunas estreitas do PDF DOERJ)
  const unfolded = texto.replace(/([^\n.:;])\n(?![A-ZÀ-Ú\s]{3,}:)/g, '$1 ');
  const lines = unfolded.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/^[:\s]+/, '').trim();
    if (!line) continue;
    const norm = stripAccents(line).toLowerCase();
    if (
      !norm.includes('secretaria de estado') &&
      !norm.includes('estado do rio de janeiro')
    ) {
      continue;
    }

    const anchorMatch = line.match(
      /(?:(?:ESTADO\s+DO\s+RIO\s+DE\s+JANEIRO(?:\s*,\s*PELA)?\s+)?SECRETARIA\s+DE\s+ESTADO(?:\s+DA\s+MULHER(?:\s+E\s+(?:DE\s+)?POL[ÍI]TICAS\s+INCLUSIVAS)?|\s+DE\s+ASSIST[ÊE]NCIA\s+[ÀA]\s+V[ÍI]TIMA|[^,\n]*?)|ESTADO\s+DO\s+RIO\s+DE\s+JANEIRO)\s*[,;]*\s+\be\s+(?:(?:a|o)\s+)?(?:empresa\s+)?([^\n]+)/i
    );
    if (anchorMatch && anchorMatch[1]) {
      const razao = anchorMatch[1]
        .replace(/,\s*inscrit[ao][\s\S]*$/i, '')
        .replace(/\s*-\s*CNPJ[\s\S]*$/i, '')
        .replace(/,\s*CNPJ[\s\S]*$/i, '')
        .replace(/[\s.;:-]+$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (
        razao.length >= 4 &&
        !/^(?:processo|de\s+pol[íi]ticas|pol[íi]ticas\s+inclusivas)\b/i.test(razao)
      ) {
        return { razao: razao.slice(0, 200), trecho: line.slice(0, 140) };
      }
    }
  }
  return null;
}

function extractObjetoOuJustificativa(texto: string): string | null {
  const lines = texto
    .split(/\r?\n/)
    .map((l) => l.replace(/^[:\s]+/, '').trim())
    .filter((l) => l.length > 0);

  const isIgnoredLine = (line: string): boolean => {
    const norm = stripAccents(line).toLowerCase();
    if (line.length < 18) return true;
    if (/^id:\s*\d+/i.test(line)) return true;
    if (/^(?:processo|sei[-\s]|extrato de|instrumento|partes|data da assinatura)/i.test(norm)) {
      return true;
    }
    if (/^(?:secretaria de estado|estado do rio de janeiro|e de politicas inclusivas|politicas inclusivas)/i.test(norm)) {
      return true;
    }
    if (/^contrato(?:\s+administrativo)?(?:\s+[a-z]{2,12})?\s*n[º°o.]*\s*\d+/i.test(norm)) {
      return true;
    }
    if (/^\d+[º°o]?\s*termo\s+(?:aditivo|de\s+apostilamento)/i.test(norm)) {
      return true;
    }
    if (/^\d{2}\/\d{2}\/\d{4}\.?$/.test(line)) return true;
    if (/^r\$?\s*[\d.]+,\d{2,4}/i.test(line)) return true;
    if (/^da-se ao\s+(?:contrato|termo)/i.test(norm)) return true;
    if (/^(?:com fundamento|lei n|20\d{2}ne\d+)/i.test(norm)) return true;
    if (
      (norm.includes('secretaria de estado') || norm.includes('estado do rio de janeiro')) &&
      /\be\s+(?:a\s+|o\s+)?(?:empresa\s+)?/i.test(norm) &&
      !norm.includes('objeto')
    ) {
      return true;
    }
    return false;
  };

  const preferred = lines.find((l) => {
    if (isIgnoredLine(l)) return false;
    const norm = stripAccents(l).toLowerCase();
    return /^(?:constitui|objeto|prestacao|aquisicao|contratacao|inclusao|prorrogacao|reajuste|repactuacao|alteracao|o presente|fornecimento|execucao)/i.test(
      norm
    );
  });

  if (preferred) {
    return preferred.replace(/^objeto\s*:\s*/i, '').slice(0, 400);
  }

  const fallback = lines.find((l) => !isIgnoredLine(l) && l.length >= 25);
  return fallback ? fallback.slice(0, 400) : null;
}

export function normalizeDoerjText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/([a-záàâãéêíóôõúç])-\s*\n\s*([a-záàâãéêíóôõúç])/gi, '$1$2')
    .replace(/(SEI)-\s*\n\s*(\d)/gi, '$1-$2')
    .replace(/\bV\s*A\s*L\s*O\s*R\b/g, 'VALOR')
    .replace(/\bO\s*B\s*J\s*E\s*T\s*O\b/g, 'OBJETO')
    .replace(/\bP\s*R\s*A\s*Z\s*O\b/g, 'PRAZO')
    .replace(/\bV\s*I\s*G\s*[EÊ]\s*N\s*C\s*I\s*A\b/g, 'VIGÊNCIA')
    .replace(/\bF\s*U\s*N\s*D\s*A\s*M\s*E\s*N\s*T\s*O\b/g, 'FUNDAMENTO')
    .replace(/\bI\s*N\s*S\s*T\s*R\s*U\s*M\s*E\s*N\s*T\s*O\b/g, 'INSTRUMENTO')
    .replace(/\bP\s*A\s*R\s*T\s*E\s*S\b/g, 'PARTES')
    .replace(/\bN\s*O\s*T\s*A\s+D\s*E\s+E\s*M\s*P\s*E\s*N\s*H\s*O\b/g, 'NOTA DE EMPENHO')
    .replace(/\bD\s*A\s*T\s*A\s+D\s*E\s+A\s*S\s*S\s*I\s*N\s*A\s*T\s*U\s*R\s*A\b/g, 'DATA DE ASSINATURA')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extrairSugestoes(
  rawTexto: string,
  options?: { dataPublicacao?: string | null }
): DocumentoSugestoes {
  const texto = normalizeDoerjText(rawTexto);
  const evidencias: DocumentoSugestoes['evidencias'] = {};
  const contrato: DocumentoSugestoes['contrato'] = {};
  const alteracao: DocumentoSugestoes['alteracao'] = {};
  const fiscais: DocumentoSugestoes['fiscais'] = [];

  const normText = stripAccents(texto).toLowerCase();

  // 1. Processo SEI (tolera espaços após SEI- e ao redor das barras)
  const seiMatch = texto.match(
    /SEI[-\s]*([A-Z])?[-\s]*(\d{2,6})\s*\/\s*(\d{3,6})\s*\/\s*(\d{4})/i
  );
  if (seiMatch) {
    const prefix = seiMatch[1] ? `SEI-${seiMatch[1].toUpperCase()}-` : 'SEI-';
    const sei = `${prefix}${seiMatch[2]}/${seiMatch[3]}/${seiMatch[4]}`;
    contrato.processo_sei = sei;
    alteracao.processo_sei = sei;
    evidencias.processo_sei = {
      trecho: getSnippet(texto, seiMatch.index ?? 0, seiMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 2. Número do contrato (inclui Contrato SEM nº 004/2024, Contrato SEMPI 004/2026, etc.)
  const contratoMatch = texto.match(
    /contrato(?:\s+administrativo)?(?:\s+[a-z]{2,12})?\s*(?:n[º°o.]*\s*)?(\d{1,4}\/\d{4})/i
  );
  if (contratoMatch) {
    contrato.numero_contrato = contratoMatch[1];
    evidencias.numero_contrato = {
      trecho: getSnippet(texto, contratoMatch.index ?? 0, contratoMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 3. CNPJ e Razão Social da Contratada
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

  const partesRazao = extractRazaoSocialPartes(texto);
  if (partesRazao) {
    contrato.contratada_razao_social = partesRazao.razao;
    evidencias.contratada_razao_social = {
      trecho: partesRazao.trecho,
      confianca: 'ALTA',
    };
  }

  // 4. Procedimento (Termo Aditivo / Termo de Apostilamento, numéricos ou por extenso)
  const aditivoMatch = texto.match(
    /(?:(\d+)\s*[º°o]?|(primeiro|segundo|terceiro|quarto|quinto|sexto|s[ée]timo|oitavo|nono|d[ée]cimo))\s*termo\s+aditivo/i
  );
  const apostilMatch = texto.match(
    /(?:(\d+)\s*[º°o]?|(primeiro|segundo|terceiro|quarto|quinto|sexto|s[ée]timo|oitavo|nono|d[ée]cimo))\s*(?:termo\s+de\s+)?apostilamento/i
  );
  if (aditivoMatch) {
    const num =
      aditivoMatch[1] ??
      ORDINAIS_PT[stripAccents((aditivoMatch[2] ?? '').toLowerCase())] ??
      '1';
    alteracao.procedimento = `${num}º Termo Aditivo`;
    evidencias.procedimento = {
      trecho: getSnippet(texto, aditivoMatch.index ?? 0, aditivoMatch[0].length),
      confianca: 'ALTA',
    };
  } else if (apostilMatch) {
    const num =
      apostilMatch[1] ??
      ORDINAIS_PT[stripAccents((apostilMatch[2] ?? '').toLowerCase())] ??
      '1';
    alteracao.procedimento = `${num}º Apostilamento`;
    evidencias.procedimento = {
      trecho: getSnippet(texto, apostilMatch.index ?? 0, apostilMatch[0].length),
      confianca: 'ALTA',
    };
  }

  // 5. Tipo de alteração
  const temApostil = /apostil|reajuste|repactua|inclusao de fonte/.test(normText);
  const temProrroga = /prorroga|vigencia/.test(normText);
  const temAcrescimo = /acrescimo|aditivo de valor|da-se ao termo aditivo o valor/.test(normText);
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

  // 6. Valores monetários (aceita R$ ou R sem $, e 2 a 4 casas decimais)
  const valorRegex = /R\$?\s*([\d.]+,\d{2,4})/gi;
  const valoresEncontrados: Array<{ valor: number; index: number; raw: string; contexto: string }> =
    [];
  for (const m of texto.matchAll(valorRegex)) {
    const parsed = parseBRNumber(m[1]);
    if (parsed !== null) {
      const arredondado = Math.round(parsed * 100) / 100;
      const idx = m.index ?? 0;
      const ctx = stripAccents(texto.slice(Math.max(0, idx - 70), idx + 35)).toLowerCase();
      valoresEncontrados.push({ valor: arredondado, index: idx, raw: m[0], contexto: ctx });
    }
  }

  if (valoresEncontrados.length > 0) {
    const valorAlteracao =
      valoresEncontrados.find(
        (v) =>
          /termo aditivo|acrescimo|supressao|reajuste/.test(v.contexto) &&
          !/totalizando/.test(v.contexto)
      ) ??
      valoresEncontrados.find((v) => !/totalizando/.test(v.contexto)) ??
      valoresEncontrados[0];

    const valorFinal =
      temSupressao && !temAcrescimo
        ? -Math.abs(valorAlteracao.valor)
        : valorAlteracao.valor;
    alteracao.valor_diferenca = valorFinal;
    if (alteracao.tipo === 'ADITIVO_PRAZO' && valorAlteracao.valor > 0) {
      alteracao.tipo = 'ADITIVO_MISTO';
    }

    const valorContrato =
      valoresEncontrados.find((v) => !/totalizando/.test(v.contexto)) ?? valoresEncontrados[0];
    contrato.valor_inicial = Math.abs(valorContrato.valor);

    evidencias.valor = {
      trecho: getSnippet(texto, valorAlteracao.index, valorAlteracao.raw.length),
      confianca: valorAlteracao !== valoresEncontrados[0] ? 'ALTA' : 'MEDIA',
    };
  }

  // 7. Data de publicação DOERJ / assinatura (antes da vigência para poder usar como fallback)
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

  let dataDoerj: string | undefined = options?.dataPublicacao ?? undefined;
  if (!dataDoerj && doerjDataMatch) {
    const parsedDoerj =
      parseBRDate(doerjDataMatch[1]) ?? parseDataExtenso(doerjDataMatch[1]) ?? undefined;
    if (parsedDoerj) {
      dataDoerj = parsedDoerj;
      alteracao.publicacao_doerj_data = parsedDoerj;
      evidencias.publicacao_doerj_data = {
        trecho: getSnippet(texto, doerjDataMatch.index ?? 0, doerjDataMatch[0].length),
        confianca: 'MEDIA',
      };
    }
  } else if (dataDoerj) {
    alteracao.publicacao_doerj_data = dataDoerj;
  }

  const assinaturaMatch =
    texto.match(/assinatura[^.\n]{0,40}?(\d{2}\/\d{2}\/\d{4})/i) ??
    texto.match(/^[:\s]*(\d{2}\/\d{2}\/\d{4})\.?\s*$/m);
  if (assinaturaMatch) {
    const dt = parseBRDate(assinaturaMatch[1]);
    if (dt) {
      alteracao.data_assinatura = dt;
      evidencias.data_assinatura = {
        trecho: assinaturaMatch[0].trim(),
        confianca: 'MEDIA',
      };
    }
  }

  // 8. Vigência: intervalo explícito DD/MM/AAAA a DD/MM/AAAA OU prazo em meses/dias/anos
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
  } else {
    const duracaoMatch = texto.match(
      /(\d{1,3})\s*(?:\([^)]+\)\s*)?(meses|m[êe]s|dias|dia|anos|ano)\b/i
    );
    if (duracaoMatch) {
      const qtd = Number(duracaoMatch[1]);
      const rawUnit = stripAccents(duracaoMatch[2]).toLowerCase();
      const unit: 'meses' | 'dias' | 'anos' = rawUnit.startsWith('ano')
        ? 'anos'
        : rawUnit.startsWith('dia')
          ? 'dias'
          : 'meses';

      const contadosMatch = texto.match(
        /contad[oa]s?\s+(?:a\s+partir\s+de|de|em)\s+(\d{2}\/\d{2}\/\d{4})/i
      );
      let ini: string | null = contadosMatch ? parseBRDate(contadosMatch[1]) : null;
      if (
        ini &&
        dataDoerj &&
        /posterior\s+[àa]\s+data\s+(?:de\s+)?publica[çc][ãa]o/i.test(texto) &&
        dataDoerj > ini
      ) {
        ini = dataDoerj;
      }
      if (!ini && dataDoerj && /publica[çc][ãa]o|divulga[çc][ãa]o/i.test(texto)) {
        ini = dataDoerj;
      }

      if (ini && qtd > 0) {
        const fim = addDurationToIsoDate(ini, qtd, unit);
        if (fim) {
          alteracao.vigencia_termo_inicio = ini;
          alteracao.vigencia_termo_fim = fim;
          contrato.data_vigencia_inicio_original = ini;
          contrato.data_vigencia_fim_original = fim;
          evidencias.vigencia = {
            trecho: getSnippet(texto, duracaoMatch.index ?? 0, duracaoMatch[0].length + 40),
            confianca: 'MEDIA',
          };
        }
      }
    }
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

  // 10. Objeto do Contrato e Justificativa Resumida
  const objetoOuJustificativa = extractObjetoOuJustificativa(texto);
  if (objetoOuJustificativa) {
    contrato.objeto = objetoOuJustificativa;
    alteracao.justificativa_resumo = objetoOuJustificativa.slice(0, 250);
    evidencias.objeto = {
      trecho: objetoOuJustificativa.slice(0, 120),
      confianca: 'MEDIA',
    };
  } else if (alteracao.procedimento || alteracao.tipo) {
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

export function extrairSugestoesDoerj(registro: DoerjRegistro): DocumentoSugestoes {
  const base = extrairSugestoes(registro.texto, {
    dataPublicacao: registro.data_publicacao,
  });
  const contrato = { ...base.contrato };
  const alteracao = { ...base.alteracao };
  const evidencias = { ...base.evidencias };

  if (registro.data_publicacao) {
    alteracao.publicacao_doerj_data = registro.data_publicacao;
    if (registro.tabela === 'extrato_instrumento_contratual' && !contrato.data_publicacao_pncp) {
      contrato.data_publicacao_pncp = registro.data_publicacao;
    }
  }
  if (registro.pagina && !alteracao.publicacao_doerj_pagina) {
    alteracao.publicacao_doerj_pagina = registro.pagina;
  }

  let tipoDetectado = base.tipoDetectado;
  const tipoNorm = stripAccents(`${registro.tipo ?? ''} ${registro.texto}`).toLowerCase();

  if (registro.tabela === 'extrato_instrumento_contratual') {
    tipoDetectado =
      base.fiscais.length > 0 && !contrato.numero_contrato && !contrato.contratada_cnpj
        ? 'FISCAIS'
        : 'CONTRATO';
  } else if (registro.tabela === 'extrato_termo_aditivo') {
    tipoDetectado = 'ALTERACAO';
    if (!alteracao.tipo) {
      if (
        alteracao.valor_diferenca !== undefined &&
        !alteracao.vigencia_termo_inicio &&
        !alteracao.vigencia_termo_fim
      ) {
        alteracao.tipo = 'ADITIVO_VALOR';
      } else {
        alteracao.tipo = 'ADITIVO_PRAZO';
      }
    }
  } else if (registro.tabela === 'extrato_termo') {
    tipoDetectado = 'ALTERACAO';
    if (!alteracao.tipo || /apostil|reajuste|repactua|inclusao de fonte/.test(tipoNorm)) {
      alteracao.tipo = 'APOSTILAMENTO';
    }
  }

  const labelTabela =
    registro.tabela === 'extrato_instrumento_contratual'
      ? 'Extrato Contratual'
      : registro.tabela === 'extrato_termo_aditivo'
        ? 'Termo Aditivo'
        : 'Termo / Apostilamento';

  evidencias.fonte_doerj = {
    trecho: `${labelTabela} · DOERJ ${registro.data_publicacao ?? 's/ data'} · ID #${registro.id_registro}${registro.tipo ? ` (${registro.tipo})` : ''}`,
    confianca: 'ALTA',
  };

  return {
    tipoDetectado,
    contrato,
    alteracao,
    fiscais: base.fiscais,
    evidencias,
  };
}
