'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Edit2, AlertCircle, CheckCircle2, FileCheck2 } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { updateLiquidacaoAction, type FinanceiroActionResponse } from '@/actions/financeiro.actions';
import type { Database } from '@/lib/types/database.types';

type LiquidacaoRow = Database['public']['Tables']['financeiro_liquidacoes']['Row'];

interface EditarLiquidacaoDrawerProps {
  contratoId: string;
  liquidacao: LiquidacaoRow;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/20 transition-colors';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';

export function EditarLiquidacaoDrawer({
  contratoId,
  liquidacao,
}: EditarLiquidacaoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<FinanceiroActionResponse | null>(null);
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);
    formData.set('empenho_id', liquidacao.empenho_id);

    startTransition(async () => {
      const response = await updateLiquidacaoAction(liquidacao.id, contratoId, formData);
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
        className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold border border-slate-300 rounded-sm transition-colors cursor-pointer"
        title="Editar Liquidação"
      >
        <Edit2 className="w-3 h-3 text-[#1E3A5F]" />
        <span>Editar</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`Editar Liquidação ${liquidacao.numero_nota_liquidacao}`}
        subtitle={`Nota Fiscal ${liquidacao.numero_nota_fiscal} · Competência ${liquidacao.competencia_mes_ano}`}
        size="md"
      >
        <form
          key={liquidacao.id}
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
              1. Nota Fiscal e Ateste
            </h3>

            <div>
              <label className={LABEL_CLASS}>Processo SEI de Ateste *</label>
              <input
                type="text"
                name="processo_sei"
                required
                defaultValue={liquidacao.processo_sei}
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Número da NF *</label>
                <input
                  type="text"
                  name="numero_nota_fiscal"
                  required
                  defaultValue={liquidacao.numero_nota_fiscal}
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Emissão da NF *</label>
                <input
                  type="date"
                  name="data_emissao_nota_fiscal"
                  required
                  defaultValue={
                    liquidacao.data_emissao_nota_fiscal
                      ? liquidacao.data_emissao_nota_fiscal.split('T')[0]
                      : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Competência *</label>
                <input
                  type="text"
                  name="competencia_mes_ano"
                  required
                  defaultValue={liquidacao.competencia_mes_ano}
                  placeholder="MM/AAAA"
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Liquidação (NL) e Ordem Bancária (OB)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Número da NL (SIAFE) *</label>
                <input
                  type="text"
                  name="numero_nota_liquidacao"
                  required
                  defaultValue={liquidacao.numero_nota_liquidacao}
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data da NL *</label>
                <input
                  type="date"
                  name="data_emissao_nl"
                  required
                  defaultValue={
                    liquidacao.data_emissao_nl ? liquidacao.data_emissao_nl.split('T')[0] : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Valor Liquidado (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  name="valor_liquidado"
                  required
                  defaultValue={liquidacao.valor_liquidado}
                  className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Valor Pago (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  name="valor_pago"
                  defaultValue={liquidacao.valor_pago ?? 0}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Ordem Bancária (OB)</label>
                <input
                  type="text"
                  name="ordem_bancaria"
                  defaultValue={liquidacao.ordem_bancaria || ''}
                  placeholder="Ex: 2026OB00123"
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data Pagamento OB</label>
                <input
                  type="date"
                  name="data_pagamento_ob"
                  defaultValue={
                    liquidacao.data_pagamento_ob
                      ? liquidacao.data_pagamento_ob.split('T')[0]
                      : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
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
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>{isPending ? 'Salvando...' : 'Salvar Liquidação'}</span>
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
