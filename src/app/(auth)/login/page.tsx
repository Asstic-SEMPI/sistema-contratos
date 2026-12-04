'use client';

import React, { useActionState } from 'react';
import { loginAction } from '@/actions/auth.actions';
import { Shield, Lock, Mail, ArrowRight, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const [state, formAction, isPending] = useActionState(loginAction, null);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-[#0D1B2E] via-[#142842] to-[#1E3A5F] relative overflow-hidden">
      {/* Grade Técnica de Fundo */}
      <div
        className="absolute inset-0 pointer-events-none opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />

      {/* Moldura Central Institucional */}
      <div className="relative z-10 w-full max-w-md bg-white border border-white/20 rounded-xl shadow-2xl overflow-hidden">
        {/* Faixa de Acento Institucional */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#1E3A5F] via-[#335C67] to-[#F59E0B]" />

        {/* Cabeçalho Institucional Governo RJ / SEMPI */}
        <div className="px-8 pt-7 pb-5 border-b border-slate-200 bg-slate-50/70 text-center">
          <div className="flex justify-center mb-4">
            <img
              src="/images/Secretaria-da-Mulher-e-Poliiticas-inclusivas_Horizontal.png"
              alt="Secretaria de Estado da Mulher e de Políticas Inclusivas - RJ"
              className="h-12 w-auto object-contain"
            />
          </div>
          <div className="text-[10px] font-sans font-bold tracking-[0.18em] text-slate-500 uppercase">
            Governo do Estado do Rio de Janeiro • Órgão 59000
          </div>
          <h1 className="text-xl font-serif font-bold text-[#142842] mt-1">
            SGC — SEMPI
          </h1>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Sistema de Gestão de Contratos e Atas de Registro de Preços
          </p>
          <div className="inline-block mt-2.5 px-2.5 py-0.5 bg-amber-50 border border-amber-200 rounded-full text-[10px] font-mono font-semibold text-amber-800 uppercase">
            Lei Federal nº 14.133/2021
          </div>
        </div>

        {/* Formulário de Autenticação */}
        <form action={formAction} className="p-8 space-y-5">
          {state?.error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{state.error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">
              E-mail Institucional
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                name="email"
                required
                placeholder="servidor@sempi.rj.gov.br"
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:bg-white transition-colors"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                Senha de Acesso
              </label>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                name="password"
                required
                placeholder="••••••••"
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:bg-white transition-colors"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="w-full py-2.5 px-4 bg-[#1E3A5F] hover:bg-[#142842] text-white text-xs font-semibold uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span>{isPending ? 'Verificando Credenciais...' : 'Acessar o Sistema'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>

        {/* Rodapé de Segurança e Conformidade */}
        <div className="px-8 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 font-mono">
          <span className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-[#335C67]" />
            <span>RBAC & RLS Ativos</span>
          </span>
          <span>Ambiente Seguro</span>
        </div>
      </div>
    </div>
  );
}
