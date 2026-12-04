'use client';

import React, { useState } from 'react';
import { FileScan } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import {
  CapturaDocumentoPanel,
  type ContratoResumoCaptura,
} from './CapturaDocumentoPanel';

interface CapturaDocumentoDrawerProps {
  contrato: ContratoResumoCaptura;
}

export function CapturaDocumentoDrawer({ contrato }: CapturaDocumentoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#335C67]/30 bg-[#335C67]/10 hover:bg-[#335C67]/20 text-[#335C67] text-xs font-semibold rounded-sm transition-colors cursor-pointer"
      >
        <FileScan className="w-3.5 h-3.5" />
        <span>Capturar de Documento</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Captura Assistida de Documento / DOERJ"
        subtitle={`Instrumento ${contrato.numero_contrato || 'Art. 95'} · ${contrato.chave_siga_contrato}`}
        size="xl"
      >
        <CapturaDocumentoPanel
          contratoAtual={contrato}
          onSaved={() => {
            setTimeout(() => setIsOpen(false), 900);
          }}
        />
      </SlideOverDrawer>
    </>
  );
}
