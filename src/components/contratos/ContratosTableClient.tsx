'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { CodeBadge } from '@/components/ui-ledger/CodeBadge';
import { StatusBadge } from '@/components/ui-ledger/StatusBadge';
import { MoneyCell } from '@/components/ui-ledger/MoneyCell';
import { Pagination } from '@/components/ui-ledger/Pagination';
import { ExportButton } from '@/components/ui-ledger/ExportButton';
import { formatDate, getDiasAteVencimento, formatCNPJ } from '@/lib/utils';
import { ArrowUpRight, AlertTriangle, ShieldAlert } from 'lucide-react';
import type { Database, UserRole } from '@/lib/types/database.types';

type ContratoListItem = Pick<
  Database['public']['Tables']['contratos']['Row'],
  | 'id'
  | 'numero_contrato'
  | 'tipo_formalizacao'
  | 'tipo_contrato'
  | 'tipo_licitacao'
  | 'emergencial'
  | 'processo_sei'
  | 'chave_siga_contrato'
  | 'contratada_cnpj'
  | 'contratada_razao_social'
  | 'objeto'
  | 'valor_inicial'
  | 'valor_atualizado'
  | 'data_vigencia_inicio_original'
  | 'data_vigencia_fim_atual'
  | 'status'
>;

interface ContratosTableClientProps {
  contratos: ContratoListItem[];
  currentUserRole?: UserRole;
}

const formatTipoLicitacao = (tipo?: string | null) => {
  switch (tipo) {
    case 'PREGAO_ELETRONICO':
      return 'Pregão Eletrônico';
    case 'DISPENSA_LICITACAO':
      return 'Dispensa de Licitação';
    case 'INEXIGIBILIDADE':
      return 'Inexigibilidade';
    case 'CONCORRENCIA':
      return 'Concorrência';
    default:
      return tipo || '—';
  }
};

const formatTipoContrato = (tipo?: string | null) => {
  switch (tipo) {
    case 'CONTINUO':
      return 'Contínuo';
    case 'ESCOPO':
      return 'Escopo';
    default:
      return tipo || '—';
  }
};

