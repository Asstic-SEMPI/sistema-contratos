'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Edit3, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { updateContratoAction, type ContratoActionResponse } from '@/actions/contratos.actions';
import { formatCurrency, formatDate } from '@/lib/utils';
import type {
  Database,
  StatusInstrumento,
  TipoContrato,
  TipoInstrumento,
  TipoLicitacao,
} from '@/lib/types/database.types';

type ContratoRow = Database['public']['Tables']['contratos']['Row'];

interface EditarContratoDrawerProps {
  contrato: ContratoRow;
  triggerButton?: React.ReactNode;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/20 transition-colors';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';

export function EditarContratoDrawer({ contrato, triggerButton }: EditarContratoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<ContratoActionResponse | null>(null);

  const [tipoFormalizacao, setTipoFormalizacao] = useState<TipoInstrumento>(
    contrato.tipo_formalizacao
  );
  const [status, setStatus] = useState<StatusInstrumento>(contrato.status);
  const [tipoContrato, setTipoContrato] = useState<TipoContrato>(
    contrato.tipo_contrato || 'CONTINUO'
  );
  const [tipoLicitacao, setTipoLicitacao] = useState<TipoLicitacao>(
    contrato.tipo_licitacao || 'PREGAO_ELETRONICO'
  );
  const [emergencial, setEmergencial] = useState<boolean>(contrato.emergencial || false);
  const router = useRouter();

  const isElaboracao = status === 'EM_FORMALIZACAO';

  const handleOpen = () => {
    setResult(null);
    setTipoFormalizacao(contrato.tipo_formalizacao);
    setStatus(contrato.status);
    setTipoContrato(contrato.tipo_contrato || 'CONTINUO');
    setTipoLicitacao(contrato.tipo_licitacao || 'PREGAO_ELETRONICO');
    setEmergencial(contrato.emergencial || false);
    setIsOpen(true);
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);
    formData.set('tipo_formalizacao', tipoFormalizacao);
    formData.set('status', status);
    formData.set('tipo_contrato', tipoContrato);
    formData.set('tipo_licitacao', tipoLicitacao);
    formData.set('emergencial', emergencial ? 'true' : 'false');

    startTransition(async () => {
      const response = await updateContratoAction(contrato.id, formData);
      setResult(response);
      if (response.success) {
        setTimeout(() => {
          setIsOpen(false);
          router.refresh();
        }, 1000);
      }
    });
  };

  const statusOptions: Array<{ val: StatusInstrumento; label: string; activeCls: string }> = [
    { val: 'VIGENTE', label: 'Vigente', activeCls: 'border-emerald-500 bg-emerald-50 text-emerald-800' },
    { val: 'EM_FORMALIZACAO', label: 'Em Elaboração', activeCls: 'border-[#1E3A5F] bg-[#1E3A5F]/10 text-[#1E3A5F]' },
    { val: 'SUSPENSO', label: 'Suspenso', activeCls: 'border-amber-500 bg-amber-50 text-amber-800' },
    { val: 'ENCERRADO', label: 'Encerrado', activeCls: 'border-slate-500 bg-slate-100 text-slate-800' },
    { val: 'RESCINDIDO', label: 'Rescindido', activeCls: 'border-rose-500 bg-rose-50 text-rose-800' },
  ];

