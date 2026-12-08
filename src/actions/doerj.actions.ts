'use server';

import { z } from 'zod';
import { getUserProfile } from '@/lib/auth/get-user-profile';
import { createClient } from '@/lib/supabase/server';
import { extrairSugestoesDoerj } from '@/lib/import/documento-extractor';
import {
  fetchIoerjPublicationFullText,
  searchIoerjLive,
  type IoerjSearchHit,
} from '@/lib/import/ioerj-client';
import { stripAccents } from '@/lib/import/text-normalize';
import type {
  DocumentoSugestoes,
  DoerjRegistro,
  DoerjRegistroEnriquecido,
  DoerjTabela,
} from '@/lib/import/types';

const buscarDoerjSchema = z
  .object({
    processoSei: z.string().trim().max(80).optional(),
    numeroContrato: z.string().trim().max(40).optional(),
    termoLivre: z.string().trim().max(120).optional(),
    tabela: z
      .enum([
        'TODAS',
        'extrato_instrumento_contratual',
        'extrato_termo_aditivo',
        'extrato_termo',
      ])
      .optional(),
    contratoId: z.string().uuid().optional(),
  })
  .refine(
    (v) =>
      (v.processoSei && v.processoSei.length >= 3) ||
      (v.numeroContrato && v.numeroContrato.length >= 3) ||
      (v.termoLivre && v.termoLivre.length >= 3),
    {
      message: 'Informe ao menos 3 caracteres no Processo SEI, Nº do Contrato ou Palavra-chave.',
    }
  );

const carregarMateriaSchema = z.object({
  viewPath: z.string().trim().min(5, 'Link da matéria inválido.'),
  materiaId: z.number().int().positive(),
  tabela: z.enum([
    'extrato_instrumento_contratual',
    'extrato_termo_aditivo',
    'extrato_termo',
  ]),
  tipo: z.string().nullable().optional(),
  dataPublicacao: z.string().nullable().optional(),
  pagina: z.string().nullable().optional(),
});

export interface BuscarDoerjResponse {
  success: boolean;
  message?: string;
  aviso?: string;
  registros?: DoerjRegistroEnriquecido[];
  contagemPorTabela?: {
    extrato_instrumento_contratual: number;
    extrato_termo_aditivo: number;
    extrato_termo: number;
  };
}

export interface CarregarMateriaDoerjResponse {
  success: boolean;
  message?: string;
  texto?: string;
  sugestoes?: DocumentoSugestoes;
  resolvedUrl?: string;
}