export function ContratosTableClient({ contratos, currentUserRole }: ContratosTableClientProps) {
  // Paginação (Default 10 por página)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const paginatedContratos = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return contratos.slice(start, start + pageSize);
  }, [contratos, currentPage, pageSize]);

  const exportColumns = [
    { header: 'Nº Contrato / Instrumento', accessor: (c: ContratoListItem) => c.numero_contrato || 'Art. 95 (NE)' },
    { header: 'Tipo Formalização', accessor: (c: ContratoListItem) => c.tipo_formalizacao },
    { header: 'Processo SEI', accessor: (c: ContratoListItem) => c.processo_sei },
    { header: 'Chave SIGA', accessor: (c: ContratoListItem) => c.chave_siga_contrato || '' },
    { header: 'CNPJ Contratada', accessor: (c: ContratoListItem) => formatCNPJ(c.contratada_cnpj) },
    { header: 'Razão Social Contratada', accessor: (c: ContratoListItem) => c.contratada_razao_social },
    { header: 'Tipo Contrato', accessor: (c: ContratoListItem) => formatTipoContrato(c.tipo_contrato) },
    { header: 'Modalidade Licitação', accessor: (c: ContratoListItem) => formatTipoLicitacao(c.tipo_licitacao) },
    { header: 'Emergencial (Art. 75, VIII)', accessor: (c: ContratoListItem) => (c.emergencial ? 'SIM' : 'NÃO') },
    { header: 'Valor Inicial', accessor: (c: ContratoListItem) => Number(c.valor_inicial) || 0 },
    { header: 'Valor Atualizado', accessor: (c: ContratoListItem) => Number(c.valor_atualizado) || 0 },
    { header: 'Vigência Início', accessor: (c: ContratoListItem) => formatDate(c.data_vigencia_inicio_original) },
    { header: 'Vigência Fim', accessor: (c: ContratoListItem) => formatDate(c.data_vigencia_fim_atual) },
    { header: 'Status', accessor: (c: ContratoListItem) => c.status },
  ];

  return (
    <div className="space-y-3">
      {/* Barra de Ações: Exportar e Totalizadores */}
      <div className="flex items-center justify-between pb-1 px-1">
        <span className="text-xs font-mono text-slate-500">
          Total de instrumentos: <strong className="text-slate-900">{contratos.length}</strong>
        </span>
        <ExportButton
          data={contratos}
          columns={exportColumns}
          filename="contratos_sgc_sempi"
          label="Exportar Lista (CSV)"
        />
      </div>

      <div className="table-responsive-container bg-white border border-slate-200 rounded-md shadow-xs overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-sans font-semibold text-slate-600">
              <th className="py-3 px-4 pl-5">Contrato e Empresa</th>
              <th className="py-3 px-4">Códigos (SEI / SIGA)</th>
              <th className="py-3 px-4">Vigência Atual</th>
              <th className="py-3 px-4 text-right">Valor Atualizado</th>
              <th className="py-3 px-4">Situação</th>
              <th className="py-3 px-4 pr-5 text-right">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedContratos.length > 0 ? (
              paginatedContratos.map((contrato) => {
                const diasRestantes = getDiasAteVencimento(contrato.data_vigencia_fim_atual);
                const temValorAlterado =
                  Number(contrato.valor_atualizado) !== Number(contrato.valor_inicial) &&
                  Number(contrato.valor_inicial) > 0;

                const diasClass =
                  diasRestantes <= 0
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : diasRestantes <= 60
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                return (
                  <tr key={contrato.id} className="hover:bg-slate-50/80 transition-colors">
                    {/* Coluna 1: Contrato, Empresa e Objeto */}
                    <td className="py-3.5 px-4 pl-5 max-w-[340px]">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className="font-mono font-bold text-[13px] text-[#1E3A5F]">
                          {contrato.numero_contrato || 'Empenho Art. 95'}
                        </span>
                        {contrato.tipo_formalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO' && (
                          <StatusBadge tipoFormalizacao={contrato.tipo_formalizacao} />
                        )}
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded-sm text-[10px] font-medium ${
                            contrato.tipo_contrato === 'CONTINUO'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}
                        >
                          {formatTipoContrato(contrato.tipo_contrato)}
                        </span>
                        {contrato.emergencial && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-red-100 text-red-800 rounded-sm text-[10px] font-bold border border-red-200">
                            <AlertTriangle className="w-3 h-3 text-red-600" />
                            <span>Emergencial</span>
                          </span>
                        )}
                      </div>
                      <div
                        className="font-semibold text-[13px] text-slate-900 truncate"
                        title={contrato.contratada_razao_social}
                      >
                        {contrato.contratada_razao_social}
                      </div>
                      <div
                        className="text-xs text-slate-500 line-clamp-1 mt-0.5"
                        title={contrato.objeto}
                      >
                        {contrato.objeto}
                      </div>
                    </td>

                    {/* Coluna 2: Códigos (SEI / SIGA) */}
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <CodeBadge value={contrato.processo_sei} label="SEI" />
                        {contrato.chave_siga_contrato && (
                          <CodeBadge value={contrato.chave_siga_contrato} label="SIGA" />
                        )}
                      </div>
                    </td>

                    {/* Coluna 3: Vigência Atual */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-[13px] font-semibold text-slate-800">
                        {formatDate(contrato.data_vigencia_fim_atual)}
                      </div>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-sm text-[11px] font-mono tabular-nums font-medium border ${diasClass}`}
                      >
                        {diasRestantes > 0 ? `${diasRestantes} dias restantes` : 'Vencido'}
                      </span>
                    </td>

                    {/* Coluna 4: Valor Atualizado */}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums font-semibold text-slate-900">
                        <MoneyCell value={contrato.valor_atualizado} />
                      </div>
                      {temValorAlterado && (
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                          Inicial: <MoneyCell value={contrato.valor_inicial} size="xs" />
                        </div>
                      )}
                    </td>

                    {/* Coluna 5: Situação & Modalidade */}
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={contrato.status} />
                        <span className="text-[11px] text-slate-500">
                          {formatTipoLicitacao(contrato.tipo_licitacao)}
                        </span>
                      </div>
                    </td>

                    {/* Coluna 6: Ação */}
                    <td className="py-3.5 px-4 pr-5 text-right whitespace-nowrap">
                      <Link
                        href={`/contratos/${contrato.id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-sm bg-[#1E3A5F]/5 text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white border border-[#1E3A5F]/20 transition-colors"
                      >
                        <span>Abrir Dossiê</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500 text-sm">
                  Nenhum contrato encontrado para os parâmetros selecionados.
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Paginação */}
        <Pagination
          currentPage={currentPage}
          totalRecords={contratos.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
}