  return (
    <>
      {triggerButton ? (
        <span onClick={handleOpen} className="cursor-pointer inline-block">
          {triggerButton}
        </span>
      ) : (
        <button
          type="button"
          onClick={handleOpen}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold rounded-md shadow-2xs transition-colors cursor-pointer"
        >
          <Edit3 className="w-3.5 h-3.5 text-[#1E3A5F]" />
          <span>Editar Contrato</span>
        </button>
      )}

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`Editar ${contrato.numero_contrato ? `Contrato ${contrato.numero_contrato}` : 'Instrumento Art. 95'}`}
        subtitle={`Processo ${contrato.processo_sei} · ${contrato.contratada_razao_social}`}
        size="lg"
      >
        <form
          key={`${contrato.id}-${contrato.updated_at}`}
          onSubmit={handleSubmit}
          className="space-y-4 text-xs"
        >
          {result?.message && !result.success && (
            <div className="p-3.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-md flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <span className="font-semibold block">{result.message}</span>
                {result.errors && (
                  <ul className="list-disc list-inside mt-1 space-y-0.5">
                    {Object.entries(result.errors).map(([field, errs]) => (
                      <li key={field}>
                        <strong>{field}:</strong> {errs[0]}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {result?.success && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-md flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span className="font-semibold">{result.message}</span>
            </div>
          )}

          {/* Bloco 1: Status e Classificação */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Status e Classificação
            </h3>

            <div>
              <label className={LABEL_CLASS}>Status do Instrumento *</label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {statusOptions.map((s) => (
                  <button
                    key={s.val}
                    type="button"
                    onClick={() => setStatus(s.val)}
                    className={`px-2 py-2 border rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      status === s.val
                        ? s.activeCls
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {isElaboracao && (
                <p className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-[11px] text-slate-600">
                  Modo Em Elaboração ativo: campos definitivos como Chave SIGA, CNPJ e datas podem ser preenchidos na formalização.
                </p>
              )}
            </div>

            <div>
              <label className={LABEL_CLASS}>Modalidade do Instrumento *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTipoFormalizacao('CONTRATO_FORMAL')}
                  className={`p-3 border rounded-md text-left transition-colors cursor-pointer ${
                    tipoFormalizacao === 'CONTRATO_FORMAL'
                      ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 text-[#1E3A5F]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="block font-bold">Contrato Formal</span>
                  <span className="text-[11px] text-slate-500">
                    Instrumento assinado com número formal
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setTipoFormalizacao('NOTA_EMPENHO_FORCA_CONTRATO')}
                  className={`p-3 border rounded-md text-left transition-colors cursor-pointer ${
                    tipoFormalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO'
                      ? 'border-[#335C67] bg-[#335C67]/10 text-[#335C67]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="block font-bold">Nota de Empenho (Art. 95)</span>
                  <span className="text-[11px] text-slate-500">
                    Substitutivo de contrato (entrega imediata)
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Regime de Execução *</label>
                <select
                  name="tipo_contrato"
                  value={tipoContrato}
                  onChange={(e) => setTipoContrato(e.target.value as TipoContrato)}
                  className={INPUT_CLASS}
                >
                  <option value="CONTINUO">Contínuo</option>
                  <option value="ESCOPO">Escopo</option>
                </select>
              </div>

              <div>
                <label className={LABEL_CLASS}>Modalidade Licitatória *</label>
                <select
                  name="tipo_licitacao"
                  value={tipoLicitacao}
                  onChange={(e) => setTipoLicitacao(e.target.value as TipoLicitacao)}
                  className={INPUT_CLASS}
                >
                  <option value="PREGAO_ELETRONICO">Pregão Eletrônico</option>
                  <option value="DISPENSA_LICITACAO">Dispensa de Licitação</option>
                  <option value="INEXIGIBILIDADE">Inexigibilidade</option>
                  <option value="CONCORRENCIA">Concorrência</option>
                </select>
              </div>

              <div>
                <label className={LABEL_CLASS}>Emergencial (Art. 75, VIII) *</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEmergencial(false)}
                    className={`py-2 px-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                      !emergencial
                        ? 'bg-slate-800 border-slate-800 text-white'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Não
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmergencial(true)}
                    className={`py-2 px-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                      emergencial
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Sim
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bloco 2: Identificação e Contratada */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Identificação e Empresa Contratada
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>
                  Nº do Contrato {tipoFormalizacao === 'CONTRATO_FORMAL' && !isElaboracao ? '*' : '(Opcional)'}
                </label>
                <input
                  type="text"
                  name="numero_contrato"
                  defaultValue={contrato.numero_contrato || ''}
                  placeholder="Ex: 014/2026"
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Processo SEI-RJ *</label>
                <input
                  type="text"
                  name="processo_sei"
                  required
                  defaultValue={contrato.processo_sei}
                  placeholder="SEI-380001/000123/2026"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>
                  Chave SIGA {!isElaboracao ? '*' : '(Opcional)'}
                </label>
                <input
                  type="text"
                  name="chave_siga_contrato"
                  defaultValue={contrato.chave_siga_contrato}
                  placeholder="Ex: 2026001234"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>
                  CNPJ da Contratada {!isElaboracao ? '*' : '(Opcional)'}
                </label>
                <input
                  type="text"
                  name="contratada_cnpj"
                  defaultValue={contrato.contratada_cnpj}
                  placeholder="00.000.000/0001-00"
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>
                  Razão Social da Contratada {!isElaboracao ? '*' : '(Opcional)'}
                </label>
                <input
                  type="text"
                  name="contratada_razao_social"
                  defaultValue={contrato.contratada_razao_social}
                  placeholder="Razão Social completa"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Objeto do Instrumento *</label>
              <textarea
                name="objeto"
                rows={3}
                required
                defaultValue={contrato.objeto}
                placeholder="Descrição do objeto contratado..."
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {/* Bloco 3: Valores e Vigência Original */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              3. Valor Inicial, Publicação e Vigência Original
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>
                  Valor Inicial (R$) {!isElaboracao ? '*' : '(Estimado)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  name="valor_inicial"
                  defaultValue={contrato.valor_inicial}
                  className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>
                  Publicação PNCP / DOERJ {!isElaboracao ? '*' : ''}
                </label>
                <input
                  type="date"
                  name="data_publicacao_pncp"
                  defaultValue={contrato.data_publicacao_pncp}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>
                  Início da Vigência Original {!isElaboracao ? '*' : ''}
                </label>
                <input
                  type="date"
                  name="data_vigencia_inicio_original"
                  defaultValue={contrato.data_vigencia_inicio_original}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>
                  Término da Vigência Original {!isElaboracao ? '*' : ''}
                </label>
                <input
                  type="date"
                  name="data_vigencia_fim_original"
                  defaultValue={contrato.data_vigencia_fim_original}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start gap-2 text-[11px] text-slate-600">
              <Info className="w-4 h-4 text-[#335C67] shrink-0 mt-0.5" />
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  <strong>Valor Atualizado (via aditivos):</strong>{' '}
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatCurrency(contrato.valor_atualizado)}
                  </span>
                </span>
                <span>
                  <strong>Vigência Fim Atual:</strong>{' '}
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatDate(contrato.data_vigencia_fim_atual)}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Bloco 4: Observações */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
            <label className={LABEL_CLASS}>Observações Gerais</label>
            <textarea
              name="observacoes"
              rows={2}
              defaultValue={contrato.observacoes || ''}
              placeholder="Informações adicionais, despachos, notas internas..."
              className={INPUT_CLASS}
            />
          </div>

          {/* Botões */}
          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              disabled={isPending}
              className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-md transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 bg-[#1E3A5F] hover:bg-[#142842] text-white text-xs font-semibold rounded-md transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isPending ? 'Salvando alterações...' : 'Salvar Contrato'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
