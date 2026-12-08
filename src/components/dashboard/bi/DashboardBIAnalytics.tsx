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
        {/* Cabeçalho Executivo (Padrão Navy Institucional) */}
        <div className="bg-gradient-to-r from-[#0D1B2E] via-[#142842] to-[#1E3A5F] text-white rounded-md p-5 sm:p-6 border-b-2 border-amber-500 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <span className="text-xs font-medium text-amber-400">
              Painel de Gestão · SEMPI-RJ (Órgão 59000)
            </span>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white/10 border border-white/20 text-slate-100 rounded-sm text-xs font-medium self-start sm:self-auto">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span>Filtros interativos ativos</span>
            </div>
          </div>

          <h1 className="text-xl sm:text-2xl font-sans font-bold text-white tracking-tight">
            Gestão de Contratos e Execução Financeira
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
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
