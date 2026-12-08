'use client';

import React from 'react';
import type { DashboardBIDataSet } from '@/lib/types/bi-analytics.types';
import { CrossFilterProvider } from './CrossFilterContext';
import { SlicerBar } from './SlicerBar';
import { KpiTriadCards } from './KpiTriadCards';
import { SafraVencimentosChart } from './SafraVencimentosChart';
import { WaterfallAlteracoesChart } from './WaterfallAlteracoesChart';
import { MatrizRiscoQuadrantes } from './MatrizRiscoQuadrantes';
import { MatrizHierarquicaContratos } from './MatrizHierarquicaContratos';
import { BarChart2, ShieldCheck, Sparkles } from 'lucide-react';

export function DashboardBIAnalytics({ dataset }: { dataset: DashboardBIDataSet }) {
  return (
    <CrossFilterProvider dataset={dataset}>
      <div className="space-y-6">
        {/* Cabeçalho Principal */}
        <div className="border-b border-slate-200 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-2 text-xs font-sans font-medium text-slate-500">
              <span>Painel de Gestão</span>
              <span className="text-slate-300">·</span>
              <span className="text-[#1E3A5F] font-semibold">SEMPI-RJ</span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#335C67]/10 border border-[#335C67]/25 text-[#335C67] rounded-sm text-xs font-medium self-start sm:self-auto">
              <span className="w-2 h-2 rounded-full bg-[#335C67]" />
              <span>Filtros interativos ativos</span>
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-slate-900 tracking-tight">
            Gestão de Contratos e Execução Financeira
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Acompanhe valores, vigências e pagamentos em tempo real. Clique em qualquer gráfico ou cartão para filtrar os dados.
          </p>
        </div>

        {/* Slicer Bar (Segmentação Rápida, Omnibox e Chips de Filtros) */}
        <SlicerBar />

        {/* Visual 1: Tríade de Execução com Sub-Métricas (Cards Modernos) */}
        <KpiTriadCards />

        {/* Grid Intermediário: Safra de Vencimentos & Waterfall Orçamentário */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Visual 2: Safra de Vencimentos & Estágio de Aditivos */}
          <SafraVencimentosChart />

          {/* Visual 3: Cascata Orçamentária (Waterfall de Alterações) */}
          <WaterfallAlteracoesChart />
        </div>

        {/* Visual 4: Matriz de Risco Operacional Cruzado (Ritmo Vigência vs Execução) */}
        <MatrizRiscoQuadrantes />

        {/* Visual 5: Matriz Hierárquica em 4 Níveis com Triple Bullet Chart e Totais Dinâmicos */}
        <MatrizHierarquicaContratos />
      </div>
    </CrossFilterProvider>
  );
}
