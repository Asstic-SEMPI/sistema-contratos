import type { ParsedCsvRow } from './csv-parser';
import {
  extractCNPJ,
  normalizeChaveSiga,
  normalizeHeader,
  parseBRDate,
  parseBRNumber,
  stripAccents,
} from './text-normalize';
import type {
  ContratoInsertPayload,
  ContratosDiffPreview,
  ContratoUpdatePayload,
  FieldChange,
  ImportIssue,
} from './types';
import { contratoSchema } from '../validators/contrato.schema';
import type {
  StatusInstrumento,
  TipoAlteracao,
  TipoContrato,
  TipoInstrumento,
  TipoLicitacao,
} from '../types/database.types';

export const TEMPLATE_CONTRATOS_HEADERS = [
  'Tipo Formalização',
  'Número Contrato',
  'Processo SEI',
  'Chave SIGA',
  'CNPJ Contratada',
  'Razão Social',
  'Objeto',
  'Valor Inicial',
  'Data Publicação PNCP',
  'Início Vigência',
  'Fim Vigência',
  'Tipo Contrato',
  'Tipo Licitação',
  'Emergencial',
  'Status',
  'Observações',
] as const;

const REQUIRED_CONTRATO_HEADERS = [
  'Processo SEI',
  'Chave SIGA',
  'Objeto',
] as const;

const HEADER_ALIASES: Record<(typeof TEMPLATE_CONTRATOS_HEADERS)[number], readonly string[]> = {
  'Tipo Formalização': ['tipo formalizacao'],
  'Número Contrato': ['numero contrato', 'contrato', 'n contrato', 'no contrato'],
  'Processo SEI': ['processo sei', 'processo contratacao', 'processo'],
  'Chave SIGA': ['chave siga'],
  'CNPJ Contratada': ['cnpj contratada', 'cnpj'],
  'Razão Social': ['razao social', 'beneficiario', 'contratada'],
  Objeto: ['objeto'],
  'Valor Inicial': ['valor inicial', 'valor'],
  'Data Publicação PNCP': ['data publicacao pncp', 'publicacao pncp'],
  'Início Vigência': ['inicio vigencia', 'vigencia inicio'],
  'Fim Vigência': ['fim vigencia', 'vigencia fim'],
  'Tipo Contrato': ['tipo contrato'],
  'Tipo Licitação': ['tipo licitacao', 'modalidade'],
  Emergencial: ['emergencial'],
  Status: ['status'],
  Observações: ['observacoes', 'observacao'],
};

function buildContratoHeaderIndexMap(headerCells: string[]): Record<string, number> {
  const normCells = headerCells.map((h) => normalizeHeader(h));
  const indexMap: Record<string, number> = {};

  for (const canonical of TEMPLATE_CONTRATOS_HEADERS) {
    const aliases = HEADER_ALIASES[canonical];
    const idx = normCells.findIndex((cell) => aliases.includes(cell));
    if (idx !== -1) {
      indexMap[canonical] = idx;
    }
  }
  return indexMap;
}

function findContratoHeaderRowIndex(rows: ParsedCsvRow[]): number {
  const limit = Math.min(rows.length, 10);
  for (let i = 0; i < limit; i++) {
    const map = buildContratoHeaderIndexMap(rows[i].cells);
    if (Object.keys(map).length >= 3) {
      return i;
    }
  }
  return 0;
}

export interface ExistingContratoSnapshot {
  id: string;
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
  alteracoes_contratuais: Array<{ id: string; tipo: TipoAlteracao }>;
}

function mapTipoFormalizacao(raw: string): TipoInstrumento | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (norm === 'CONTRATO_FORMAL' || norm.includes('CONTRATO FORMAL')) {
    return 'CONTRATO_FORMAL';
  }
  if (
    norm === 'NOTA_EMPENHO_FORCA_CONTRATO' ||
    norm.includes('ART. 95') ||
    norm.includes('ART 95') ||
    norm.includes('NOTA DE EMPENHO') ||
    norm.includes('EMPENHO')
  ) {
    return 'NOTA_EMPENHO_FORCA_CONTRATO';
  }
  return null;
}

