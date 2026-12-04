'use server';

import { createClient } from '@/lib/supabase/server';
import { getUserProfile } from '@/lib/auth/get-user-profile';
import { decodeBuffer, parseDelimited } from '@/lib/import/csv-parser';
import { parseSiafeEmpenhosRows, type ParsedEmpenhosResult } from '@/lib/import/siafe-empenhos';
import { parseSiafeExecucaoRows, type ParsedExecucaoResult } from '@/lib/import/siafe-execucao';
import {
  computeFinanceiroDiff,
  matchContratoByChaveSiga,
  type FinanceiroSnapshot,
  type SnapshotContrato,
  type SnapshotEmpenho,
} from '@/lib/import/financeiro-diff';
import { computePreviewHash } from '@/lib/import/hash';
import { traduzirErroPg } from '@/lib/import/pg-errors';
import type { FinanceiroDiffPreview } from '@/lib/import/types';
import { revalidateSgcRoutes } from '@/lib/revalidate-sgc';
import {
  commitFinanceiroSchema,
  validateUploadedFile,
} from '@/lib/validators/importacao.schema';

export interface PreviewFinanceiroResponse {
  success: boolean;
  message?: string;
  preview?: FinanceiroDiffPreview;
  previewHash?: string;
  encodingDetectado?: {
    empenhos?: 'utf-8' | 'latin1';
    execucao?: 'utf-8' | 'latin1';
  };
}

export interface CommitFinanceiroResponse {
  success: boolean;
  code?: 'PREVIA_DESATUALIZADA' | 'ERRO_VALIDACAO' | 'ERRO_BANCO' | 'PERMISSAO';
  message: string;
  preview?: FinanceiroDiffPreview;
  previewHash?: string;
  resultado?: {
    lote_id?: string;
    empenhos_insert?: number;
    empenhos_update?: number;
    empenhos_delete?: number;
    eventos_insert?: number;
    eventos_update?: number;
    eventos_delete?: number;
    liquidacoes_insert?: number;
    liquidacoes_update?: number;
    liquidacoes_delete?: number;
    alertas_fora_vigencia?: string[];
  };
}

