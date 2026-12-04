'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Loader2,
  AlertTriangle,
  RefreshCw,
  FileCheck2,
  Trash2,
} from 'lucide-react';
import { FileDropzone } from './FileDropzone';
import { ValidationIssuesPanel } from './ValidationIssuesPanel';
import { DiffPreviewTable } from './DiffPreviewTable';
import {
  commitExecucaoFinanceiraAction,
  previewExecucaoFinanceiraAction,
  type CommitFinanceiroResponse,
} from '@/actions/importacao-financeira.actions';
import type { FinanceiroDiffPreview } from '@/lib/import/types';

export function ExecucaoFinanceiraWizard() {
  const router = useRouter();
  const [arquivoEmpenhos, setArquivoEmpenhos] = useState<File | null>(null);
  const [arquivoExecucao, setArquivoExecucao] = useState<File | null>(null);
  const [dataBaseExtrato, setDataBaseExtrato] = useState<string>(() =>
    new Date().toISOString().split('T')[0]
  );

  const [preview, setPreview] = useState<FinanceiroDiffPreview | null>(null);
  const [previewHash, setPreviewHash] = useState<string | null>(null);
  const [encodingInfo, setEncodingInfo] = useState<{
    empenhos?: string;
    execucao?: string;
  } | null>(null);

  const [selectedDeletes, setSelectedDeletes] = useState<{
    empenhos: Set<string>;
    eventos: Set<string>;
    liquidacoes: Set<string>;
  }>({
    empenhos: new Set(),
    eventos: new Set(),
    liquidacoes: new Set(),
  });
  const [confirmarExclusoes, setConfirmarExclusoes] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<CommitFinanceiroResponse | null>(null);

  const [isPreviewPending, startPreview] = useTransition();
  const [isCommitPending, startCommit] = useTransition();

  const totalSelectedDeletes =
    selectedDeletes.empenhos.size +
    selectedDeletes.eventos.size +
    selectedDeletes.liquidacoes.size;

  const totalOps = preview
    ? preview.ops.empenhos_insert.length +
      preview.ops.empenhos_update.length +
      preview.ops.eventos_upsert.length +
      preview.ops.liquidacoes_insert.length +
      preview.ops.liquidacoes_update.length +
      totalSelectedDeletes
    : 0;

  const handleToggleDelete = (
    tipo: 'empenhos' | 'eventos' | 'liquidacoes',
    id: string
  ) => {
    setSelectedDeletes((prev) => {
      const nextSet = new Set(prev[tipo]);
      if (nextSet.has(id)) nextSet.delete(id);
      else nextSet.add(id);
      return { ...prev, [tipo]: nextSet };
    });
    setConfirmarExclusoes(false);
  };

  const handleToggleAllDeletes = (
    tipo: 'empenhos' | 'eventos' | 'liquidacoes',
    ids: string[]
  ) => {
    setSelectedDeletes((prev) => {
      const allSelected = ids.length > 0 && ids.every((id) => prev[tipo].has(id));
      const nextSet = allSelected ? new Set<string>() : new Set<string>(ids);
      return { ...prev, [tipo]: nextSet };
    });
    setConfirmarExclusoes(false);
  };

  const handleGeneratePreview = () => {
    setErrorMessage(null);
    setCommitResult(null);
    setSelectedDeletes({
      empenhos: new Set(),
      eventos: new Set(),
      liquidacoes: new Set(),
    });
    setConfirmarExclusoes(false);

    const fd = new FormData();
    if (arquivoEmpenhos) fd.set('arquivoEmpenhos', arquivoEmpenhos);
    if (arquivoExecucao) fd.set('arquivoExecucao', arquivoExecucao);
    fd.set('dataBaseExtrato', dataBaseExtrato);

    startPreview(async () => {
      const res = await previewExecucaoFinanceiraAction(fd);
      if (!res.success || !res.preview || !res.previewHash) {
        setPreview(null);
        setPreviewHash(null);
        setErrorMessage(res.message || 'Falha ao gerar prévia da execução financeira.');
        return;
      }
      setPreview(res.preview);
      setPreviewHash(res.previewHash);
      setEncodingInfo(res.encodingDetectado ?? null);
    });
  };

  const handleCommit = () => {
    if (!preview || !previewHash) return;
    setErrorMessage(null);

    const fd = new FormData();
    if (arquivoEmpenhos) fd.set('arquivoEmpenhos', arquivoEmpenhos);
    if (arquivoExecucao) fd.set('arquivoExecucao', arquivoExecucao);
    fd.set(
      'meta',
      JSON.stringify({
        previewHash,
        dataBaseExtrato,
        deleteIds: {
          empenhos: Array.from(selectedDeletes.empenhos),
          eventos: Array.from(selectedDeletes.eventos),
          liquidacoes: Array.from(selectedDeletes.liquidacoes),
        },
        confirmarExclusoes,
      })
    );

    startCommit(async () => {
      const res = await commitExecucaoFinanceiraAction(fd);
      if (!res.success) {
        if (res.code === 'PREVIA_DESATUALIZADA' && res.preview && res.previewHash) {
          setPreview(res.preview);
          setPreviewHash(res.previewHash);
          setSelectedDeletes({
            empenhos: new Set(),
            eventos: new Set(),
            liquidacoes: new Set(),
          });
          setConfirmarExclusoes(false);
        }
        setErrorMessage(res.message);
        return;
      }

      setCommitResult(res);
      setPreview(null);
      setPreviewHash(null);
      router.refresh();
    });
  };

  const canCommit =
    Boolean(preview && previewHash) &&
    (preview?.erros.length ?? 0) === 0 &&
    totalOps > 0 &&
    (totalSelectedDeletes === 0 || confirmarExclusoes) &&
    !isCommitPending;

  return (
    <div className="space-y-5">
      {/* Formulário de Upload em 2 Passos */}
      <div className="bg-white border border-[#E2E8F0] rounded-sm p-5 space-y-5">
        <div className="border-b border-[#E2E8F0] pb-3">
          <h2 className="text-base font-serif font-bold text-slate-900">
            Sincronização SIAFE-Rio em 2 Passos (Dry-Run Obrigatório)
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Envie os arquivos CSV (separador <code className="font-mono">;</code>, encoding UTF-8 ou Latin-1).
            A associação é feita automaticamente quando a Chave SIGA do contrato estiver contida na Chave SIGA do registro.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <FileDropzone
            label="Passo 1 — Empenhos / Chaves SIGA (.csv)"
            helperText="14 colunas SIAFE: Unidade Orçamentária, Chave SIGA, Data Emissão, Nota de Empenho..."
            accept=".csv"
            file={arquivoEmpenhos}
            onFileChange={(f) => {
              setArquivoEmpenhos(f);
              setPreview(null);
              setPreviewHash(null);
              setCommitResult(null);
            }}
            requiredBadge="Passo 1"
          />

          <FileDropzone
            label="Passo 2 — Execução / Liquidações e OBs (.csv)"
            helperText="7 colunas SIAFE: Nota de Empenho, Credor, Nota de Liquidação, Ordem Bancária..."
            accept=".csv"
            file={arquivoExecucao}
            onFileChange={(f) => {
              setArquivoExecucao(f);
              setPreview(null);
              setPreviewHash(null);
              setCommitResult(null);
            }}
            requiredBadge="Passo 2 · Opcional"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-[#F8FAFC] border border-[#E2E8F0] p-4 rounded-sm">
          <div className="space-y-1">
            <label
              htmlFor="dataBaseExtrato"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Data-base do extrato SIAFE
            </label>
            <input
              id="dataBaseExtrato"
              type="date"
              value={dataBaseExtrato}
              onChange={(e) => {
                setDataBaseExtrato(e.target.value);
                setPreview(null);
                setPreviewHash(null);
              }}
              className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-sm text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-sempi-plum"
            />
          </div>
          <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Usada como data provisória da NL e competência (<code className="font-mono">MM/AAAA</code>) nas liquidações novas,
              que serão marcadas como <span className="font-mono font-semibold text-amber-800">NF a informar</span>.
            </p>
            <button
              type="button"
              onClick={handleGeneratePreview}
              disabled={(!arquivoEmpenhos && !arquivoExecucao) || isPreviewPending}
              className="px-4 py-2 bg-[#335C67] hover:bg-[#274851] disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer"
            >
              {isPreviewPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>Validar e gerar prévia (dry-run)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Erro Geral */}
      {errorMessage && (
        <div className="border border-red-300 bg-red-50 text-red-900 p-4 rounded-sm flex items-start gap-3 text-xs">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold uppercase tracking-wide">Falha na operação</div>
            <div className="mt-0.5">{errorMessage}</div>
          </div>
        </div>
      )}

      {/* Sucesso após Commit */}
      {commitResult?.success && (
        <div className="border border-emerald-300 bg-emerald-50 text-emerald-950 p-5 rounded-sm space-y-3">
          <div className="flex items-center gap-2 text-sm font-serif font-bold text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            <span>{commitResult.message}</span>
          </div>
          {commitResult.resultado && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs font-mono tabular-nums">
              <div className="bg-white border border-emerald-200 p-2 rounded-sm">
                Empenhos: +{commitResult.resultado.empenhos_insert ?? 0} / ~
                {commitResult.resultado.empenhos_update ?? 0} / -
                {commitResult.resultado.empenhos_delete ?? 0}
              </div>
              <div className="bg-white border border-emerald-200 p-2 rounded-sm">
                Eventos: +{commitResult.resultado.eventos_insert ?? 0} / ~
                {commitResult.resultado.eventos_update ?? 0} / -
                {commitResult.resultado.eventos_delete ?? 0}
              </div>
              <div className="bg-white border border-emerald-200 p-2 rounded-sm">
                Liquidações: +{commitResult.resultado.liquidacoes_insert ?? 0} / ~
                {commitResult.resultado.liquidacoes_update ?? 0} / -
                {commitResult.resultado.liquidacoes_delete ?? 0}
              </div>
              <div className="bg-white border border-emerald-200 p-2 rounded-sm col-span-2 truncate">
                Lote: {commitResult.resultado.lote_id || '—'}
              </div>
            </div>
          )}
          {commitResult.resultado?.alertas_fora_vigencia &&
            commitResult.resultado.alertas_fora_vigencia.length > 0 && (
              <div className="bg-red-50 border border-red-200 text-red-900 p-3 rounded-sm text-xs">
                <span className="font-bold uppercase">
                  Alerta de vigência detectado pela trigger:
                </span>{' '}
                NEs fora de janela contratual:{' '}
                <span className="font-mono font-bold">
                  {commitResult.resultado.alertas_fora_vigencia.join(', ')}
                </span>
              </div>
            )}
        </div>
      )}

      {/* Prévia */}
      {preview && (
        <div className="space-y-4">
          {/* Resumo Numérico */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Empenhos</div>
              <div className="text-xs font-mono tabular-nums font-bold mt-1 text-slate-900">
                +{preview.resumo.empenhosInsert} / ~{preview.resumo.empenhosUpdate} /{' '}
                <span className="text-red-700">?{preview.resumo.empenhosDeleteCandidatos}</span>
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Eventos</div>
              <div className="text-xs font-mono tabular-nums font-bold mt-1 text-slate-900">
                +{preview.resumo.eventosInsert} / ~{preview.resumo.eventosUpdate} /{' '}
                <span className="text-red-700">?{preview.resumo.eventosDeleteCandidatos}</span>
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Liquidações</div>
              <div className="text-xs font-mono tabular-nums font-bold mt-1 text-slate-900">
                +{preview.resumo.liquidacoesInsert} / ~{preview.resumo.liquidacoesUpdate} /{' '}
                <span className="text-red-700">?{preview.resumo.liquidacoesDeleteCandidatos}</span>
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Ignorados</div>
              <div className="text-xs font-mono tabular-nums font-bold mt-1 text-slate-700">
                {preview.resumo.ignorados}
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">
                Fora Vigência (Prev.)
              </div>
              <div
                className={`text-xs font-mono tabular-nums font-bold mt-1 ${
                  preview.resumo.alertasForaVigenciaPrevistos > 0
                    ? 'text-red-700'
                    : 'text-emerald-800'
                }`}
              >
                {preview.resumo.alertasForaVigenciaPrevistos}
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Encoding</div>
              <div className="text-[11px] font-mono mt-1 text-slate-700 truncate">
                {[encodingInfo?.empenhos, encodingInfo?.execucao].filter(Boolean).join(' · ') || '—'}
              </div>
            </div>
          </div>

          <ValidationIssuesPanel erros={preview.erros} avisos={preview.avisos} />

          <DiffPreviewTable
            preview={preview}
            selectedDeletes={selectedDeletes}
            onToggleDelete={handleToggleDelete}
            onToggleAllDeletes={handleToggleAllDeletes}
          />

          {/* Barra de Confirmação */}
          <div className="bg-white border border-[#E2E8F0] p-4 rounded-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              {totalSelectedDeletes > 0 ? (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmarExclusoes}
                    onChange={(e) => setConfirmarExclusoes(e.target.checked)}
                    className="rounded-sm border-red-400 text-red-700"
                  />
                  <Trash2 className="w-4 h-4 text-red-700" />
                  <span>
                    Confirmo a exclusão definitiva de {totalSelectedDeletes} registro(s) selecionado(s)
                  </span>
                </label>
              ) : (
                <div className="text-xs text-slate-600">
                  Revise as operações acima antes de gravar no banco de dados.
                </div>
              )}
              {previewHash && (
                <div className="text-[10px] font-mono text-slate-400">
                  Hash da prévia: {previewHash.slice(0, 16)}…
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleCommit}
              disabled={!canCommit}
              className="px-5 py-2.5 bg-sempi-plum hover:bg-sempi-plum-hover disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              {isCommitPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileCheck2 className="w-4 h-4" />
              )}
              <span>Confirmar sincronização ({totalOps} operações)</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
