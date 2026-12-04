'use server';

import { createClient } from '@/lib/supabase/server';
import { getUserProfile } from '@/lib/auth/get-user-profile';
import { decodeBuffer, detectDelimiter, parseDelimited, type ParsedCsvRow } from '@/lib/import/csv-parser';
import { readXlsx } from '@/lib/import/spreadsheet-reader';
import {
  parseContratosPlanilha,
  type ExistingContratoSnapshot,
} from '@/lib/import/contratos-planilha';
import { stableStringify } from '@/lib/import/hash';
import { traduzirErroPg } from '@/lib/import/pg-errors';
import type { ContratosDiffPreview } from '@/lib/import/types';
import { revalidateSgcRoutes } from '@/lib/revalidate-sgc';
import {
  commitContratosSchema,
  validateUploadedFile,
} from '@/lib/validators/importacao.schema';
import { createHash } from 'node:crypto';

export interface PreviewContratosResponse {
  success: boolean;
  message?: string;
  preview?: ContratosDiffPreview;
  previewHash?: string;
}

export interface CommitContratosResponse {
  success: boolean;
  code?: 'PREVIA_DESATUALIZADA' | 'ERRO_VALIDACAO' | 'ERRO_BANCO' | 'PERMISSAO';
  message: string;
  preview?: ContratosDiffPreview;
  previewHash?: string;
  resultado?: {
    lote_id?: string;
    contratos_insert?: number;
    contratos_update?: number;
  };
}

function hashContratosPreview(preview: ContratosDiffPreview): string {
  const payload = {
    inserts: preview.inserts,
    updates: preview.updates.map((u) => ({ ...u, changes: undefined })),
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

async function montarPreviewContratos(file: File): Promise<{
  ok: true;
  preview: ContratosDiffPreview;
  previewHash: string;
  arquivoNome: string;
} | {
  ok: false;
  message: string;
}> {
  const fileErr = validateUploadedFile(file, ['.csv', '.xlsx']);
  if (fileErr) return { ok: false, message: fileErr };

  const buf = new Uint8Array(await file.arrayBuffer());
  let rows: ParsedCsvRow[];

  if (file.name.toLowerCase().endsWith('.xlsx')) {
    try {
      rows = await readXlsx(buf);
    } catch {
      return {
        ok: false,
        message: 'Não foi possível ler a planilha .xlsx. Verifique se o arquivo não está corrompido.',
      };
    }
  } else {
    const decoded = decodeBuffer(buf);
    const firstLine = decoded.text.split(/\r?\n/, 1)[0] ?? '';
    const delimiter = detectDelimiter(firstLine);
    rows = parseDelimited(decoded.text, delimiter);
  }

  const supabase = await createClient();
  const { data: rawContratos, error: dbErr } = await supabase
    .from('contratos')
    .select(
      'id, tipo_formalizacao, tipo_contrato, tipo_licitacao, emergencial, numero_contrato, processo_sei, chave_siga_contrato, contratada_cnpj, contratada_razao_social, objeto, valor_inicial, data_publicacao_pncp, data_vigencia_inicio_original, data_vigencia_fim_original, observacoes, status, alteracoes_contratuais(id, tipo)'
    );

  if (dbErr) {
    return {
      ok: false,
      message: `Erro ao consultar contratos existentes: ${traduzirErroPg(dbErr)}`,
    };
  }

  const existentes = (rawContratos ?? []) as unknown as ExistingContratoSnapshot[];
  const preview = parseContratosPlanilha(rows, existentes);
  const previewHash = hashContratosPreview(preview);

  return {
    ok: true,
    preview,
    previewHash,
    arquivoNome: file.name,
  };
}

export async function previewCargaContratosAction(
  formData: FormData
): Promise<PreviewContratosResponse> {
  const { user, profile } = await getUserProfile();
  if (!user) {
    return { success: false, message: 'Não autenticado.' };
  }
  if (!profile || !['ADMIN', 'GESTOR_CONTRATOS'].includes(profile.role)) {
    return {
      success: false,
      message: 'Permissão negada. Apenas Administradores ou Gestores de Contratos podem importar contratos.',
    };
  }

  const file = formData.get('arquivo');
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, message: 'Selecione uma planilha (.csv ou .xlsx) para importar.' };
  }

  const result = await montarPreviewContratos(file);
  if (!result.ok) {
    return { success: false, message: result.message };
  }

  return {
    success: true,
    preview: result.preview,
    previewHash: result.previewHash,
  };
}

export async function commitCargaContratosAction(
  formData: FormData
): Promise<CommitContratosResponse> {
  const { user, profile } = await getUserProfile();
  if (!user) {
    return { success: false, code: 'PERMISSAO', message: 'Não autenticado.' };
  }
  if (!profile || !['ADMIN', 'GESTOR_CONTRATOS'].includes(profile.role)) {
    return {
      success: false,
      code: 'PERMISSAO',
      message: 'Permissão negada. Apenas Administradores ou Gestores de Contratos podem gravar carga de contratos.',
    };
  }

  const metaRaw = formData.get('meta');
  if (typeof metaRaw !== 'string') {
    return { success: false, code: 'ERRO_VALIDACAO', message: 'Metadados da confirmação ausentes.' };
  }

  let metaJson: unknown;
  try {
    metaJson = JSON.parse(metaRaw);
  } catch {
    return { success: false, code: 'ERRO_VALIDACAO', message: 'Metadados inválidos.' };
  }

  const metaValidation = commitContratosSchema.safeParse(metaJson);
  if (!metaValidation.success) {
    return { success: false, code: 'ERRO_VALIDACAO', message: 'Hash de prévia inválido.' };
  }

  const file = formData.get('arquivo');
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, code: 'ERRO_VALIDACAO', message: 'Planilha ausente.' };
  }

  const recalc = await montarPreviewContratos(file);
  if (!recalc.ok) {
    return { success: false, code: 'ERRO_VALIDACAO', message: recalc.message };
  }

  if (recalc.previewHash !== metaValidation.data.previewHash) {
    return {
      success: false,
      code: 'PREVIA_DESATUALIZADA',
      message: 'Os contratos no banco mudaram desde a prévia. Revise a nova prévia antes de confirmar.',
      preview: recalc.preview,
      previewHash: recalc.previewHash,
    };
  }

  if (recalc.preview.erros.length > 0) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Existem erros bloqueantes na planilha. Corrija-os antes de confirmar.',
      preview: recalc.preview,
      previewHash: recalc.previewHash,
    };
  }

  if (recalc.preview.inserts.length === 0 && recalc.preview.updates.length === 0) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Nenhum contrato novo ou atualizado para gravar.',
    };
  }

  const pPayload = {
    contratos_insert: recalc.preview.inserts,
    contratos_update: recalc.preview.updates.map((u) => {
      const { changes: _ignored, ...rest } = u;
      return rest;
    }),
    lote: {
      arquivos: [recalc.arquivoNome],
      hash: recalc.previewHash,
      resumo: recalc.preview.resumo,
    },
  };

  const supabase = await createClient();
  const { data: rpcData, error: rpcError } = await (
    supabase as unknown as {
      rpc: (
        fn: string,
        args: { p_payload: unknown }
      ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
    }
  ).rpc('fn_importar_contratos_lote', { p_payload: pPayload });

  if (rpcError) {
    return {
      success: false,
      code: 'ERRO_BANCO',
      message: traduzirErroPg(rpcError),
    };
  }

  revalidateSgcRoutes();

  return {
    success: true,
    message: 'Carga de contratos concluída com sucesso!',
    resultado: (rpcData ?? {}) as CommitContratosResponse['resultado'],
  };
}
