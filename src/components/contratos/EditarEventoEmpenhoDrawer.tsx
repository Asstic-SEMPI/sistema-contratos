'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Edit2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { updateEventoEmpenhoAction, type FinanceiroActionResponse } from '@/actions/financeiro.actions';
import type { Database } from '@/lib/types/database.types';

type EventoRow = Database['public']['Tables']['financeiro_empenhos_eventos']['Row'];

interface EditarEventoEmpenhoDrawerProps {
  contratoId: string;
  evento: EventoRow;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/20 transition-colors';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';

export function EditarEventoEmpenhoDrawer({
  contratoId,
  evento,
}: EditarEventoEmpenhoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<FinanceiroActionResponse | null>(null);
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);
    formData.set('empenho_original_id', evento.empenho_original_id);

    startTransition(async () => {
      const response = await updateEventoEmpenhoAction(evento.id, contratoId, formData);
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
        title="Editar Evento Contábil"
      >
        <Edit2 className="w-3 h-3 text-[#1E3A5F]" />
        <span>Editar</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`Editar Evento ${evento.numero_ne_evento}`}
        subtitle={`Processo ${evento.processo_sei} · Reforço / Anulação`}
        size="md"
      >
        <form
          key={evento.id}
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
            <div>
              <label className={LABEL_CLASS}>Tipo de Evento Contábil *</label>
              <select
                name="tipo_evento"
                required
                defaultValue={evento.tipo_evento}
                className={INPUT_CLASS}
              >
                <option value="REFORCO">REFORÇO (Acréscimo de Dotação/Empenho)</option>
                <option value="ANULACAO_PARCIAL">ANULAÇÃO PARCIAL (Redução do Saldo)</option>
                <option value="ANULACAO_TOTAL">ANULAÇÃO TOTAL</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Número NE do Evento *</label>
                <input
                  type="text"
                  name="numero_ne_evento"
                  required
                  defaultValue={evento.numero_ne_evento}
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Chave SIGA Evento</label>
                <input
                  type="text"
                  name="chave_siga"
                  defaultValue={evento.chave_siga || ''}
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
                  defaultValue={evento.processo_sei}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data do Evento (SIAFE) *</label>
                <input
                  type="date"
                  name="data_evento"
                  required
                  defaultValue={evento.data_evento ? evento.data_evento.split('T')[0] : ''}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Valor do Evento (R$) *</label>
              <input
                type="number"
                step="0.01"
                name="valor_evento"
                required
                defaultValue={evento.valor_evento}
                className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
              />
            </div>

            <div>
              <label className={LABEL_CLASS}>Justificativa / Motivo Formal *</label>
              <textarea
                name="motivo"
                required
                rows={3}
                defaultValue={evento.motivo}
                className={INPUT_CLASS}
              />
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
              className="px-4 py-2 bg-[#1E3A5F] hover:bg-[#142842] text-white text-xs font-semibold rounded-md disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isPending ? 'Salvando...' : 'Salvar Evento'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
