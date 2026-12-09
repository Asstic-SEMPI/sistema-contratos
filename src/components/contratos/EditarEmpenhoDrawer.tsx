'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Edit2, DollarSign, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { updateEmpenhoAction, type FinanceiroActionResponse } from '@/actions/financeiro.actions';
import { formatCurrency } from '@/lib/utils';
import type { Database } from '@/lib/types/database.types';

type EmpenhoRow = Database['public']['Tables']['financeiro_empenhos']['Row'];
type AlteracaoRow = Database['public']['Tables']['alteracoes_contratuais']['Row'];

interface EditarEmpenhoDrawerProps {
  contratoId: string;
  empenho: EmpenhoRow;
  aditivos: AlteracaoRow[];
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/20 transition-colors';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';

export function EditarEmpenhoDrawer({
  contratoId,
  empenho,
  aditivos,
}: EditarEmpenhoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<FinanceiroActionResponse | null>(null);
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);

    startTransition(async () => {
      const response = await updateEmpenhoAction(empenho.id, contratoId, formData);
      setResult(response);
      if (response.success) {
        setTimeout(() => {
          setIsOpen(false);
          router.refresh();
        }, 1000);
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setResult(null);
          setIsOpen(true);
        }}
        className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold border border-slate-300 rounded-sm transition-colors cursor-pointer"
        title="Editar Nota de Empenho"
      >
        <Edit2 className="w-3 h-3 text-[#1E3A5F]" />
        <span>Editar</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`Editar Nota de Empenho ${empenho.numero_nota_empenho}`}
        subtitle={`Chave SIGA ${empenho.chave_siga} · Processo ${empenho.processo_sei}`}
        size="lg"
      >
        <form
          key={`${empenho.id}-${empenho.updated_at}`}
          onSubmit={handleSubmit}
          className="space-y-4 text-xs"
        >
          {result?.message && !result.success && (
            <div className="p-3.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-md flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <span className="font-semibold block">{result.message}</span>
                {result.errors && (
                  <ul className="list-disc list-inside mt-1 space-y-0.5">
                    {Object.entries(result.errors).map(([field, errs]) => (
                      <li key={field}>
                        <strong>{field}:</strong> {errs.join(', ')}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {result?.success && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-md flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span className="font-semibold">{result.message}</span>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Identificação do Empenho
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Número da NE *</label>
                <input
                  type="text"
                  name="numero_nota_empenho"
                  required
                  defaultValue={empenho.numero_nota_empenho}
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Chave SIGA NE *</label>
                <input
                  type="text"
                  name="chave_siga"
                  required
                  defaultValue={empenho.chave_siga}
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Processo SEI *</label>
                <input
                  type="text"
                  name="processo_sei"
                  required
                  defaultValue={empenho.processo_sei}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Tipo de Empenho *</label>
                <select
                  name="tipo_empenho"
                  required
                  defaultValue={empenho.tipo_empenho}
                  className={INPUT_CLASS}
                >
                  <option value="ORDINARIO">ORDINÁRIO (Pagamento Único)</option>
                  <option value="ESTIMATIVO">ESTIMATIVO (Serviços Contínuos)</option>
                  <option value="GLOBAL">GLOBAL (Parcelas Fixas)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Data de Emissão (SIAFE-Rio) *</label>
                <input
                  type="date"
                  name="data_emissao"
                  required
                  defaultValue={empenho.data_emissao ? empenho.data_emissao.split('T')[0] : ''}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data Referência Vigência *</label>
                <input
                  type="date"
                  name="data_referencia_vigencia"
                  required
                  defaultValue={
                    empenho.data_referencia_vigencia
                      ? empenho.data_referencia_vigencia.split('T')[0]
                      : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Vínculo com Termo Aditivo (Opcional)</label>
              <select
                name="alteracao_id"
                defaultValue={empenho.alteracao_id || ''}
                className={INPUT_CLASS}
              >
                <option value="">Contrato Inicial (Sem aditivo específico)</option>
                {aditivos.map((aditivo) => (
                  <option key={aditivo.id} value={aditivo.id}>
                    {aditivo.procedimento || aditivo.tipo} — SEI: {aditivo.processo_sei}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Dotação Orçamentária e Valor Inicial
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Prog. Trabalho *</label>
                <input
                  type="text"
                  name="programa_trabalho"
                  required
                  defaultValue={empenho.programa_trabalho}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Natureza Despesa *</label>
                <input
                  type="text"
                  name="natureza_despesa"
                  required
                  defaultValue={empenho.natureza_despesa}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Fonte Recurso *</label>
                <input
                  type="text"
                  name="fonte_recurso"
                  required
                  defaultValue={empenho.fonte_recurso}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Valor Empenhado Inicial (R$) *</label>
              <input
                type="number"
                step="0.01"
                name="valor_empenhado_inicial"
                required
                defaultValue={empenho.valor_empenhado_inicial}
                className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
              />
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1.5 text-[11px] text-slate-600">
              <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Info className="w-3.5 h-3.5 text-[#335C67]" />
                <span>Saldos Calculados Automaticamente</span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums pt-1">
                <div>
                  <span className="block text-[10px] text-slate-500">Reforços</span>
                  <strong className="text-emerald-700">
                    + {formatCurrency(empenho.valor_reforcado)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500">Anulações</span>
                  <strong className="text-rose-700">
                    - {formatCurrency(empenho.valor_anulado)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500">Total Empenhado</span>
                  <strong className="text-slate-900">
                    {formatCurrency(empenho.saldo_empenho_liquido)}
                  </strong>
                </div>
              </div>
              {(empenho.credor || empenho.unidade_orcamentaria || empenho.nota_reserva) && (
                <div className="pt-2 border-t border-slate-200 font-mono text-[10px] text-slate-500 space-y-0.5">
                  {empenho.unidade_orcamentaria && <div>UO: {empenho.unidade_orcamentaria}</div>}
                  {empenho.credor && <div>Credor SIAFE: {empenho.credor}</div>}
                  {empenho.nota_reserva && <div>Nota de Reserva: {empenho.nota_reserva}</div>}
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-md transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 bg-[#1E3A5F] hover:bg-[#142842] text-white text-xs font-semibold rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>{isPending ? 'Salvando...' : 'Salvar Empenho'}</span>
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
