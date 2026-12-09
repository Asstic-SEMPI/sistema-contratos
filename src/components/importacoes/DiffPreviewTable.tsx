'use client';

import React, { useState } from 'react';
import { CodeBadge } from '@/components/ui-ledger/CodeBadge';
import { MoneyCell } from '@/components/ui-ledger/MoneyCell';
import { formatDate } from '@/lib/utils';
import type { FinanceiroDiffPreview } from '@/lib/import/types';

interface DiffPreviewTableProps {
  preview: FinanceiroDiffPreview;
  selectedDeletes: {
    empenhos: Set<string>;
    eventos: Set<string>;
    liquidacoes: Set<string>;
  };
  onToggleDelete: (tipo: 'empenhos' | 'eventos' | 'liquidacoes', id: string) => void;
  onToggleAllDeletes: (tipo: 'empenhos' | 'eventos' | 'liquidacoes', ids: string[]) => void;
}

type EntityTab = 'empenhos' | 'eventos' | 'liquidacoes' | 'ignorados';

export function DiffPreviewTable({
  preview,
  selectedDeletes,
  onToggleDelete,
  onToggleAllDeletes,
}: DiffPreviewTableProps) {
  const [activeTab, setActiveTab] = useState<EntityTab>('empenhos');

  const empTotal =
    preview.empenhos.inserts.length +
    preview.empenhos.updates.length +
    preview.empenhos.deleteCandidates.length;
  const evtTotal =
    preview.eventos.inserts.length +
    preview.eventos.updates.length +
    preview.eventos.deleteCandidates.length;
  const liqTotal =
    preview.liquidacoes.inserts.length +
    preview.liquidacoes.updates.length +
    preview.liquidacoes.deleteCandidates.length;
  const ignTotal = preview.ignorados.length;

  const tabs: Array<{ id: EntityTab; label: string; count: number }> = [
    { id: 'empenhos', label: 'Empenhos', count: empTotal },
    { id: 'eventos', label: 'Eventos (Reforço/Anulação)', count: evtTotal },
    { id: 'liquidacoes', label: 'Liquidações / OBs', count: liqTotal },
    { id: 'ignorados', label: 'Ignorados', count: ignTotal },
  ];

  const renderClassificacaoBadge = (texto?: string) => {
    if (!texto) return '—';
    const isAlert = texto.includes('ALERTA_FORA_DE_VIGENCIA');
    return (
      <span
        className={`inline-block px-2 py-0.5 text-[10px] font-mono rounded-sm border ${
          isAlert
            ? 'bg-red-50 text-red-800 border-red-200 font-bold'
            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
        }`}
      >
        {texto}
      </span>
    );
  };

  return (
    <div className="border border-[#E2E8F0] bg-white rounded-sm">
      {/* Tabs */}
      <div className="flex flex-wrap border-b border-[#E2E8F0] bg-[#F8FAFC]">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-medium border-r border-[#E2E8F0] flex items-center gap-2 transition-colors ${
              activeTab === tab.id
                ? 'bg-white text-sempi-plum font-semibold border-b-2 border-b-sempi-plum'
                : 'text-slate-600 hover:bg-white/60'
            }`}
          >
            <span>{tab.label}</span>
            <span className="px-1.5 py-0.5 text-[10px] font-mono tabular-nums bg-slate-100 border border-[#E2E8F0] rounded-sm text-slate-700">
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Conteúdo */}
      <div className="overflow-x-auto">
        {activeTab === 'empenhos' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[10px] font-mono uppercase text-slate-500">
                <th className="py-2.5 px-3">Operação</th>
                <th className="py-2.5 px-3">Nota de Empenho</th>
                <th className="py-2.5 px-3">Chave SIGA</th>
                <th className="py-2.5 px-3">Emissão</th>
                <th className="py-2.5 px-3 text-right">Valor Inicial</th>
                <th className="py-2.5 px-3">Classificação / Alterações / Impacto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {empTotal === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500 font-mono">
                    Nenhuma alteração detectada para Notas de Empenho.
                  </td>
                </tr>
              )}
              {preview.empenhos.inserts.map((ins) => (
                <tr key={`ins-${ins.numero_nota_empenho}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm">
                      INSERT
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.numero_nota_empenho} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.chave_siga} />
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                    {formatDate(ins.data_emissao)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={ins.valor_empenhado_inicial} size="sm" />
                  </td>
                  <td className="py-2.5 px-3">{renderClassificacaoBadge(ins.classificacao_prevista)}</td>
                </tr>
              ))}
              {preview.empenhos.updates.map((upd) => (
                <tr key={`upd-${upd.id}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                      UPDATE
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.numero_nota_empenho} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.chave_siga} />
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                    {formatDate(upd.data_emissao)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={upd.valor_empenhado_inicial} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 space-y-1">
                    {renderClassificacaoBadge(upd.classificacao_prevista)}
                    <div className="space-y-0.5 pt-1">
                      {upd.changes.map((ch, idx) => (
                        <div key={idx} className="text-[11px] font-mono text-slate-600">
                          <span className="font-semibold text-slate-800">{ch.campo}:</span>{' '}
                          <span className="line-through text-red-700">{String(ch.antes ?? '—')}</span>{' '}
                          → <span className="text-emerald-800 font-semibold">{String(ch.depois ?? '—')}</span>
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              {preview.empenhos.deleteCandidates.length > 0 && (
                <tr className="bg-red-50/40">
                  <td colSpan={6} className="py-2 px-3 border-b border-red-200">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          preview.empenhos.deleteCandidates.length > 0 &&
                          preview.empenhos.deleteCandidates.every((d) =>
                            selectedDeletes.empenhos.has(d.id)
                          )
                        }
                        onChange={() =>
                          onToggleAllDeletes(
                            'empenhos',
                            preview.empenhos.deleteCandidates.map((d) => d.id)
                          )
                        }
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span>
                        Selecionar todos os candidatos a exclusão de Empenho (
                        {preview.empenhos.deleteCandidates.length})
                      </span>
                    </label>
                  </td>
                </tr>
              )}
              {preview.empenhos.deleteCandidates.map((del) => (
                <tr key={`del-${del.id}`} className="bg-red-50/20 hover:bg-red-50/40">
                  <td className="py-2.5 px-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedDeletes.empenhos.has(del.id)}
                        onChange={() => onToggleDelete('empenhos', del.id)}
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-red-50 text-red-800 border border-red-200 rounded-sm">
                        DELETE
                      </span>
                    </label>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.numero_nota_empenho} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.chave_siga} />
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                    {formatDate(del.data_emissao)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={del.valor_empenhado_inicial} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-[11px] font-mono text-red-800">
                    Impacto: apaga {del.liquidacoesCount} liquidação(ões), {del.eventosCount} evento(s)
                    {del.temConsumoAta ? '; recalcula saldo de Ata' : ''}.
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeTab === 'eventos' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[10px] font-mono uppercase text-slate-500">
                <th className="py-2.5 px-3">Operação</th>
                <th className="py-2.5 px-3">NE Evento</th>
                <th className="py-2.5 px-3">NE Original</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Data</th>
                <th className="py-2.5 px-3 text-right">Valor</th>
                <th className="py-2.5 px-3">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {evtTotal === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500 font-mono">
                    Nenhum evento de reforço ou anulação detectado.
                  </td>
                </tr>
              )}
              {preview.eventos.inserts.map((ins) => (
                <tr key={`evt-ins-${ins.numero_ne_evento}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm">
                      INSERT
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.numero_ne_evento} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.numero_ne_original} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{ins.tipo_evento}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{formatDate(ins.data_evento)}</td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={ins.valor_evento} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{ins.motivo}</td>
                </tr>
              ))}
              {preview.eventos.updates.map((upd) => (
                <tr key={`evt-upd-${upd.id}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                      UPDATE
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.numero_ne_evento} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.numero_ne_original} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{upd.tipo_evento}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{formatDate(upd.data_evento)}</td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={upd.valor_evento} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 space-y-0.5">
                    {(upd.changes || []).map((ch, idx) => (
                      <div key={idx} className="text-[11px] font-mono text-slate-600">
                        <span className="font-semibold text-slate-800">{ch.campo}:</span>{' '}
                        <span className="line-through text-red-700">{String(ch.antes ?? '—')}</span> →{' '}
                        <span className="text-emerald-800 font-semibold">{String(ch.depois ?? '—')}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
              {preview.eventos.deleteCandidates.length > 0 && (
                <tr className="bg-red-50/40">
                  <td colSpan={7} className="py-2 px-3 border-b border-red-200">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          preview.eventos.deleteCandidates.length > 0 &&
                          preview.eventos.deleteCandidates.every((d) =>
                            selectedDeletes.eventos.has(d.id)
                          )
                        }
                        onChange={() =>
                          onToggleAllDeletes(
                            'eventos',
                            preview.eventos.deleteCandidates.map((d) => d.id)
                          )
                        }
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span>
                        Selecionar todos os candidatos a exclusão de Eventos (
                        {preview.eventos.deleteCandidates.length})
                      </span>
                    </label>
                  </td>
                </tr>
              )}
              {preview.eventos.deleteCandidates.map((del) => (
                <tr key={`evt-del-${del.id}`} className="bg-red-50/20 hover:bg-red-50/40">
                  <td className="py-2.5 px-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedDeletes.eventos.has(del.id)}
                        onChange={() => onToggleDelete('eventos', del.id)}
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-red-50 text-red-800 border border-red-200 rounded-sm">
                        DELETE
                      </span>
                    </label>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.numero_ne_evento} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.numero_ne_original} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{del.tipo_evento}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{formatDate(del.data_evento)}</td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={del.valor_evento} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-[11px] font-mono text-red-800">
                    Recalcula total empenhado da NE original.
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeTab === 'liquidacoes' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[10px] font-mono uppercase text-slate-500">
                <th className="py-2.5 px-3">Operação</th>
                <th className="py-2.5 px-3">Nota de Liquidação</th>
                <th className="py-2.5 px-3">NE</th>
                <th className="py-2.5 px-3">Ordem Bancária</th>
                <th className="py-2.5 px-3 text-right">Liquidado</th>
                <th className="py-2.5 px-3 text-right">Pago</th>
                <th className="py-2.5 px-3">Observações / Alterações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {liqTotal === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500 font-mono">
                    Nenhuma alteração detectada para Liquidações / Ordens Bancárias.
                  </td>
                </tr>
              )}
              {preview.liquidacoes.inserts.map((ins) => (
                <tr key={`liq-ins-${ins.numero_nota_liquidacao}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm">
                      INSERT
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.numero_nota_liquidacao} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={ins.numero_ne} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">
                    {ins.ordem_bancaria || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={ins.valor_liquidado} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={ins.valor_pago} size="sm" />
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-1.5 py-0.5 text-[10px] font-mono bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                      NF a informar · Data-base {formatDate(ins.data_emissao_nl)}
                    </span>
                  </td>
                </tr>
              ))}
              {preview.liquidacoes.updates.map((upd) => (
                <tr key={`liq-upd-${upd.id}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                      UPDATE
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.numero_nota_liquidacao} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={upd.numero_ne} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">
                    {upd.ordem_bancaria || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={upd.valor_liquidado} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={upd.valor_pago} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 space-y-0.5">
                    {upd.changes.map((ch, idx) => (
                      <div key={idx} className="text-[11px] font-mono text-slate-600">
                        <span className="font-semibold text-slate-800">{ch.campo}:</span>{' '}
                        <span className="line-through text-red-700">{String(ch.antes ?? '—')}</span> →{' '}
                        <span className="text-emerald-800 font-semibold">{String(ch.depois ?? '—')}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
              {preview.liquidacoes.deleteCandidates.length > 0 && (
                <tr className="bg-red-50/40">
                  <td colSpan={7} className="py-2 px-3 border-b border-red-200">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          preview.liquidacoes.deleteCandidates.length > 0 &&
                          preview.liquidacoes.deleteCandidates.every((d) =>
                            selectedDeletes.liquidacoes.has(d.id)
                          )
                        }
                        onChange={() =>
                          onToggleAllDeletes(
                            'liquidacoes',
                            preview.liquidacoes.deleteCandidates.map((d) => d.id)
                          )
                        }
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span>
                        Selecionar todos os candidatos a exclusão de Liquidações (
                        {preview.liquidacoes.deleteCandidates.length})
                      </span>
                    </label>
                  </td>
                </tr>
              )}
              {preview.liquidacoes.deleteCandidates.map((del) => (
                <tr key={`liq-del-${del.id}`} className="bg-red-50/20 hover:bg-red-50/40">
                  <td className="py-2.5 px-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedDeletes.liquidacoes.has(del.id)}
                        onChange={() => onToggleDelete('liquidacoes', del.id)}
                        className="rounded-sm border-red-400 text-red-700"
                      />
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-red-50 text-red-800 border border-red-200 rounded-sm">
                        DELETE
                      </span>
                    </label>
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.numero_nota_liquidacao} />
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={del.numero_ne} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">
                    {del.ordem_bancaria || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <MoneyCell value={del.valor_liquidado} size="sm" />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-400">—</td>
                  <td className="py-2.5 px-3 text-[11px] font-mono text-red-800">
                    Exclusão definitiva na liquidação.
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeTab === 'ignorados' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[10px] font-mono uppercase text-slate-500">
                <th className="py-2.5 px-3">Origem</th>
                <th className="py-2.5 px-3">Linha</th>
                <th className="py-2.5 px-3">Identificador</th>
                <th className="py-2.5 px-3">Chave SIGA</th>
                <th className="py-2.5 px-3">Motivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {ignTotal === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 font-mono">
                    Nenhum registro ignorado.
                  </td>
                </tr>
              )}
              {preview.ignorados.map((item, idx) => (
                <tr key={`ign-${idx}`} className="hover:bg-[#F8FAFC]/50">
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-slate-100 text-slate-700 border border-slate-200 rounded-sm">
                      {item.origem}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                    {item.linha ? `L${item.linha}` : '—'}
                  </td>
                  <td className="py-2.5 px-3">
                    <CodeBadge value={item.identificador} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                    {item.chave_siga || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">{item.motivo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
