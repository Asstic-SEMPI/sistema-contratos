'use client';

import React from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import type { ImportIssue } from '@/lib/import/types';

interface ValidationIssuesPanelProps {
  erros: ImportIssue[];
  avisos: ImportIssue[];
}

const MAX_ITEMS = 200;

export function ValidationIssuesPanel({ erros, avisos }: ValidationIssuesPanelProps) {
  if (erros.length === 0 && avisos.length === 0) return null;

  return (
    <div className="space-y-3">
      {erros.length > 0 && (
        <div className="border border-red-300 bg-red-50/70 rounded-sm p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-red-200 pb-2">
            <div className="flex items-center gap-2 text-red-900 font-semibold text-xs uppercase tracking-wide">
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
              <span>Erros Bloqueantes ({erros.length})</span>
            </div>
            <span className="text-[11px] font-mono text-red-700">
              Gravação bloqueada até correção
            </span>
          </div>
          <ul className="space-y-1 max-h-52 overflow-y-auto pr-1">
            {erros.slice(0, MAX_ITEMS).map((err, idx) => (
              <li
                key={`err-${idx}`}
                className="text-xs text-red-900 flex items-start gap-2 font-mono tabular-nums"
              >
                <span className="px-1.5 py-0.5 bg-red-100 border border-red-200 text-red-800 text-[10px] rounded-sm shrink-0">
                  {err.linha ? `L${err.linha}` : 'ARQ'}
                  {err.coluna ? ` · ${err.coluna}` : ''}
                </span>
                <span className="font-sans text-red-900">{err.mensagem}</span>
              </li>
            ))}
          </ul>
          {erros.length > MAX_ITEMS && (
            <div className="text-[11px] font-mono text-red-800 pt-1">
              Exibindo {MAX_ITEMS} de {erros.length} erros encontrados.
            </div>
          )}
        </div>
      )}

      {avisos.length > 0 && (
        <div className="border border-amber-300 bg-amber-50/70 rounded-sm p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-amber-200 pb-2">
            <div className="flex items-center gap-2 text-amber-900 font-semibold text-xs uppercase tracking-wide">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Avisos de Conciliação ({avisos.length})</span>
            </div>
            <span className="text-[11px] font-mono text-amber-800">Não bloqueiam a gravação</span>
          </div>
          <ul className="space-y-1 max-h-48 overflow-y-auto pr-1">
            {avisos.slice(0, MAX_ITEMS).map((aviso, idx) => (
              <li
                key={`aviso-${idx}`}
                className="text-xs text-amber-900 flex items-start gap-2 font-mono tabular-nums"
              >
                <span className="px-1.5 py-0.5 bg-amber-100 border border-amber-200 text-amber-900 text-[10px] rounded-sm shrink-0">
                  {aviso.linha ? `L${aviso.linha}` : 'GERAL'}
                  {aviso.coluna ? ` · ${aviso.coluna}` : ''}
                </span>
                <span className="font-sans text-amber-950">{aviso.mensagem}</span>
              </li>
            ))}
          </ul>
          {avisos.length > MAX_ITEMS && (
            <div className="text-[11px] font-mono text-amber-900 pt-1">
              Exibindo {MAX_ITEMS} de {avisos.length} avisos encontrados.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