function mapTipoContrato(raw: string): TipoContrato | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (!norm) return null;
  if (norm.includes('CONT')) return 'CONTINUO';
  if (norm.includes('ESCOPO')) return 'ESCOPO';
  return null;
}

function mapTipoLicitacao(raw: string): TipoLicitacao | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (!norm) return null;
  if (norm.includes('PREGAO')) return 'PREGAO_ELETRONICO';
  if (norm.includes('DISPENSA')) return 'DISPENSA_LICITACAO';
  if (norm.includes('INEXIG')) return 'INEXIGIBILIDADE';
  if (norm.includes('CONCORR')) return 'CONCORRENCIA';
  return null;
}

function mapEmergencial(raw: string): boolean | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (!norm) return null;
  if (norm === 'SIM' || norm === 'TRUE' || norm === '1' || norm === 'S') return true;
  if (norm === 'NAO' || norm === 'FALSE' || norm === '0' || norm === 'N') return false;
  return null;
}

function mapStatus(raw: string): StatusInstrumento | null {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (!norm) return null;
  if (norm.includes('VIGENTE')) return 'VIGENTE';
  if (norm.includes('ENCERRADO')) return 'ENCERRADO';
  if (norm.includes('RESCINDIDO')) return 'RESCINDIDO';
  if (norm.includes('SUSPENSO')) return 'SUSPENSO';
  if (norm.includes('ELABORACAO') || norm.includes('FORMALIZACAO')) return 'EM_FORMALIZACAO';
  return null;
}