async function montarPreviewFinanceiro(
  arquivoEmpenhos: File | null,
  arquivoExecucao: File | null,
  dataBaseExtrato: string
): Promise<{
  ok: true;
  preview: FinanceiroDiffPreview;
  previewHash: string;
  encodingDetectado: { empenhos?: 'utf-8' | 'latin1'; execucao?: 'utf-8' | 'latin1' };
  arquivosNomes: string[];
} | {
  ok: false;
  message: string;
}> {
  if (!arquivoEmpenhos && !arquivoExecucao) {
    return {
      ok: false,
      message: 'Envie ao menos o arquivo de Empenhos/Chaves SIGA ou o arquivo de Execução/Liquidações.',
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataBaseExtrato)) {
    return {
      ok: false,
      message: 'Informe uma Data-base do extrato SIAFE válida (AAAA-MM-DD).',
    };
  }

  const encodingDetectado: { empenhos?: 'utf-8' | 'latin1'; execucao?: 'utf-8' | 'latin1' } = {};
  const arquivosNomes: string[] = [];

  let parsedStep1: ParsedEmpenhosResult | null = null;
  let parsedStep2: ParsedExecucaoResult | null = null;

  if (arquivoEmpenhos && arquivoEmpenhos.size > 0) {
    const fileErr = validateUploadedFile(arquivoEmpenhos, ['.csv']);
    if (fileErr) return { ok: false, message: fileErr };

    const buf = new Uint8Array(await arquivoEmpenhos.arrayBuffer());
    const decoded = decodeBuffer(buf);
    encodingDetectado.empenhos = decoded.encoding;
    arquivosNomes.push(arquivoEmpenhos.name);

    const rows = parseDelimited(decoded.text, ';');
    parsedStep1 = parseSiafeEmpenhosRows(rows);

    // Se houver erro de cabeçalho, devolve imediatamente sem consultar o banco
    if (parsedStep1.erros.some((e) => e.linha === 1)) {
      const emptyPreview = computeFinanceiroDiff(
        parsedStep1,
        null,
        { contratos: [], empenhos: [] },
        dataBaseExtrato
      );
      return {
        ok: true,
        preview: emptyPreview,
        previewHash: computePreviewHash(emptyPreview.ops, {
          empenhos: [],
          eventos: [],
          liquidacoes: [],
        }),
        encodingDetectado,
        arquivosNomes,
      };
    }
  }

  if (arquivoExecucao && arquivoExecucao.size > 0) {
    const fileErr = validateUploadedFile(arquivoExecucao, ['.csv']);
    if (fileErr) return { ok: false, message: fileErr };

    const buf = new Uint8Array(await arquivoExecucao.arrayBuffer());
    const decoded = decodeBuffer(buf);
    encodingDetectado.execucao = decoded.encoding;
    arquivosNomes.push(arquivoExecucao.name);

    const rows = parseDelimited(decoded.text, ';');
    parsedStep2 = parseSiafeExecucaoRows(rows);

    if (parsedStep2.erros.some((e) => e.linha === 1)) {
      const emptyPreview = computeFinanceiroDiff(
        parsedStep1,
        parsedStep2,
        { contratos: [], empenhos: [] },
        dataBaseExtrato
      );
      return {
        ok: true,
        preview: emptyPreview,
        previewHash: computePreviewHash(emptyPreview.ops, {
          empenhos: [],
          eventos: [],
          liquidacoes: [],
        }),
        encodingDetectado,
        arquivosNomes,
      };
    }
  }

  // Monta Snapshot do Supabase
  const supabase = await createClient();
  const { data: rawContratos, error: contratosErr } = await supabase
    .from('contratos')
    .select(
      'id, chave_siga_contrato, processo_sei, contratada_cnpj, numero_contrato, status, data_vigencia_inicio_original, data_vigencia_fim_original, alteracoes_contratuais(id, procedimento, tipo, vigencia_termo_inicio, vigencia_termo_fim)'
    );

  if (contratosErr) {
    return {
      ok: false,
      message: `Erro ao consultar contratos no banco: ${traduzirErroPg(contratosErr)}`,
    };
  }

  const contratos = (rawContratos ?? []) as unknown as SnapshotContrato[];

  // Coleta contratos casados e NEs citadas para buscar empenhos em lotes de 200
  const contratosCasadosIds = new Set<string>();
  const nesParaBuscar = new Set<string>();

  if (parsedStep1) {
    for (const orig of parsedStep1.originais) {
      nesParaBuscar.add(orig.numero_nota_empenho);
      const m = matchContratoByChaveSiga(orig.chave_siga_norm, contratos);
      if (m.contrato) contratosCasadosIds.add(m.contrato.id);
    }
    for (const evt of parsedStep1.eventos) {
      nesParaBuscar.add(evt.numero_ne_original);
    }
  }
  if (parsedStep2) {
    for (const ne of parsedStep2.nesPresentes) {
      nesParaBuscar.add(ne);
    }
  }

  const empenhosMap = new Map<string, SnapshotEmpenho>();
  const selectEmpenho =
    '*, financeiro_empenhos_eventos(*), financeiro_liquidacoes(*), atas_consumo_empenhos(id)';

  const neList = Array.from(nesParaBuscar);
  for (let i = 0; i < neList.length; i += 200) {
    const chunk = neList.slice(i, i + 200);
    const { data: rowsEmp, error: empErr } = await supabase
      .from('financeiro_empenhos')
      .select(selectEmpenho)
      .in('numero_nota_empenho', chunk);
    if (empErr) {
      return { ok: false, message: `Erro ao buscar empenhos por NE: ${traduzirErroPg(empErr)}` };
    }
    for (const r of (rowsEmp ?? []) as unknown as SnapshotEmpenho[]) {
      empenhosMap.set(r.id, r);
    }
  }

  const contratoIdsList = Array.from(contratosCasadosIds);
  for (let i = 0; i < contratoIdsList.length; i += 200) {
    const chunk = contratoIdsList.slice(i, i + 200);
    const { data: rowsEmp, error: empErr } = await supabase
      .from('financeiro_empenhos')
      .select(selectEmpenho)
      .in('contrato_id', chunk);
    if (empErr) {
      return { ok: false, message: `Erro ao buscar empenhos por contrato: ${traduzirErroPg(empErr)}` };
    }
    for (const r of (rowsEmp ?? []) as unknown as SnapshotEmpenho[]) {
      empenhosMap.set(r.id, r);
    }
  }

  // Também busca empenhos cujos eventos aparecem no Step2 (quando NE da execução for NE de evento)
  if (parsedStep2 && parsedStep2.nesPresentes.length > 0) {
    for (let i = 0; i < neList.length; i += 200) {
      const chunk = neList.slice(i, i + 200);
      const { data: rowsEvt } = await supabase
        .from('financeiro_empenhos_eventos')
        .select('empenho_original_id')
        .in('numero_ne_evento', chunk);

      const empIds = Array.from(
        new Set(
          ((rowsEvt ?? []) as Array<{ empenho_original_id: string }>).map(
            (e) => e.empenho_original_id
          )
        )
      ).filter((id) => !empenhosMap.has(id));

      if (empIds.length > 0) {
        const { data: extraEmps } = await supabase
          .from('financeiro_empenhos')
          .select(selectEmpenho)
          .in('id', empIds);
        for (const r of (extraEmps ?? []) as unknown as SnapshotEmpenho[]) {
          empenhosMap.set(r.id, r);
        }
      }
    }
  }

  const snapshot: FinanceiroSnapshot = {
    contratos,
    empenhos: Array.from(empenhosMap.values()),
  };

  const preview = computeFinanceiroDiff(parsedStep1, parsedStep2, snapshot, dataBaseExtrato);
  const previewHash = computePreviewHash(preview.ops, {
    empenhos: preview.empenhos.deleteCandidates.map((d) => d.id),
    eventos: preview.eventos.deleteCandidates.map((d) => d.id),
    liquidacoes: preview.liquidacoes.deleteCandidates.map((d) => d.id),
  });

  return {
    ok: true,
    preview,
    previewHash,
    encodingDetectado,
    arquivosNomes,
  };
}

