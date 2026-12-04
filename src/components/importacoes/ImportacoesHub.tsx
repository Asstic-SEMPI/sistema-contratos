'use client';

import React from 'react';
import Link from 'next/link';
import { UploadCloud, FileSpreadsheet, FileScan, History } from 'lucide-react';
import { ExecucaoFinanceiraWizard } from './ExecucaoFinanceiraWizard';
import { CargaContratosWizard } from './CargaContratosWizard';
import {
  CapturaDocumentoPanel,
  type ContratoResumoCaptura,
} from './CapturaDocumentoPanel';
import { formatDate } from '@/lib/utils';
import type { UserRole, TipoLoteImportacao } from '@/lib/types/database.types';

export interface LoteImportacaoItem {
  id: string;
  tipo: TipoLoteImportacao;
  arquivos: string[];
  hash_previa: string;
  resumo: Record<string, unknown>;
  created_at: string;
}

interface ImportacoesHubProps {
  role: UserRole;
  abaAtiva: 'financeiro' | 'contratos' | 'documento';
  contratos: ContratoResumoCaptura[];
  lotes: LoteImportacaoItem[];
}

export function ImportacoesHub({
  role,
  abaAtiva,
  contratos,
  lotes,
}: ImportacoesHubProps) {
  const canFinance = role === 'ADMIN' || role === 'FINANCEIRO';
  const canContratos = role === 'ADMIN' || role === 'GESTOR_CONTRATOS';

  const tabs: Array<{
    id: 'financeiro' | 'contratos' | 'documento';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      id: 'financeiro',
      label: 'Execução Financeira (SIAFE-Rio)',
      icon: UploadCloud,
      visible: canFinance,
    },
    {
      id: 'contratos',
      label: 'Carga de Contratos (.csv / .xlsx)',
      icon: FileSpreadsheet,
      visible: canContratos,
    },
    {
      id: 'documento',
      label: 'Captura de Documento / DOERJ',
      icon: FileScan,
      visible: canContratos,
    },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);
  const currentTab =
    visibleTabs.find((t) => t.id === abaAtiva)?.id ?? visibleTabs[0]?.id ?? 'financeiro';

  return (
    <div className="space-y-6">
      {/* Navegação de Abas */}
      <div className="bg-white border border-[#E2E8F0] rounded-sm flex flex-wrap">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = currentTab === tab.id;
          return (
            <Link
              key={tab.id}
              href={`/importacoes?aba=${tab.id}`}
              className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 border-r border-[#E2E8F0] transition-colors ${
                active
                  ? 'bg-[#F8FAFC] text-sempi-plum border-b-2 border-b-sempi-plum'
                  : 'text-slate-600 hover:bg-[#F8FAFC]/50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Painel Ativo */}
      {currentTab === 'financeiro' && canFinance && <ExecucaoFinanceiraWizard />}
      {currentTab === 'contratos' && canContratos && <CargaContratosWizard />}
      {currentTab === 'documento' && canContratos && (
        <CapturaDocumentoPanel contratosDisponiveis={contratos} />
      )}

      {/* Histórico de Importações */}
      <div className="bg-white border border-[#E2E8F0] rounded-sm">
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2">
          <History className="w-4 h-4 text-[#335C67]" />
          <h3 className="text-xs font-serif font-bold text-slate-900 uppercase tracking-wide">
            Histórico de Lotes de Importação (Últimos 20)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/50 text-[10px] font-mono uppercase text-slate-500">
                <th className="py-2 px-3">Data</th>
                <th className="py-2 px-3">Tipo</th>
                <th className="py-2 px-3">Arquivos</th>
                <th className="py-2 px-3">Resumo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {lotes.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 font-mono">
                    Nenhum lote de importação registrado até o momento.
                  </td>
                </tr>
              )}
              {lotes.map((lote) => (
                <tr key={lote.id} className="hover:bg-[#F8FAFC]/40">
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatDate(lote.created_at)}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] font-semibold text-slate-800">
                    {lote.tipo}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                    {lote.arquivos.join(', ') || '—'}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-700">
                    {lote.tipo === 'EXECUCAO_FINANCEIRA'
                      ? `Emp(+${String(lote.resumo.empenhos_insert ?? 0)}/~${String(lote.resumo.empenhos_update ?? 0)}/-${String(lote.resumo.empenhos_delete ?? 0)}) · Evt(+${String(lote.resumo.eventos_insert ?? 0)}/~${String(lote.resumo.eventos_update ?? 0)}) · Liq(+${String(lote.resumo.liquidacoes_insert ?? 0)}/~${String(lote.resumo.liquidacoes_update ?? 0)})`
                      : `Contratos(+${String(lote.resumo.contratos_insert ?? 0)}/~${String(lote.resumo.contratos_update ?? 0)})`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
