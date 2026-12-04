'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Download,
  Loader2,
  RefreshCw,
  FileCheck2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { FileDropzone } from './FileDropzone';
import { ValidationIssuesPanel } from './ValidationIssuesPanel';
import { CodeBadge } from '@/components/ui-ledger/CodeBadge';
import { MoneyCell } from '@/components/ui-ledger/MoneyCell';
import {
  commitCargaContratosAction,
  previewCargaContratosAction,
  type CommitContratosResponse,
} from '@/actions/importacao-contratos.actions';
import type { ContratosDiffPreview } from '@/lib/import/types';

const MODELO_HEADERS = [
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
];

export function CargaContratosWizard() {
  const router = useRouter();
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [preview, setPreview] = useState<ContratosDiffPreview | null>(null);
  const [previewHash, setPreviewHash] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<CommitContratosResponse | null>(null);

  const [isPreviewPending, startPreview] = useTransition();
  const [isCommitPending, startCommit] = useTransition();

  const handleDownloadModelo = () => {
    const rowFormal = [
      'CONTRATO_FORMAL',
      '099/2026',
      'SEI-150001/000999/2026',
      'SIGA-SEMPI-2026-099',
      '12.345.678/0001-90',
      'EMPRESA EXEMPLO LTDA',
      'Prestação de serviços continuados de apoio operacional',
      '120000,00',
      '2026-01-10',
      '2026-01-15',
      '2027-01-14',
      'CONTINUO',
      'PREGAO_ELETRONICO',
      'NÃO',
      'VIGENTE',
      'Carga inicial de contrato formal',
    ];
    const rowArt95 = [
      'NOTA_EMPENHO_FORCA_CONTRATO',
      '',
      'SEI-150001/001000/2026',
      'SIGA-SEMPI-2026-100',
      '98.765.432/0001-10',
      'FORNECEDOR ART 95 SA',
      'Aquisição imediata de equipamentos de informática (Art. 95)',
      '35000,00',
      '2026-02-01',
      '2026-02-05',
      '2026-03-07',
      'ESCOPO',
      'DISPENSA_LICITACAO',
      'NÃO',
      'VIGENTE',
      'Substituição por Nota de Empenho',
    ];

    const csv = [
      MODELO_HEADERS.join(';'),
      rowFormal.join(';'),
      rowArt95.join(';'),
    ].join('\r\n');

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_carga_contratos_sempi.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGeneratePreview = () => {
    if (!arquivo) return;
    setErrorMessage(null);
    setCommitResult(null);

    const fd = new FormData();
    fd.set('arquivo', arquivo);

    startPreview(async () => {
      const res = await previewCargaContratosAction(fd);
      if (!res.success || !res.preview || !res.previewHash) {
        setPreview(null);
        setPreviewHash(null);
        setErrorMessage(res.message || 'Falha ao validar planilha.');
        return;
      }
      setPreview(res.preview);
      setPreviewHash(res.previewHash);
    });
  };

  const handleCommit = () => {
    if (!arquivo || !preview || !previewHash) return;
    setErrorMessage(null);

    const fd = new FormData();
    fd.set('arquivo', arquivo);
    fd.set('meta', JSON.stringify({ previewHash }));

    startCommit(async () => {
      const res = await commitCargaContratosAction(fd);
      if (!res.success) {
        if (res.code === 'PREVIA_DESATUALIZADA' && res.preview && res.previewHash) {
          setPreview(res.preview);
          setPreviewHash(res.previewHash);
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

  const totalOps = preview ? preview.inserts.length + preview.updates.length : 0;
  const canCommit =
    Boolean(preview && previewHash) &&
    (preview?.erros.length ?? 0) === 0 &&
    totalOps > 0 &&
    !isCommitPending;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E8F0] rounded-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
          <div>
            <h2 className="text-base font-serif font-bold text-slate-900">
              Carga Inicial e Atualização em Lote de Contratos (.csv / .xlsx)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Identificação pela <code className="font-mono">Chave SIGA</code> normalizada. Respeita as regras do Art. 95 (Lei nº 14.133/2021) e nunca exclui contratos existentes.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadModelo}
            className="px-3 py-2 border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white text-slate-800 text-xs font-semibold rounded-sm flex items-center gap-2 shrink-0 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#335C67]" />
            <span>Baixar modelo CSV</span>
          </button>
        </div>

        <FileDropzone
          label="Planilha de Contratos e Instrumentos Art. 95"
          helperText="Formatos aceitos: .csv (separador ; ou ,) ou .xlsx"
          accept=".csv,.xlsx"
          file={arquivo}
          onFileChange={(f) => {
            setArquivo(f);
            setPreview(null);
            setPreviewHash(null);
            setCommitResult(null);
          }}
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleGeneratePreview}
            disabled={!arquivo || isPreviewPending}
            className="px-4 py-2 bg-[#335C67] hover:bg-[#274851] disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 transition-colors cursor-pointer"
          >
            {isPreviewPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Validar planilha e gerar prévia</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="border border-red-300 bg-red-50 text-red-900 p-4 rounded-sm flex items-start gap-3 text-xs">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>{errorMessage}</div>
        </div>
      )}

      {commitResult?.success && (
        <div className="border border-emerald-300 bg-emerald-50 text-emerald-950 p-5 rounded-sm space-y-2">
          <div className="flex items-center gap-2 text-sm font-serif font-bold text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            <span>{commitResult.message}</span>
          </div>
          <div className="text-xs font-mono tabular-nums">
            Inseridos: {commitResult.resultado?.contratos_insert ?? 0} · Atualizados:{' '}
            {commitResult.resultado?.contratos_update ?? 0} · Lote:{' '}
            {commitResult.resultado?.lote_id || '—'}
          </div>
        </div>
      )}

      {preview && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Linhas Lidas</div>
              <div className="text-sm font-mono tabular-nums font-bold mt-1">
                {preview.resumo.totalLinhas}
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">Novos (INSERT)</div>
              <div className="text-sm font-mono tabular-nums font-bold mt-1 text-emerald-800">
                {preview.resumo.inserts}
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">
                Atualizações (UPDATE)
              </div>
              <div className="text-sm font-mono tabular-nums font-bold mt-1 text-amber-800">
                {preview.resumo.updates}
              </div>
            </div>
            <div className="bg-white border border-[#E2E8F0] p-3 rounded-sm">
              <div className="text-[10px] font-mono uppercase text-slate-500">
                Ausentes na Planilha
              </div>
              <div className="text-sm font-mono tabular-nums font-bold mt-1 text-slate-600">
                {preview.resumo.ausentes} (mantidos)
              </div>
            </div>
          </div>

          <ValidationIssuesPanel erros={preview.erros} avisos={preview.avisos} />

          <div className="bg-white border border-[#E2E8F0] rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-mono uppercase text-slate-500">
                  <th className="py-2.5 px-3">Operação</th>
                  <th className="py-2.5 px-3">Chave SIGA</th>
                  <th className="py-2.5 px-3">Instrumento</th>
                  <th className="py-2.5 px-3">Processo SEI</th>
                  <th className="py-2.5 px-3 text-right">Valor Inicial</th>
                  <th className="py-2.5 px-3">Alterações / Contratada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {totalOps === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500 font-mono">
                      Nenhum contrato novo ou alterado encontrado na planilha.
                    </td>
                  </tr>
                )}
                {preview.inserts.map((ins) => (
                  <tr key={`c-ins-${ins.chave_siga_contrato}`} className="hover:bg-[#F8FAFC]/50">
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm">
                        INSERT
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <CodeBadge value={ins.chave_siga_contrato} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      {ins.numero_contrato || 'Art. 95 (Empenho)'}
                    </td>
                    <td className="py-2.5 px-3">
                      <CodeBadge value={ins.processo_sei} />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <MoneyCell value={ins.valor_inicial} size="sm" />
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{ins.contratada_razao_social}</td>
                  </tr>
                ))}
                {preview.updates.map((upd) => (
                  <tr key={`c-upd-${upd.id}`} className="hover:bg-[#F8FAFC]/50">
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                        UPDATE
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <CodeBadge value={upd.chave_siga_contrato} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      {upd.numero_contrato || 'Art. 95 (Empenho)'}
                    </td>
                    <td className="py-2.5 px-3">
                      <CodeBadge value={upd.processo_sei} />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <MoneyCell value={upd.valor_inicial} size="sm" />
                    </td>
                    <td className="py-2.5 px-3 space-y-0.5">
                      {upd.changes.map((ch, idx) => (
                        <div key={idx} className="text-[11px] font-mono text-slate-600">
                          <span className="font-semibold text-slate-800">{ch.campo}:</span>{' '}
                          <span className="line-through text-red-700">{String(ch.antes ?? '—')}</span>{' '}
                          → <span className="text-emerald-800 font-semibold">{String(ch.depois ?? '—')}</span>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview.ausentesNoArquivo.length > 0 && (
            <details className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-sm p-3 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-700">
                Contratos existentes que não constam na planilha ({preview.ausentesNoArquivo.length} — não serão excluídos)
              </summary>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {preview.ausentesNoArquivo.slice(0, 30).map((c) => (
                  <div
                    key={c.id}
                    className="bg-white border border-[#E2E8F0] px-2.5 py-1.5 rounded-sm font-mono text-[11px] truncate"
                  >
                    {c.numero_contrato || 'Art. 95'} · {c.chave_siga_contrato}
                  </div>
                ))}
              </div>
            </details>
          )}

          <div className="bg-white border border-[#E2E8F0] p-4 rounded-sm flex items-center justify-between gap-4">
            <div className="text-xs text-slate-600">
              A atualização preserva os aditivos/apostilamentos e recalcula automaticamente os totais do contrato.
            </div>
            <button
              type="button"
              onClick={handleCommit}
              disabled={!canCommit}
              className="px-5 py-2.5 bg-sempi-plum hover:bg-sempi-plum-hover disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 shrink-0 transition-colors cursor-pointer"
            >
              {isCommitPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileCheck2 className="w-4 h-4" />
              )}
              <span>Confirmar carga ({totalOps} contratos)</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
