import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getUserProfile } from '@/lib/auth/get-user-profile';
import {
  ImportacoesHub,
  type LoteImportacaoItem,
} from '@/components/importacoes/ImportacoesHub';
import type { ContratoResumoCaptura } from '@/components/importacoes/CapturaDocumentoPanel';

interface ImportacoesPageProps {
  searchParams: Promise<{
    aba?: string;
  }>;
}

export default async function ImportacoesPage({ searchParams }: ImportacoesPageProps) {
  const params = await searchParams;
  const { profile } = await getUserProfile();

  const rolesPermitidas = ['ADMIN', 'GESTOR_CONTRATOS', 'FINANCEIRO'];
  if (!profile || !rolesPermitidas.includes(profile.role)) {
    return (
      <div className="max-w-3xl mx-auto mt-8 bg-white border border-[#E2E8F0] p-8 rounded-sm space-y-4">
        <div className="flex items-center gap-3 text-red-800">
          <div className="p-2.5 bg-red-50 border border-red-200 rounded-sm">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-serif font-bold text-slate-900">
              Acesso Restrito — Controle RBAC
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              O módulo de Importações & Captura é restrito aos perfis ADMIN, GESTOR_CONTRATOS e FINANCEIRO.
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed border-t border-[#E2E8F0] pt-4">
          Perfis <code className="font-mono bg-[#F8FAFC] px-1 py-0.5 border border-[#E2E8F0]">FISCAL</code> e{' '}
          <code className="font-mono bg-[#F8FAFC] px-1 py-0.5 border border-[#E2E8F0]">CONSULTA_TCE</code>{' '}
          não possuem permissão para executar cargas em lote ou sincronizações do SIAFE-Rio.
        </p>
      </div>
    );
  }

  const supabase = await createClient();

  const [{ data: rawContratos }, { data: rawLotes, error: lotesError }] = await Promise.all([
    supabase
      .from('contratos')
      .select(
        'id, numero_contrato, chave_siga_contrato, processo_sei, contratada_cnpj, contratada_razao_social, objeto, tipo_formalizacao, tipo_contrato, tipo_licitacao, emergencial, valor_inicial, valor_atualizado, data_publicacao_pncp, data_vigencia_inicio_original, data_vigencia_fim_original, data_vigencia_fim_atual, ata_origem_id, observacoes, status'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('importacoes_lotes')
      .select('id, tipo, arquivos, hash_previa, resumo, created_at')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const contratos = (rawContratos ?? []) as unknown as ContratoResumoCaptura[];
  const lotes = (rawLotes ?? []) as unknown as LoteImportacaoItem[];

  const abaParam = params.aba;
  const abaAtiva: 'financeiro' | 'contratos' | 'documento' =
    abaParam === 'contratos' || abaParam === 'documento' || abaParam === 'financeiro'
      ? abaParam
      : profile.role === 'GESTOR_CONTRATOS'
        ? 'contratos'
        : 'financeiro';

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E8F0] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="inline-block px-2 py-0.5 text-[10px] font-mono uppercase bg-[#335C67]/10 text-[#335C67] border border-[#335C67]/20 rounded-sm">
            Central de Sincronização & Captura Assistida
          </span>
          <h1 className="text-2xl font-serif font-bold text-slate-900 tracking-tight mt-1">
            Importações SIAFE-Rio, Planilhas & DOERJ
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Validação estrutural, prévia de alterações (INSERT / UPDATE / DELETE) e captura assistida de atos contratuais.
          </p>
        </div>
      </div>

      {lotesError && (
        <div className="border border-amber-300 bg-amber-50 text-amber-950 p-4 rounded-sm text-xs">
          <strong className="uppercase font-mono">Aviso de Migração Pendente:</strong>{' '}
          A tabela <code className="font-mono">public.importacoes_lotes</code> ainda não existe neste banco.
          Execute <code className="font-mono">supabase/migrations/0006_importacao_execucao_e_captura.sql</code> no SQL Editor do Supabase antes de confirmar importações.
        </div>
      )}

      <ImportacoesHub
        role={profile.role}
        abaAtiva={abaAtiva}
        contratos={contratos}
        lotes={lotes}
      />
    </div>
  );
}