function normalizeProcedimento(value: string | null | undefined): string {
  return stripAccents(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export async function buscarDoerjPorSeiAction(params: {
  processoSei?: string;
  numeroContrato?: string;
  termoLivre?: string;
  tabela?: DoerjTabela | 'TODAS';
  contratoId?: string;
}): Promise<BuscarDoerjResponse> {
  const { user } = await getUserProfile();
  if (!user) {
    return { success: false, message: 'Não autenticado.' };
  }

  const parsed = buscarDoerjSchema.safeParse(params);
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message ?? 'Parâmetros de busca inválidos.',
    };
  }

  const { processoSei, numeroContrato, termoLivre, tabela, contratoId } = parsed.data;

  let hits: IoerjSearchHit[] = [];
  let matchOrigem: DoerjRegistro['match_origem'] = 'PROCESSO_SEI';

  try {
    if (processoSei && processoSei.length >= 3) {
      hits = await searchIoerjLive(processoSei, tabela);
      matchOrigem = 'PROCESSO_SEI';
    }

    if (hits.length === 0 && termoLivre && termoLivre.length >= 3) {
      hits = await searchIoerjLive(termoLivre, tabela);
      matchOrigem = 'TERMO_LIVRE';
    }

    if (hits.length === 0 && numeroContrato && numeroContrato.length >= 3) {
      hits = await searchIoerjLive(numeroContrato, tabela);
      matchOrigem = 'CONTRATO_SEMPI';
    }
  } catch (err) {
    return {
      success: false,
      message:
        err instanceof Error
          ? `Erro ao consultar o portal IOERJ: ${err.message}`
          : 'Erro inesperado ao consultar o portal IOERJ.',
    };
  }

  interface AlteracaoExistente {
    id: string;
    procedimento: string;
    publicacao_doerj_data: string | null;
  }

  let alteracoesContrato: AlteracaoExistente[] = [];
  if (contratoId) {
    const supabase = await createClient();
    const { data: alts } = await supabase
      .from('alteracoes_contratuais')
      .select('id, procedimento, publicacao_doerj_data')
      .eq('contrato_id', contratoId);
    alteracoesContrato = (alts ?? []) as AlteracaoExistente[];
  }

  const contagemPorTabela = {
    extrato_instrumento_contratual: 0,
    extrato_termo_aditivo: 0,
    extrato_termo: 0,
  };

  const registros: DoerjRegistroEnriquecido[] = [];
  for (const hit of hits.slice(0, 50)) {
    contagemPorTabela[hit.tabela] += 1;

    const registro: DoerjRegistro = {
      tabela: hit.tabela,
      id_registro: hit.id_registro,
      tipo: hit.tipo,
      data_publicacao: hit.data_publicacao,
      ano: hit.ano,
      texto: hit.snippet,
      arquivo_origem: hit.pagina ? `DOERJ pág. ${hit.pagina}` : null,
      imported_at: null,
      pagina: hit.pagina,
      jornal: hit.jornal,
      url_origem: hit.url_origem,
      view_path: hit.view_path,
      snippet: hit.snippet,
      texto_carregado: false,
      match_origem: matchOrigem,
    };

    const sugestoes = extrairSugestoesDoerj(registro);
    const procSug = normalizeProcedimento(sugestoes.alteracao.procedimento);

    let jaRegistrado: { id: string; procedimento: string } | null = null;
    if (
      contratoId &&
      alteracoesContrato.length > 0 &&
      hit.tabela !== 'extrato_instrumento_contratual'
    ) {
      const match = alteracoesContrato.find((alt) => {
        if (hit.data_publicacao && alt.publicacao_doerj_data === hit.data_publicacao) {
          return true;
        }
        if (procSug && normalizeProcedimento(alt.procedimento) === procSug) {
          return true;
        }
        return false;
      });
      if (match) {
        jaRegistrado = { id: match.id, procedimento: match.procedimento };
      }
    }

    registros.push({
      ...registro,
      sugestoes,
      jaRegistrado,
    });
  }

  return {
    success: true,
    registros,
    contagemPorTabela,
  };
}

export async function carregarMateriaDoerjAction(params: {
  viewPath: string;
  materiaId: number;
  tabela: DoerjTabela;
  tipo?: string | null;
  dataPublicacao?: string | null;
  pagina?: string | null;
}): Promise<CarregarMateriaDoerjResponse> {
  const { user } = await getUserProfile();
  if (!user) {
    return { success: false, message: 'Não autenticado.' };
  }

  const parsed = carregarMateriaSchema.safeParse(params);
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message ?? 'Parâmetros inválidos para carregar matéria.',
    };
  }

  const { viewPath, materiaId, tabela, tipo, dataPublicacao, pagina } = parsed.data;

  try {
    const { fullText, resolvedUrl } = await fetchIoerjPublicationFullText(viewPath, materiaId);
    if (!fullText) {
      return {
        success: false,
        message: 'Não foi possível extrair o texto integral desta matéria no IOERJ.',
      };
    }

    const registro: DoerjRegistro = {
      tabela,
      id_registro: materiaId,
      tipo: tipo ?? null,
      data_publicacao: dataPublicacao ?? null,
      ano: dataPublicacao ? Number(dataPublicacao.slice(0, 4)) : null,
      texto: fullText,
      arquivo_origem: pagina ? `DOERJ pág. ${pagina}` : null,
      imported_at: null,
      pagina: pagina ?? null,
      url_origem: resolvedUrl,
      view_path: viewPath,
      texto_carregado: true,
    };

    const sugestoes = extrairSugestoesDoerj(registro);

    return {
      success: true,
      texto: fullText,
      sugestoes,
      resolvedUrl,
    };
  } catch (err) {
    return {
      success: false,
      message:
        err instanceof Error
          ? `Erro ao baixar texto do IOERJ: ${err.message}`
          : 'Erro inesperado ao baixar texto do IOERJ.',
    };
  }
}
