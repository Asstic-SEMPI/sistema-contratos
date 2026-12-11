'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { updateAlteracaoAction, type AlteracaoActionResponse } from '@/actions/alteracoes.actions';
import {
  calcularConsumoTeto,
  calcularValorDiferencaTermo,
  calcularValorRenovacaoProporcional,
} from '@/lib/contratos/aditivo-calc';
import { formatCurrency, formatPercent } from '@/lib/utils';
import {
  Edit3,
  AlertCircle,
  CheckCircle2,
  Calendar,
  DollarSign,
  AlertTriangle,
  Info,
  Sparkles,
} from 'lucide-react';
import type { Database, TipoAlteracao, TipoContrato } from '@/lib/types/database.types';

type AlteracaoRow = Database['public']['Tables']['alteracoes_contratuais']['Row'];

interface EditarAditivoDrawerProps {
  alteracao: AlteracaoRow;
  contratoId: string;
  tipoContrato?: TipoContrato;
  valorInicialContrato: number;
  valorBaseRenovacao?: number;
  valorAtualizadoContrato: number;
  dataVigenciaFimAtual: string;
  vigenciaInicioOriginal?: string;
  vigenciaFimOriginal?: string;
  isInstrumentoArt95?: boolean;
  triggerButton?: React.ReactNode;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/20 transition-colors';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';

export function EditarAditivoDrawer({
  alteracao,
  contratoId,
  tipoContrato = 'CONTINUO',
  valorInicialContrato,
  valorBaseRenovacao,
  valorAtualizadoContrato,
  vigenciaInicioOriginal,
  vigenciaFimOriginal,
  isInstrumentoArt95 = false,
  triggerButton,
}: EditarAditivoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<AlteracaoActionResponse | null>(null);

  const isContinuo = tipoContrato === 'CONTINUO';
  const baseRenovacao = valorBaseRenovacao ?? valorInicialContrato;
  const [tipo, setTipo] = useState<TipoAlteracao>(alteracao.tipo);
  const [finalidadeApostilamento, setFinalidadeApostilamento] = useState<
    'REAJUSTE_PRECO' | 'ALTERACAO_DADOS_CONTRATUAIS' | 'OUTROS'
  >('REAJUSTE_PRECO');

  const isLegacyParcial =
    isContinuo &&
    alteracao.tipo === 'ADITIVO_PRAZO' &&
    !alteracao.renovacao_parcial &&
    Number(alteracao.valor_diferenca) > 0 &&
    Math.abs(Number(alteracao.valor_diferenca) - baseRenovacao) > 0.01;

  const initialRenovacaoParcial = Boolean(alteracao.renovacao_parcial) || isLegacyParcial;
  const initialValorRenovacaoParcial =
    alteracao.valor_renovacao_prazo != null
      ? Number(alteracao.valor_renovacao_prazo)
      : isLegacyParcial
        ? Number(alteracao.valor_diferenca)
        : baseRenovacao;

  const computeInitialAcrescimo = (t: TipoAlteracao) =>
    isContinuo && t === 'ADITIVO_MISTO'
      ? Math.max(
          0,
          Number(alteracao.valor_diferenca) -
            (initialRenovacaoParcial ? initialValorRenovacaoParcial : baseRenovacao)
        )
      : Number(alteracao.valor_diferenca);

  const [acrescimoAditivado, setAcrescimoAditivado] = useState<number>(
    computeInitialAcrescimo(alteracao.tipo)
  );
  const [reajusteIndice, setReajusteIndice] = useState<boolean>(
    Boolean(alteracao.reajuste_indice)
  );
  const [renovacaoParcial, setRenovacaoParcial] = useState<boolean>(initialRenovacaoParcial);
  const [valorRenovacaoParcial, setValorRenovacaoParcial] = useState<number>(
    initialValorRenovacaoParcial
  );
  const [vigenciaInicio, setVigenciaInicio] = useState<string>(
    alteracao.vigencia_termo_inicio ? alteracao.vigencia_termo_inicio.split('T')[0] : ''
  );
  const [vigenciaFim, setVigenciaFim] = useState<string>(
    alteracao.vigencia_termo_fim ? alteracao.vigencia_termo_fim.split('T')[0] : ''
  );
  const router = useRouter();

  const handleOpen = () => {
    setResult(null);
    setTipo(alteracao.tipo);
    setAcrescimoAditivado(computeInitialAcrescimo(alteracao.tipo));
    setReajusteIndice(Boolean(alteracao.reajuste_indice));
    setRenovacaoParcial(initialRenovacaoParcial);
    setValorRenovacaoParcial(initialValorRenovacaoParcial);
    setVigenciaInicio(
      alteracao.vigencia_termo_inicio ? alteracao.vigencia_termo_inicio.split('T')[0] : ''
    );
    setVigenciaFim(
      alteracao.vigencia_termo_fim ? alteracao.vigencia_termo_fim.split('T')[0] : ''
    );
    setIsOpen(true);
  };

  const proporcional = calcularValorRenovacaoProporcional({
    baseCicloPadrao: baseRenovacao,
    vigenciaOriginalInicio: vigenciaInicioOriginal,
    vigenciaOriginalFim: vigenciaFimOriginal,
    vigenciaTermoInicio: vigenciaInicio,
    vigenciaTermoFim: vigenciaFim,
  });

  const parcelaRenovacaoPrazo =
    isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO')
      ? renovacaoParcial
        ? valorRenovacaoParcial
        : baseRenovacao
      : 0;

  const valorDiferencaTermo = calcularValorDiferencaTermo({
    tipo,
    isContinuo,
    valorInicial: valorInicialContrato,
    valorBaseRenovacao: baseRenovacao,
    acrescimo: acrescimoAditivado,
    renovacaoParcial,
    valorRenovacaoParcial,
  });

  const diferencaLiquidaDesteUpdate = valorDiferencaTermo - Number(alteracao.valor_diferenca);
  const novoValorPrevistoContrato = valorAtualizadoContrato + diferencaLiquidaDesteUpdate;

  const {
    tetoLegal: tetoLegal25,
    valorQueConsomeTeto,
    percentualConsumo: percentualConsumoTeto,
    estouraTeto: estouraTeto25,
  } = calcularConsumoTeto({
    tipo,
    valorInicial: valorInicialContrato,
    acrescimo: acrescimoAditivado,
    reajusteIndice,
  });

  const exigePrazo = tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO';
  const exigeCampoAcrescimo =
    tipo === 'ADITIVO_VALOR' || tipo === 'ADITIVO_MISTO' || tipo === 'APOSTILAMENTO';

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);
    formData.set('contrato_id', contratoId);
    const tipoFinal = isInstrumentoArt95 ? 'APOSTILAMENTO' : tipo;
    formData.set('tipo', tipoFinal);
    formData.set('em_elaboracao', 'false');
    formData.set('valor_diferenca', String(valorDiferencaTermo));
    formData.set(
      'reajuste_indice',
      (tipoFinal === 'ADITIVO_VALOR' || tipoFinal === 'ADITIVO_MISTO') && reajusteIndice
        ? 'true'
        : 'false'
    );
    const isRenovacaoParcialAtiva =
      isContinuo && (tipoFinal === 'ADITIVO_PRAZO' || tipoFinal === 'ADITIVO_MISTO') && renovacaoParcial;
    formData.set('renovacao_parcial', isRenovacaoParcialAtiva ? 'true' : 'false');
    if (isRenovacaoParcialAtiva) {
      formData.set('valor_renovacao_prazo', String(valorRenovacaoParcial));
    } else {
      formData.delete('valor_renovacao_prazo');
    }