export function parseContratosPlanilha(
  rows: ParsedCsvRow[],
  existentes: ExistingContratoSnapshot[]
): ContratosDiffPreview {
  const erros: ImportIssue[] = [];
  const avisos: ImportIssue[] = [];
  const inserts: ContratoInsertPayload[] = [];
  const updates: ContratoUpdatePayload[] = [];

  if (rows.length === 0) {
    erros.push({
      linha: null,
      mensagem: 'A planilha de contratos está vazia.',
      severidade: 'ERRO',
    });
    return {
      erros,
      avisos,
      inserts,
      updates,
      ausentesNoArquivo: [],
      resumo: { totalLinhas: 0, inserts: 0, updates: 0, ausentes: 0 },
    };
  }

  const headerRowIdx = findContratoHeaderRowIndex(rows);
  const headerRow = rows[headerRowIdx];
  const indexMap = buildContratoHeaderIndexMap(headerRow.cells);

  const faltantes = REQUIRED_CONTRATO_HEADERS.filter((col) => indexMap[col] === undefined);
  if (faltantes.length > 0) {
    erros.push({
      linha: headerRow.lineNumber,
      mensagem: `Colunas obrigatórias ausentes na planilha: ${faltantes.join(', ')}.`,
      severidade: 'ERRO',
    });
    return {
      erros,
      avisos,
      inserts,
      updates,
      ausentesNoArquivo: [],
      resumo: {
        totalLinhas: Math.max(0, rows.length - headerRowIdx - 1),
        inserts: 0,
        updates: 0,
        ausentes: 0,
      },
    };
  }

  const modoSimplificado =
    indexMap['Tipo Formalização'] === undefined && indexMap['Valor Inicial'] === undefined;

  if (modoSimplificado) {
    avisos.push({
      linha: headerRow.lineNumber,
      mensagem:
        'Planilha em formato simplificado (sem Tipo Formalização/Valor Inicial): contratos com número "NE" ou vazio serão tratados como Empenho Art. 95 e campos complementares receberão defaults iniciais.',
      severidade: 'AVISO',
    });
  }

  const get = (row: ParsedCsvRow, col: (typeof TEMPLATE_CONTRATOS_HEADERS)[number]): string => {
    const idx = indexMap[col];
    return idx !== undefined ? (row.cells[idx] ?? '').trim() : '';
  };

  const existentesByChave = new Map<string, ExistingContratoSnapshot>();
  const existentesByNumero = new Map<string, ExistingContratoSnapshot>();
  for (const c of existentes) {
    existentesByChave.set(normalizeChaveSiga(c.chave_siga_contrato), c);
    if (c.numero_contrato) {
      existentesByNumero.set(c.numero_contrato.trim().toUpperCase(), c);
    }
  }

  const seenChaves = new Set<string>();
  const matchedIds = new Set<string>();
  let totalLinhas = 0;

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.cells.every((c) => c.trim() === '')) continue;

    totalLinhas++;
    const linha = row.lineNumber;

    const rawTipoForm = get(row, 'Tipo Formalização');
    const rawNumeroContrato = get(row, 'Número Contrato');
    const rawProcessoSei = get(row, 'Processo SEI');
    const rawChaveSiga = get(row, 'Chave SIGA');
    const rawCnpj = get(row, 'CNPJ Contratada');
    const rawRazao = get(row, 'Razão Social');
    const rawObjeto = get(row, 'Objeto');
    const rawValor = get(row, 'Valor Inicial');
    const rawPncp = get(row, 'Data Publicação PNCP');
    const rawVigIni = get(row, 'Início Vigência');
    const rawVigFim = get(row, 'Fim Vigência');
    const rawTipoContrato = get(row, 'Tipo Contrato');
    const rawTipoLicitacao = get(row, 'Tipo Licitação');
    const rawEmergencial = get(row, 'Emergencial');
    const rawStatus = get(row, 'Status');
    const rawObs = get(row, 'Observações');

    const chaveNorm = normalizeChaveSiga(rawChaveSiga);
    if (!chaveNorm) {
      erros.push({
        linha,
        coluna: 'Chave SIGA',
        mensagem: 'Chave SIGA é obrigatória para identificação do contrato.',
        severidade: 'ERRO',
      });
      continue;
    }

    if (seenChaves.has(chaveNorm)) {
      erros.push({
        linha,
        coluna: 'Chave SIGA',
        mensagem: `Chave SIGA duplicada na planilha: ${chaveNorm}.`,
        severidade: 'ERRO',
      });
      continue;
    }
    seenChaves.add(chaveNorm);

    const tipoFormalizacao = rawTipoForm ? mapTipoFormalizacao(rawTipoForm) : null;
    if (rawTipoForm && !tipoFormalizacao) {
      erros.push({
        linha,
        coluna: 'Tipo Formalização',
        mensagem: `Tipo de formalização inválido: "${rawTipoForm}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const parsedValor = rawValor ? parseBRNumber(rawValor) : null;
    if (rawValor && parsedValor === null) {
      erros.push({
        linha,
        coluna: 'Valor Inicial',
        mensagem: `Valor inicial inválido: "${rawValor}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const parsedPncp = rawPncp ? parseBRDate(rawPncp) : null;
    if (rawPncp && !parsedPncp) {
      erros.push({
        linha,
        coluna: 'Data Publicação PNCP',
        mensagem: `Data PNCP inválida: "${rawPncp}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const parsedVigIni = rawVigIni ? parseBRDate(rawVigIni) : null;
    if (rawVigIni && !parsedVigIni) {
      erros.push({
        linha,
        coluna: 'Início Vigência',
        mensagem: `Data de início de vigência inválida: "${rawVigIni}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const parsedVigFim = rawVigFim ? parseBRDate(rawVigFim) : null;
    if (rawVigFim && !parsedVigFim) {
      erros.push({
        linha,
        coluna: 'Fim Vigência',
        mensagem: `Data final de vigência inválida: "${rawVigFim}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const cnpjParsed = rawCnpj ? extractCNPJ(rawCnpj) : null;
    if (rawCnpj && !cnpjParsed) {
      erros.push({
        linha,
        coluna: 'CNPJ Contratada',
        mensagem: `CNPJ inválido: "${rawCnpj}".`,
        severidade: 'ERRO',
      });
      continue;
    }

    const existente = existentesByChave.get(chaveNorm);

    if (!existente) {
      // INSERT
      const numeroNormUpper = rawNumeroContrato.trim().toUpperCase();
      const isSimplifiedArt95 =
        modoSimplificado && (!numeroNormUpper || numeroNormUpper === 'NE');

      const candidate = modoSimplificado
        ? {
            tipo_formalizacao: isSimplifiedArt95
              ? ('NOTA_EMPENHO_FORCA_CONTRATO' as const)
              : ('CONTRATO_FORMAL' as const),
            tipo_contrato: mapTipoContrato(rawTipoContrato) ?? 'CONTINUO',
            tipo_licitacao: mapTipoLicitacao(rawTipoLicitacao) ?? 'PREGAO_ELETRONICO',
            emergencial: mapEmergencial(rawEmergencial) ?? false,
            numero_contrato: isSimplifiedArt95 ? null : rawNumeroContrato || null,
            processo_sei: rawProcessoSei,
            chave_siga_contrato: chaveNorm,
            contratada_cnpj: cnpjParsed ?? '00000000000000',
            contratada_razao_social: rawRazao || 'EM ELABORAÇÃO',
            objeto: rawObjeto,
            valor_inicial: parsedValor ?? 0,
            data_publicacao_pncp: parsedPncp ?? '2026-01-01',
            data_vigencia_inicio_original: parsedVigIni ?? '2026-01-01',
            data_vigencia_fim_original: parsedVigFim ?? '2026-12-31',
            observacoes: rawObs || null,
            status: mapStatus(rawStatus) ?? 'VIGENTE',
          }
        : {
            tipo_formalizacao: tipoFormalizacao ?? 'CONTRATO_FORMAL',
            tipo_contrato: mapTipoContrato(rawTipoContrato) ?? 'CONTINUO',
            tipo_licitacao: mapTipoLicitacao(rawTipoLicitacao) ?? 'PREGAO_ELETRONICO',
            emergencial: mapEmergencial(rawEmergencial) ?? false,
            numero_contrato: rawNumeroContrato || null,
            processo_sei: rawProcessoSei,
            chave_siga_contrato: chaveNorm,
            contratada_cnpj: cnpjParsed ?? '',
            contratada_razao_social: rawRazao,
            objeto: rawObjeto,
            valor_inicial: parsedValor ?? 0,
            data_publicacao_pncp: parsedPncp ?? '',
            data_vigencia_inicio_original: parsedVigIni ?? '',
            data_vigencia_fim_original: parsedVigFim ?? '',
            observacoes: rawObs || null,
            status: mapStatus(rawStatus) ?? 'VIGENTE',
          };

      if (candidate.numero_contrato) {
        const conflito = existentesByNumero.get(candidate.numero_contrato.trim().toUpperCase());
        if (conflito) {
          erros.push({
            linha,
            coluna: 'Número Contrato',
            mensagem: `Número de contrato "${candidate.numero_contrato}" já utilizado por outro instrumento.`,
            severidade: 'ERRO',
          });
          continue;
        }
      }

      if (modoSimplificado) {
        if (!candidate.processo_sei || candidate.processo_sei.trim().length < 5) {
          erros.push({
            linha,
            coluna: 'Processo SEI',
            mensagem: 'Informe o número do processo SEI-RJ.',
            severidade: 'ERRO',
          });
          continue;
        }
        if (!candidate.objeto || candidate.objeto.trim().length < 3) {
          erros.push({
            linha,
            coluna: 'Objeto',
            mensagem: 'Informe o objeto do contrato.',
            severidade: 'ERRO',
          });
          continue;
        }
        inserts.push({
          tipo_formalizacao: candidate.tipo_formalizacao,
          tipo_contrato: candidate.tipo_contrato,
          tipo_licitacao: candidate.tipo_licitacao,
          emergencial: candidate.emergencial,
          numero_contrato: candidate.numero_contrato,
          processo_sei: candidate.processo_sei,
          chave_siga_contrato: chaveNorm,
          contratada_cnpj: candidate.contratada_cnpj,
          contratada_razao_social: candidate.contratada_razao_social,
          objeto: candidate.objeto,
          valor_inicial: candidate.valor_inicial,
          data_publicacao_pncp: candidate.data_publicacao_pncp,
          data_vigencia_inicio_original: candidate.data_vigencia_inicio_original,
          data_vigencia_fim_original: candidate.data_vigencia_fim_original,
          observacoes: candidate.observacoes,
          status: candidate.status,
        });
        continue;
      }

      const validated = contratoSchema.safeParse(candidate);
      if (!validated.success) {
        for (const issue of validated.error.issues) {
          erros.push({
            linha,
            coluna: issue.path.join('.'),
            mensagem: issue.message,
            severidade: 'ERRO',
          });
        }
        continue;
      }

      const v = validated.data;
      const hoje = new Date().toISOString().split('T')[0];
      inserts.push({
        tipo_formalizacao: v.tipo_formalizacao,
        tipo_contrato: v.tipo_contrato,
        tipo_licitacao: v.tipo_licitacao,
        emergencial: v.emergencial,
        numero_contrato: v.numero_contrato || null,
        processo_sei: v.processo_sei,
        chave_siga_contrato: chaveNorm,
        contratada_cnpj: v.contratada_cnpj || '00000000000000',
        contratada_razao_social: v.contratada_razao_social || 'EM ELABORAÇÃO',
        objeto: v.objeto,
        valor_inicial: v.valor_inicial,
        data_publicacao_pncp: v.data_publicacao_pncp || hoje,
        data_vigencia_inicio_original: v.data_vigencia_inicio_original || hoje,
        data_vigencia_fim_original: v.data_vigencia_fim_original || hoje,
        observacoes: v.observacoes || null,
        status: v.status,
      });
    } else {
      // UPDATE — célula vazia mantém valor atual
      matchedIds.add(existente.id);

      const nextTipoForm = tipoFormalizacao ?? existente.tipo_formalizacao;
      const temAditivoNaoApostilamento = (existente.alteracoes_contratuais || []).some(
        (a) => a.tipo !== 'APOSTILAMENTO'
      );

      if (
        nextTipoForm === 'NOTA_EMPENHO_FORCA_CONTRATO' &&
        temAditivoNaoApostilamento
      ) {
        erros.push({
          linha,
          coluna: 'Tipo Formalização',
          mensagem: `Contrato "${existente.chave_siga_contrato}" possui Termos Aditivos gravados e não pode ser alterado para Empenho Art. 95.`,
          severidade: 'ERRO',
        });
        continue;
      }

      const merged = {
        tipo_formalizacao: nextTipoForm,
        tipo_contrato: mapTipoContrato(rawTipoContrato) ?? existente.tipo_contrato,
        tipo_licitacao: mapTipoLicitacao(rawTipoLicitacao) ?? existente.tipo_licitacao,
        emergencial: mapEmergencial(rawEmergencial) ?? existente.emergencial,
        numero_contrato: rawNumeroContrato ? rawNumeroContrato : existente.numero_contrato,
        processo_sei: rawProcessoSei || existente.processo_sei,
        chave_siga_contrato: existente.chave_siga_contrato,
        contratada_cnpj: cnpjParsed ?? existente.contratada_cnpj,
        contratada_razao_social: rawRazao || existente.contratada_razao_social,
        objeto: rawObjeto || existente.objeto,
        valor_inicial: parsedValor ?? Number(existente.valor_inicial),
        data_publicacao_pncp: parsedPncp ?? existente.data_publicacao_pncp,
        data_vigencia_inicio_original: parsedVigIni ?? existente.data_vigencia_inicio_original,
        data_vigencia_fim_original: parsedVigFim ?? existente.data_vigencia_fim_original,
        observacoes: rawObs ? rawObs : existente.observacoes,
        status: mapStatus(rawStatus) ?? existente.status,
      };

      if (merged.numero_contrato) {
        const conflito = existentesByNumero.get(merged.numero_contrato.trim().toUpperCase());
        if (conflito && conflito.id !== existente.id) {
          erros.push({
            linha,
            coluna: 'Número Contrato',
            mensagem: `Número de contrato "${merged.numero_contrato}" já utilizado por outro instrumento.`,
            severidade: 'ERRO',
          });
          continue;
        }
      }

      const validated = contratoSchema.safeParse(merged);
      if (!validated.success) {
        for (const issue of validated.error.issues) {
          erros.push({
            linha,
            coluna: issue.path.join('.'),
            mensagem: issue.message,
            severidade: 'ERRO',
          });
        }
        continue;
      }

      const changes: FieldChange[] = [];
      const checkField = (
        campo: string,
        antes: string | number | boolean | null,
        depois: string | number | boolean | null
      ) => {
        if (typeof antes === 'number' && typeof depois === 'number') {
          if (Math.abs(antes - depois) >= 0.005) changes.push({ campo, antes, depois });
        } else if ((antes ?? '') !== (depois ?? '')) {
          changes.push({ campo, antes, depois });
        }
      };

      checkField('tipo_formalizacao', existente.tipo_formalizacao, merged.tipo_formalizacao);
      checkField('tipo_contrato', existente.tipo_contrato, merged.tipo_contrato);
      checkField('tipo_licitacao', existente.tipo_licitacao, merged.tipo_licitacao);
      checkField('emergencial', existente.emergencial, merged.emergencial);
      checkField('numero_contrato', existente.numero_contrato, merged.numero_contrato);
      checkField('processo_sei', existente.processo_sei, merged.processo_sei);
      checkField('contratada_cnpj', existente.contratada_cnpj, merged.contratada_cnpj);
      checkField('contratada_razao_social', existente.contratada_razao_social, merged.contratada_razao_social);
      checkField('objeto', existente.objeto, merged.objeto);
      checkField('valor_inicial', Number(existente.valor_inicial), merged.valor_inicial);
      checkField('data_publicacao_pncp', existente.data_publicacao_pncp, merged.data_publicacao_pncp);
      checkField(
        'data_vigencia_inicio_original',
        existente.data_vigencia_inicio_original,
        merged.data_vigencia_inicio_original
      );
      checkField(
        'data_vigencia_fim_original',
        existente.data_vigencia_fim_original,
        merged.data_vigencia_fim_original
      );
      checkField('observacoes', existente.observacoes, merged.observacoes);
      checkField('status', existente.status, merged.status);

      if (
        Math.abs(Number(existente.valor_inicial) - merged.valor_inicial) >= 0.005 &&
        (existente.alteracoes_contratuais || []).length > 0
      ) {
        avisos.push({
          linha,
          coluna: 'Valor Inicial',
          mensagem: `Contrato ${existente.chave_siga_contrato} possui alterações contratuais gravadas; os aditivos existentes não são recalculados ao alterar o valor inicial.`,
          severidade: 'AVISO',
        });
      }

      if (changes.length > 0) {
        updates.push({
          id: existente.id,
          ...merged,
          changes,
        });
      }
    }
  }

  const ausentesNoArquivo = existentes
    .filter((c) => !matchedIds.has(c.id))
    .map((c) => ({
      id: c.id,
      numero_contrato: c.numero_contrato,
      chave_siga_contrato: c.chave_siga_contrato,
      contratada_razao_social: c.contratada_razao_social,
    }));

  if (ausentesNoArquivo.length > 0) {
    avisos.push({
      linha: null,
      mensagem: `${ausentesNoArquivo.length} contrato(s) cadastrado(s) não constam na planilha (informativo; nenhum contrato será excluído).`,
      severidade: 'AVISO',
    });
  }

  return {
    erros,
    avisos,
    inserts,
    updates,
    ausentesNoArquivo,
    resumo: {
      totalLinhas,
      inserts: inserts.length,
      updates: updates.length,
      ausentes: ausentesNoArquivo.length,
    },
  };
}
