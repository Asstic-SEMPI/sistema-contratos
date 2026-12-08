'use client';

import React, { useState } from 'react';
import { BookOpen, FileScan } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import {
  CapturaDocumentoPanel,
  type ContratoResumoCaptura,
} from './CapturaDocumentoPanel';

interface CapturaDocumentoDrawerProps {
  contrato: ContratoResumoCaptura;
  defaultSource?: 'doerj' | 'arquivo';
  autoSearchDoerj?: boolean;
  buttonLabel?: string;
  variant?: 'teal' | 'navy';
}

export function CapturaDocumentoDrawer({
  contrato,
  defaultSource = 'arquivo',
  autoSearchDoerj = false,
  buttonLabel = 'Capturar de Documento',
  variant = 'teal',
}: CapturaDocumentoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);

  const buttonClasses =
    variant === 'navy'
      ? 'inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#1E3A5F]/30 bg-[#1E3A5F]/10 hover:bg-[#1E3A5F]/20 text-[#1E3A5F] text-xs font-semibold rounded-sm transition-colors cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#335C67]/30 bg-[#335C67]/10 hover:bg-[#335C67]/20 text-[#335C67] text-xs font-semibold rounded-sm transition-colors cursor-pointer';

  const Icon = variant === 'navy' ? BookOpen : FileScan;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={buttonClasses}
      >
        <Icon className="w-3.5 h-3.5" />
        <span>{buttonLabel}</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={
          defaultSource === 'doerj'
            ? 'Consulta DOERJ por Processo SEI'
            : 'Captura Assistida de Documento / DOERJ'
        }
        subtitle={`Instrumento ${contrato.numero_contrato || 'Art. 95'} · ${contrato.chave_siga_contrato}`}
        size="xl"
      >
        <CapturaDocumentoPanel
          contratoAtual={contrato}
          defaultSource={defaultSource}
          autoSearchDoerj={autoSearchDoerj}
          onSaved={() => {
            setTimeout(() => setIsOpen(false), 900);
          }}
        />
      </SlideOverDrawer>
    </>
  );
}