export async function previewExecucaoFinanceiraAction(
  formData: FormData
): Promise<PreviewFinanceiroResponse> {
  const { user, profile } = await getUserProfile();
  if (!user) {
    return { success: false, message: 'Não autenticado.' };
  }
  if (!profile || !['ADMIN', 'FINANCEIRO'].includes(profile.role)) {
    return {
      success: false,
      message: 'Permissão negada. Apenas Administradores ou equipe do Financeiro podem importar execução financeira.',
    };
  }

  const rawEmp = formData.get('arquivoEmpenhos');
  const rawExec = formData.get('arquivoExecucao');
  const dataBase = String(formData.get('dataBaseExtrato') || '').trim();

  const arquivoEmpenhos = rawEmp instanceof File && rawEmp.size > 0 ? rawEmp : null;
  const arquivoExecucao = rawExec instanceof File && rawExec.size > 0 ? rawExec : null;

  const result = await montarPreviewFinanceiro(arquivoEmpenhos, arquivoExecucao, dataBase);
  if (!result.ok) {
    return { success: false, message: result.message };
  }

  return {
    success: true,
    preview: result.preview,
    previewHash: result.previewHash,
    encodingDetectado: result.encodingDetectado,
  };
}

export async function commitExecucaoFinanceiraAction(
  formData: FormData
): Promise<CommitFinanceiroResponse> {
  const { user, profile } = await getUserProfile();
  if (!user) {
    return { success: false, code: 'PERMISSAO', message: 'Não autenticado.' };
  }
  if (!profile || !['ADMIN', 'FINANCEIRO'].includes(profile.role)) {
    return {
      success: false,
      code: 'PERMISSAO',
      message: 'Permissão negada. Apenas Administradores ou equipe do Financeiro podem gravar importação financeira.',
    };
  }

  const metaRaw = formData.get('meta');
  if (typeof metaRaw !== 'string') {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Metadados da confirmação ausentes.',
    };
  }

  let metaParsedJson: unknown;
  try {
    metaParsedJson = JSON.parse(metaRaw);
  } catch {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Metadados da confirmação em formato JSON inválido.',
    };
  }

  const metaValidation = commitFinanceiroSchema.safeParse(metaParsedJson);
  if (!metaValidation.success) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Parâmetros de confirmação inválidos.',
    };
  }
  const meta = metaValidation.data;

  const rawEmp = formData.get('arquivoEmpenhos');
  const rawExec = formData.get('arquivoExecucao');
  const arquivoEmpenhos = rawEmp instanceof File && rawEmp.size > 0 ? rawEmp : null;
  const arquivoExecucao = rawExec instanceof File && rawExec.size > 0 ? rawExec : null;

  const recalc = await montarPreviewFinanceiro(
    arquivoEmpenhos,
    arquivoExecucao,
    meta.dataBaseExtrato
  );
  if (!recalc.ok) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: recalc.message,
    };
  }

  if (recalc.previewHash !== meta.previewHash) {
    return {
      success: false,
      code: 'PREVIA_DESATUALIZADA',
      message: 'O estado do banco mudou desde a prévia. Revise a prévia atualizada antes de confirmar.',
      preview: recalc.preview,
      previewHash: recalc.previewHash,
    };
  }

  if (recalc.preview.erros.length > 0) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Existem erros bloqueantes nos arquivos. Corrija-os antes de gravar.',
      preview: recalc.preview,
      previewHash: recalc.previewHash,
    };
  }

  const validEmpDel = new Set(recalc.preview.empenhos.deleteCandidates.map((d) => d.id));
  const validEvtDel = new Set(recalc.preview.eventos.deleteCandidates.map((d) => d.id));
  const validLiqDel = new Set(recalc.preview.liquidacoes.deleteCandidates.map((d) => d.id));

  const allDeletesValid =
    meta.deleteIds.empenhos.every((id) => validEmpDel.has(id)) &&
    meta.deleteIds.eventos.every((id) => validEvtDel.has(id)) &&
    meta.deleteIds.liquidacoes.every((id) => validLiqDel.has(id));

  if (!allDeletesValid) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'IDs selecionados para exclusão não pertencem ao recorte da prévia atual.',
    };
  }

  const totalDeletes =
    meta.deleteIds.empenhos.length +
    meta.deleteIds.eventos.length +
    meta.deleteIds.liquidacoes.length;

  if (totalDeletes > 0 && !meta.confirmarExclusoes) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Confirme explicitamente a exclusão dos registros selecionados.',
    };
  }

  const { ops } = recalc.preview;
  const totalOps =
    ops.empenhos_insert.length +
    ops.empenhos_update.length +
    ops.eventos_upsert.length +
    ops.liquidacoes_insert.length +
    ops.liquidacoes_update.length +
    totalDeletes;

  if (totalOps === 0) {
    return {
      success: false,
      code: 'ERRO_VALIDACAO',
      message: 'Nenhuma alteração pendente para sincronizar.',
    };
  }

  const pPayload = {
    empenhos_insert: ops.empenhos_insert,
    empenhos_update: ops.empenhos_update,
    empenhos_delete: meta.deleteIds.empenhos,
    eventos_upsert: ops.eventos_upsert,
    eventos_delete: meta.deleteIds.eventos,
    liquidacoes_insert: ops.liquidacoes_insert,
    liquidacoes_update: ops.liquidacoes_update,
    liquidacoes_delete: meta.deleteIds.liquidacoes,
    lote: {
      arquivos: recalc.arquivosNomes,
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
  ).rpc('fn_importar_execucao_financeira', { p_payload: pPayload });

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
    message: 'Execução financeira sincronizada com sucesso!',
    resultado: (rpcData ?? {}) as CommitFinanceiroResponse['resultado'],
  };
}