    if (tipo === 'APOSTILAMENTO') {
      formData.set('finalidade_apostilamento', finalidadeApostilamento);
    }

    startTransition(async () => {
      const response = await updateAlteracaoAction(alteracao.id, formData);
      setResult(response);
      if (response.success) {
        setTimeout(() => {
          setIsOpen(false);
          router.refresh();
        }, 1000);
      }
    });
  };

  const tiposAlteracao: Array<{ value: TipoAlteracao; label: string }> = [
    { value: 'ADITIVO_PRAZO', label: 'Aditivo de Prazo' },
    { value: 'ADITIVO_VALOR', label: 'Aditivo de Valor' },
    { value: 'ADITIVO_MISTO', label: 'Aditivo Misto (Prazo + Valor)' },
    { value: 'APOSTILAMENTO', label: 'Apostilamento' },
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
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-50 border border-slate-300 rounded-md text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
        >
          <Edit3 className="w-3 h-3 text-[#1E3A5F]" />
          <span>Editar</span>
        </button>
      )}

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`Editar ${alteracao.procedimento}`}
        subtitle={`Instrumento ${isInstrumentoArt95 ? 'Art. 95 (NE)' : 'Contrato Formal'} · ${isContinuo ? 'Contrato Contínuo' : 'Contrato de Escopo'}`}
        size="lg"
      >
        <form
          key={`${alteracao.id}-${alteracao.updated_at}`}
          onSubmit={handleSubmit}
          className="space-y-4 text-xs"
        >
          {result && (
            <div
              className={`p-3.5 border rounded-md text-xs flex items-start gap-2.5 ${
                result.success
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              {result.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">{result.message}</p>
                {result.errors && (
                  <ul className="mt-1 list-disc list-inside space-y-0.5 text-[11px]">
                    {Object.entries(result.errors).map(([campo, errs]) => (
                      <li key={campo}>
                        <strong className="capitalize">{campo.replace('_', ' ')}:</strong>{' '}
                        {errs.join(', ')}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Bloco 1: Identificação e Tipo */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Identificação e Tipo da Alteração
            </h3>

            <div>
              <label className={LABEL_CLASS}>Tipo de Alteração Contratual *</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {tiposAlteracao.map((opt) => {
                  const disabled = isInstrumentoArt95 && opt.value !== 'APOSTILAMENTO';
                  const active = tipo === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={disabled}
                      onClick={() => setTipo(opt.value)}
                      className={`px-2.5 py-2 border rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {tipo === 'APOSTILAMENTO' && (
                <div className="mt-2.5">
                  <label className={LABEL_CLASS}>Finalidade do Apostilamento</label>
                  <select
                    value={finalidadeApostilamento}
                    onChange={(e) =>
                      setFinalidadeApostilamento(
                        e.target.value as 'REAJUSTE_PRECO' | 'ALTERACAO_DADOS_CONTRATUAIS' | 'OUTROS'
                      )
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="REAJUSTE_PRECO">Reajuste / Repactuação de Preço</option>
                    <option value="ALTERACAO_DADOS_CONTRATUAIS">
                      Alteração de Dados / Dotação / Fonte de Recurso
                    </option>
                    <option value="OUTROS">Outras alterações por Apostilamento</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Nome do Procedimento *</label>
                <input
                  type="text"
                  name="procedimento"
                  required
                  defaultValue={alteracao.procedimento}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Processo SEI-RJ *</label>
                <input
                  type="text"
                  name="processo_sei"
                  required
                  defaultValue={alteracao.processo_sei}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Chave SIGA do Termo</label>
                <input
                  type="text"
                  name="chave_siga_termo"
                  defaultValue={alteracao.chave_siga_termo || ''}
                  placeholder="Opcional"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data de Assinatura *</label>
                <input
                  type="date"
                  name="data_assinatura"
                  required
                  defaultValue={
                    alteracao.data_assinatura ? alteracao.data_assinatura.split('T')[0] : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Justificativa Resumida / Objeto *</label>
              <textarea
                name="justificativa_resumo"
                required
                rows={2}
                defaultValue={alteracao.justificativa_resumo}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {/* Bloco 2: Vigência (quando Prazo ou Misto) */}
          {exigePrazo && (
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F] flex items-center gap-1.5">
                <Calendar className="w-4 h-4" />
                <span>2. Prorrogação de Vigência</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Início da Vigência do Aditivo *</label>
                  <input
                    type="date"
                    name="vigencia_termo_inicio"
                    required
                    value={vigenciaInicio}
                    onChange={(e) => setVigenciaInicio(e.target.value)}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Término da Vigência do Aditivo *</label>
                  <input
                    type="date"
                    name="vigencia_termo_fim"
                    required
                    value={vigenciaFim}
                    onChange={(e) => setVigenciaFim(e.target.value)}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {isContinuo && proporcional?.ehPeriodoInferior && !renovacaoParcial && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-amber-900 space-y-2">
                  <div className="flex items-start gap-2 text-[11px] leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Período inferior ao ciclo padrão detectado:</strong> A prorrogação informada possui{' '}
                      <strong>{proporcional.diasTermo} dias</strong> ({formatPercent(proporcional.percentualPeriodo)} do ciclo original de{' '}
                      {proporcional.diasPadrao} dias). Você pode aplicar o valor proporcional em vez do valor integral da base.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRenovacaoParcial(true);
                      setValorRenovacaoParcial(proporcional.valorSugerido);
                    }}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold rounded-md transition-colors cursor-pointer"
                  >
                    Aplicar valor proporcional ({formatCurrency(proporcional.valorSugerido)})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Bloco 3: Valores */}
          {isContinuo && tipo === 'ADITIVO_PRAZO' && (
            <div className="p-4 bg-[#1E3A5F]/5 border border-[#1E3A5F]/20 rounded-md space-y-3">
              <div className="flex items-center gap-2 text-[#1E3A5F] font-bold text-xs">
                <Sparkles className="w-4 h-4" />
                <span>Regra de Contrato Contínuo — Renovação do Valor Base</span>
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">
                O aditivo de prazo integral em serviço contínuo adiciona a Base de Renovação vigente (
                <strong>{formatCurrency(baseRenovacao)}</strong>). Para prorrogações por período inferior ao pactuado, ative a renovação parcial abaixo.
              </p>

              <label className="flex items-start gap-2.5 p-2.5 bg-white border border-slate-200 rounded-md cursor-pointer hover:border-[#1E3A5F]/40 transition-colors">
                <input
                  type="checkbox"
                  checked={renovacaoParcial}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRenovacaoParcial(checked);
                    if (checked && valorRenovacaoParcial === baseRenovacao && proporcional?.ehPeriodoInferior) {
                      setValorRenovacaoParcial(proporcional.valorSugerido);
                    }
                  }}
                  className="mt-0.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold text-slate-800 block">
                    Renovação por período inferior ao padrão pactuado (valor proporcional / customizado)
                  </span>
                  <span className="text-slate-500">
                    Preserva a base anual integral ({formatCurrency(baseRenovacao)}) para os termos seguintes.
                  </span>
                </div>
              </label>

              {renovacaoParcial && (
                <div className="p-3 bg-white border border-slate-200 rounded-md space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={LABEL_CLASS}>Valor da Parcela de Renovação (R$) *</label>
                    {proporcional && (
                      <button
                        type="button"
                        onClick={() => setValorRenovacaoParcial(proporcional.valorSugerido)}
                        className="text-[10px] font-semibold text-[#335C67] hover:underline cursor-pointer"
                      >
                        Calcular proporcional pelas datas ({proporcional.diasTermo}/{proporcional.diasPadrao} dias)
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valorRenovacaoParcial}
                    onChange={(e) => setValorRenovacaoParcial(parseFloat(e.target.value) || 0)}
                    className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
                  />
                  {proporcional && (
                    <div className="text-[10px] font-mono text-slate-500">
                      Proporção pelas datas: {proporcional.diasTermo} de {proporcional.diasPadrao} dias ({formatPercent(proporcional.percentualPeriodo)}) · Sugerido: {formatCurrency(proporcional.valorSugerido)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {exigeCampoAcrescimo && (
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F] flex items-center gap-1.5">
                <DollarSign className="w-4 h-4" />
                <span>
                  {tipo === 'ADITIVO_MISTO'
                    ? 'Acréscimo Aditivado (Além da Renovação)'
                    : 'Valor da Alteração (R$)'}
                </span>
              </div>
              {isContinuo && tipo === 'ADITIVO_MISTO' && (
                <div className="space-y-2.5">
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono flex justify-between text-slate-700">
                    <span>
                      {renovacaoParcial
                        ? 'Renovação Parcial de Prazo:'
                        : 'Renovação de Prazo (Base Último Termo):'}
                    </span>
                    <span className="font-bold text-slate-900">
                      + {formatCurrency(parcelaRenovacaoPrazo)}
                    </span>
                  </div>

                  <label className="flex items-start gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-md cursor-pointer hover:border-[#1E3A5F]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={renovacaoParcial}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRenovacaoParcial(checked);
                        if (checked && valorRenovacaoParcial === baseRenovacao && proporcional?.ehPeriodoInferior) {
                          setValorRenovacaoParcial(proporcional.valorSugerido);
                        }
                      }}
                      className="mt-0.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                    />
                    <div className="text-[11px] leading-snug">
                      <span className="font-semibold text-slate-800 block">
                        Renovação por período inferior ao padrão pactuado (valor proporcional / customizado)
                      </span>
                      <span className="text-slate-500">
                        Separa o valor proporcional de prazo sem afetar o cálculo do acréscimo no teto de 25%.
                      </span>
                    </div>
                  </label>

                  {renovacaoParcial && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className={LABEL_CLASS}>Valor da Parcela de Renovação (R$) *</label>
                        {proporcional && (
                          <button
                            type="button"
                            onClick={() => setValorRenovacaoParcial(proporcional.valorSugerido)}
                            className="text-[10px] font-semibold text-[#335C67] hover:underline cursor-pointer"
                          >
                            Calcular proporcional pelas datas ({proporcional.diasTermo}/{proporcional.diasPadrao} dias)
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={valorRenovacaoParcial}
                        onChange={(e) => setValorRenovacaoParcial(parseFloat(e.target.value) || 0)}
                        className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
                      />
                      {proporcional && (
                        <div className="text-[10px] font-mono text-slate-500">
                          Proporção pelas datas: {proporcional.diasTermo} de {proporcional.diasPadrao} dias ({formatPercent(proporcional.percentualPeriodo)}) · Sugerido: {formatCurrency(proporcional.valorSugerido)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className={LABEL_CLASS}>
                  {tipo === 'ADITIVO_MISTO'
                    ? 'Acréscimo Aditivado (R$) *'
                    : 'Valor da Diferença (R$) *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={acrescimoAditivado}
                  onChange={(e) => setAcrescimoAditivado(parseFloat(e.target.value) || 0)}
                  className={`${INPUT_CLASS} font-mono tabular-nums font-bold`}
                />
              </div>
              {(tipo === 'ADITIVO_VALOR' || tipo === 'ADITIVO_MISTO') && (
                <label className="flex items-start gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-md cursor-pointer hover:border-[#1E3A5F]/40 transition-colors">
                  <input
                    type="checkbox"
                    checked={reajusteIndice}
                    onChange={(e) => setReajusteIndice(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                  />
                  <div className="text-[11px] leading-snug">
                    <span className="font-semibold text-slate-800 block">
                      Reajuste por índice oficial / repactuação (não consome o teto de 25%)
                    </span>
                    <span className="text-slate-500">
                      Marque esta opção quando a variação de valor decorrer de índice (IPCA, IGPM, etc.), nos termos do Art. 136 da Lei nº 14.133/2021.
                    </span>
                  </div>
                </label>
              )}
            </div>
          )}

          {/* Bloco 4: Publicação Oficial (DOERJ / PNCP) e Observações */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Publicação Oficial (DOERJ / PNCP) e Observações
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Data Publicação DOERJ</label>
                <input
                  type="date"
                  name="publicacao_doerj_data"
                  defaultValue={
                    alteracao.publicacao_doerj_data
                      ? alteracao.publicacao_doerj_data.split('T')[0]
                      : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Página DOERJ</label>
                <input
                  type="text"
                  name="publicacao_doerj_pagina"
                  defaultValue={alteracao.publicacao_doerj_pagina || ''}
                  placeholder="Ex: 55"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Data Publicação PNCP</label>
                <input
                  type="date"
                  name="publicacao_pncp_data"
                  defaultValue={
                    alteracao.publicacao_pncp_data
                      ? alteracao.publicacao_pncp_data.split('T')[0]
                      : ''
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>Observações</label>
              <textarea
                name="observacoes"
                rows={2}
                defaultValue={alteracao.observacoes || ''}
                placeholder="Notas adicionais sobre o termo..."
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {/* Demonstrativo Contábil */}
          <div className="p-4 bg-white border border-slate-200 rounded-md space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-sans font-bold text-slate-700 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#1E3A5F]" />
                <span>Resumo Contábil</span>
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                Base: {formatCurrency(valorInicialContrato)}
              </span>
            </div>

            <div className="flex justify-between font-bold text-slate-900">
              <span>Valor Total Deste Termo:</span>
              <span className="text-[#1E3A5F]">{formatCurrency(valorDiferencaTermo)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Novo Valor Global do Contrato:</span>
              <span>{formatCurrency(novoValorPrevistoContrato)}</span>
            </div>
            <div className="flex justify-between text-[11px] pt-1 border-t border-slate-100">
              <span className="text-slate-500">Consumo no Teto Legal 25% (Art. 125):</span>
              <span
                className={`font-bold ${
                  estouraTeto25 ? 'text-rose-700' : 'text-[#335C67]'
                }`}
              >
                {formatPercent(percentualConsumoTeto)} ({formatCurrency(valorQueConsomeTeto)})
              </span>
            </div>

            {estouraTeto25 && (
              <div className="mt-2 p-2.5 bg-rose-50 border border-rose-200 rounded-md text-rose-800 text-[11px] flex items-start gap-1.5 font-sans font-semibold">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  Atenção: o acréscimo de {formatCurrency(valorQueConsomeTeto)} excede o teto legal de 25% ({formatCurrency(tetoLegal25)}).
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="px-5 py-2 bg-[#1E3A5F] hover:bg-[#142842] text-white text-xs font-semibold rounded-md disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isPending ? 'Salvando...' : 'Salvar Alteração'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
