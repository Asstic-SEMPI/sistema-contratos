'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { SlideOverDrawer } from '@/components/ui-ledger/SlideOverDrawer';
import { createAlteracaoAction, type AlteracaoActionResponse } from '@/actions/alteracoes.actions';
import {
  calcularConsumoTeto,
  calcularValorDiferencaTermo,
  calcularValorRenovacaoProporcional,
} from '@/lib/contratos/aditivo-calc';
import { formatCurrency, formatPercent } from '@/lib/utils';
import {
  Plus,
  AlertCircle,
  CheckCircle2,
  Calendar,
  DollarSign,
  Shuffle,
  FileText,
  AlertTriangle,
  Sparkles,
  Info,
} from 'lucide-react';
import type { TipoAlteracao, TipoInstrumento, TipoContrato } from '@/lib/types/database.types';

interface NovoAditivoDrawerProps {
  contratoId: string;
  tipoFormalizacao: TipoInstrumento;
  tipoContrato?: TipoContrato;
  valorInicial: number; // Valor Base Inicial (para teto de 25%)
  valorBaseRenovacao?: number; // Base do último termo aditivo (para renovação contínua)
  valorAtualizado: number;
  vigenciaFimAtual: string;
  vigenciaInicioOriginal?: string;
  vigenciaFimOriginal?: string;
}

export function NovoAditivoDrawer({
  contratoId,
  tipoFormalizacao,
  tipoContrato = 'CONTINUO',
  valorInicial,
  valorBaseRenovacao,
  valorAtualizado,
  vigenciaFimAtual,
  vigenciaInicioOriginal,
  vigenciaFimOriginal,
}: NovoAditivoDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const isArt95 = tipoFormalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO';
  const isContinuo = tipoContrato === 'CONTINUO';
  const baseRenovacao = valorBaseRenovacao ?? valorInicial;

  const [tipo, setTipo] = useState<TipoAlteracao>(isArt95 ? 'APOSTILAMENTO' : 'ADITIVO_PRAZO');
  // Para aditivo misto/valor: valor de acréscimo aditivado digitado pelo usuário
  const [acrescimoAditivado, setAcrescimoAditivado] = useState<number>(0);
  const [reajusteIndice, setReajusteIndice] = useState<boolean>(false);
  const [vigenciaInicio, setVigenciaInicio] = useState<string>(vigenciaFimAtual);
  const [novaDataFim, setNovaDataFim] = useState<string>('');
  const [renovacaoParcial, setRenovacaoParcial] = useState<boolean>(false);
  const [valorRenovacaoParcial, setValorRenovacaoParcial] = useState<number>(baseRenovacao);

  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<AlteracaoActionResponse | null>(null);
  const router = useRouter();

  const proporcional = calcularValorRenovacaoProporcional({
    baseCicloPadrao: baseRenovacao,
    vigenciaOriginalInicio: vigenciaInicioOriginal,
    vigenciaOriginalFim: vigenciaFimOriginal,
    vigenciaTermoInicio: vigenciaInicio,
    vigenciaTermoFim: novaDataFim,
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
    valorInicial,
    valorBaseRenovacao: baseRenovacao,
    acrescimo: acrescimoAditivado,
    renovacaoParcial,
    valorRenovacaoParcial,
  });

  const novoValorPrevisto = valorAtualizado + valorDiferencaTermo;

  // Teto Legal de 25% (Art. 125 da Lei 14.133/21) é SEMPRE sobre o Valor Base Inicial
  const {
    tetoLegal: tetoLegal25,
    valorQueConsomeTeto,
    percentualConsumo: percentualConsumoTeto,
    estouraTeto: estouraTeto25,
  } = calcularConsumoTeto({
    tipo,
    valorInicial,
    acrescimo: acrescimoAditivado,
    reajusteIndice,
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResult(null);

    const formData = new FormData(e.currentTarget);
    formData.set('contrato_id', contratoId);
    formData.set('tipo', tipo);
    // Envia o valor_diferenca total consolidado
    formData.set('valor_diferenca', String(valorDiferencaTermo));
    formData.set(
      'reajuste_indice',
      (tipo === 'ADITIVO_VALOR' || tipo === 'ADITIVO_MISTO') && reajusteIndice
        ? 'true'
        : 'false'
    );
    const isRenovacaoParcialAtiva =
      isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO') && renovacaoParcial;
    formData.set('renovacao_parcial', isRenovacaoParcialAtiva ? 'true' : 'false');
    if (isRenovacaoParcialAtiva) {
      formData.set('valor_renovacao_prazo', String(valorRenovacaoParcial));
    } else {
      formData.delete('valor_renovacao_prazo');
    }

    startTransition(async () => {
      const response = await createAlteracaoAction(formData);
      setResult(response);
      if (response.success) {
        setTimeout(() => {
          setIsOpen(false);
          router.refresh();
        }, 1200);
      }
    });
  };

  const exigePrazo = tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO';
  const exigeCampoAcrescimo = tipo === 'ADITIVO_VALOR' || tipo === 'ADITIVO_MISTO' || tipo === 'APOSTILAMENTO';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
          setResult(null);
          setAcrescimoAditivado(0);
          setReajusteIndice(false);
          setVigenciaInicio(vigenciaFimAtual);
          setNovaDataFim('');
          setRenovacaoParcial(false);
          setValorRenovacaoParcial(baseRenovacao);
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sempi-plum hover:bg-sempi-plum-hover text-white text-xs font-semibold uppercase tracking-wider rounded-lg shadow-xs transition-colors cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{isArt95 ? 'Novo Apostilamento' : 'Nova Alteração Contratual'}</span>
      </button>

      <SlideOverDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={isArt95 ? 'Lançar Apostilamento Contratual' : 'Registrar Alteração Contratual'}
        subtitle={`Instrumento ${tipoFormalizacao === 'CONTRATO_FORMAL' ? 'Formal' : 'Art. 95'} — Modalidade ${tipoContrato === 'CONTINUO' ? 'Contrato Contínuo' : 'Contrato de Escopo'}`}
        size="lg"
      >
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 text-xs">
          {/* Alertas e Mensagens de Feedback */}
          {result?.message && !result.success && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-start gap-2.5 shadow-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <span className="font-bold block">{result.message}</span>
                {result.errors && (
                  <ul className="list-disc list-inside mt-1 space-y-0.5 text-[11px]">
                    {Object.entries(result.errors).map(([field, errs]) => (
                      <li key={field}>{errs[0]}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {result?.success && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg flex items-center gap-2 shadow-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span className="font-bold">{result.message}</span>
            </div>
          )}

          {/* Banner Explicativo de Art. 95 se aplicável */}
          {isArt95 ? (
            <div className="p-3.5 bg-sempi-teal/10 border border-sempi-teal/30 text-sempi-teal rounded-lg leading-relaxed shadow-xs">
              ⚖️ <strong>Vedação do Art. 95 da Lei 14.133/21:</strong> Este instrumento foi formalizado exclusivamente por Nota de Empenho. É vedada a celebração de Termos Aditivos de Prazo ou de Valor. Somente <strong>Apostilamentos</strong> (reajuste por índice ou retificação de dotação) são admitidos.
            </div>
          ) : (
            /* Seleção do Tipo de Alteração Contratual */
            <div className="space-y-1.5">
              <label className="block font-semibold uppercase tracking-wider text-slate-700">
                Tipo de Alteração Contratual *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTipo('ADITIVO_PRAZO')}
                  className={`p-3 text-left border rounded-lg transition-all cursor-pointer ${
                    tipo === 'ADITIVO_PRAZO'
                      ? 'border-sempi-plum bg-sempi-plum/5 font-semibold text-sempi-plum shadow-xs ring-1 ring-sempi-plum/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-sempi-plum" />
                    <span className="text-xs font-bold">1. Aditivo de Prazo</span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-normal leading-tight">
                    {isContinuo
                      ? 'Prorroga a vigência e replica o Valor Base para o novo ciclo anual.'
                      : 'Prorrogação de vigência sem alteração de valor.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTipo('ADITIVO_VALOR')}
                  className={`p-3 text-left border rounded-lg transition-all cursor-pointer ${
                    tipo === 'ADITIVO_VALOR'
                      ? 'border-sempi-plum bg-sempi-plum/5 font-semibold text-sempi-plum shadow-xs ring-1 ring-sempi-plum/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <DollarSign className="w-3.5 h-3.5 text-sempi-plum" />
                    <span className="text-xs font-bold">2. Aditivo de Valor</span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-normal leading-tight">
                    Acréscimo ou supressão quantitativa/qualitativa (sem alterar vigência).
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTipo('ADITIVO_MISTO')}
                  className={`p-3 text-left border rounded-lg transition-all cursor-pointer ${
                    tipo === 'ADITIVO_MISTO'
                      ? 'border-sempi-plum bg-sempi-plum/5 font-semibold text-sempi-plum shadow-xs ring-1 ring-sempi-plum/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Shuffle className="w-3.5 h-3.5 text-sempi-plum" />
                    <span className="text-xs font-bold">3. Aditivo Misto</span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-normal leading-tight">
                    {isContinuo
                      ? 'Prorroga vigência (replica base) e adiciona acréscimo de valor.'
                      : 'Prorrogação de prazo concomitante com alteração de valor.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTipo('APOSTILAMENTO')}
                  className={`p-3 text-left border rounded-lg transition-all cursor-pointer ${
                    tipo === 'APOSTILAMENTO'
                      ? 'border-sempi-teal bg-sempi-teal/5 font-semibold text-sempi-teal shadow-xs ring-1 ring-sempi-teal/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <FileText className="w-3.5 h-3.5 text-sempi-teal" />
                    <span className="text-xs font-bold">4. Apostilamento</span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-normal leading-tight">
                    Reajuste por índice oficial (IPCA/IGP-M) ou alteração de dados.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* Identificação do Procedimento e Processo SEI */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                Nome do Procedimento *
              </label>
              <input
                type="text"
                name="procedimento"
                required
                placeholder={isArt95 ? 'Ex: 1º Apostilamento' : tipo === 'APOSTILAMENTO' ? 'Ex: 1º Apostilamento' : 'Ex: 1º Termo Aditivo'}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none transition-all"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                Processo SEI-RJ *
              </label>
              <input
                type="text"
                name="processo_sei"
                required
                placeholder="SEI-150001/000789/2026"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Chave SIGA do Termo Aditivo (Opcional)
            </label>
            <input
              type="text"
              name="chave_siga_termo"
              placeholder="SIGA-TA-2026-00012"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none transition-all"
            />
          </div>

          {/* Justificativa Resumo */}
          <div>
            <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Justificativa Resumida / Parecer Jurídico *
            </label>
            <textarea
              name="justificativa_resumo"
              required
              rows={2}
              placeholder="Fundamentação fática e legal (Art. 106, 107 ou 124 da Lei 14.133/21, Parecer PGE nº...)"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none transition-all resize-none"
            />
          </div>

          {/* Data de Assinatura */}
          <div>
            <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Data da Assinatura do Instrumento *
            </label>
            <input
              type="date"
              name="data_assinatura"
              required
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none transition-all"
            />
          </div>

          {/* Bloco de Vigência (Aditivo de Prazo ou Misto) */}
          {exigePrazo && (
            <div className="p-4 border border-slate-200 bg-slate-50/70 rounded-xl space-y-3 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wider text-sempi-plum flex items-center gap-1.5">
                <Calendar className="w-4 h-4" />
                <span>Prorrogação de Vigência</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                    Início da Nova Vigência *
                  </label>
                  <input
                    type="date"
                    name="vigencia_termo_inicio"
                    value={vigenciaInicio}
                    onChange={(e) => setVigenciaInicio(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                    Término da Nova Vigência *
                  </label>
                  <input
                    type="date"
                    name="vigencia_termo_fim"
                    value={novaDataFim}
                    required
                    onChange={(e) => setNovaDataFim(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
                  />
                </div>
              </div>

              {isContinuo && proporcional?.ehPeriodoInferior && !renovacaoParcial && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 space-y-2">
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

          {/* Bloco de Regra de Contrato Contínuo por Prazo */}
          {isContinuo && tipo === 'ADITIVO_PRAZO' && (
            <div className="p-4 bg-sempi-plum/5 border border-sempi-plum/20 rounded-xl space-y-3 shadow-xs">
              <div className="flex items-center gap-2 text-sempi-plum font-bold text-xs">
                <Sparkles className="w-4 h-4" />
                <span>Regra de Contrato Contínuo — Renovação de Valor por Prazo</span>
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed font-sans">
                Conforme Art. 106 e 107 da Lei 14.133/21, a prorrogação integral replica a <strong>Base de Renovação ({formatCurrency(baseRenovacao)})</strong>. Para períodos menores que o pactuado, ative a renovação parcial abaixo.
              </p>

              <label className="flex items-start gap-2.5 p-2.5 bg-white border border-slate-200 rounded-md cursor-pointer hover:border-sempi-plum/40 transition-colors">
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
                  className="mt-0.5 rounded border-slate-300 text-sempi-plum focus:ring-sempi-plum"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold text-slate-800 block">
                    Renovação por período inferior ao padrão pactuado (valor proporcional / customizado)
                  </span>
                  <span className="text-slate-500">
                    Preserva a base anual integral ({formatCurrency(baseRenovacao)}) para futuras renovações sem distorcer o teto de 25%.
                  </span>
                </div>
              </label>

              {renovacaoParcial && (
                <div className="p-3 bg-white border border-sempi-plum/20 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block font-semibold uppercase tracking-wider text-slate-700 text-[11px]">
                      Valor da Parcela de Renovação (R$) *
                    </label>
                    {proporcional && (
                      <button
                        type="button"
                        onClick={() => setValorRenovacaoParcial(proporcional.valorSugerido)}
                        className="text-[10px] font-semibold text-sempi-teal hover:underline cursor-pointer"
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
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs font-bold focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
                  />
                  {proporcional && (
                    <div className="text-[10px] font-mono text-slate-500">
                      Proporção pelas datas: {proporcional.diasTermo} de {proporcional.diasPadrao} dias ({formatPercent(proporcional.percentualPeriodo)}) · Sugerido: {formatCurrency(proporcional.valorSugerido)}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-white p-2.5 rounded-lg border border-sempi-plum/10">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">
                    {renovacaoParcial ? 'Parcela Parcial Aplicada:' : 'Valor Base Replicado:'}
                  </span>
                  <span className="font-bold text-sempi-plum">+ {formatCurrency(parcelaRenovacaoPrazo)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Novo Global Atualizado:</span>
                  <span className="font-bold text-slate-900">{formatCurrency(novoValorPrevisto)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Bloco de Acréscimo Aditivado (Misto, Valor ou Apostilamento) */}
          {exigeCampoAcrescimo && (
            <div className="p-4 border border-slate-200 bg-slate-50/70 rounded-xl space-y-3.5 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wider text-sempi-plum flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4" />
                  <span>
                    {tipo === 'ADITIVO_MISTO'
                      ? 'Acréscimo Aditivado (Alteração de Valor)'
                      : 'Variação de Valor Contratual'}
                  </span>
                </div>
                {isContinuo && tipo === 'ADITIVO_MISTO' && (
                  <span className="text-[10px] font-mono text-sempi-teal font-bold bg-sempi-teal/10 px-2 py-0.5 rounded-full border border-sempi-teal/20">
                    Base + Acréscimo
                  </span>
                )}
              </div>

              {isContinuo && tipo === 'ADITIVO_MISTO' && (
                <div className="space-y-2.5">
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg text-xs space-y-1 font-mono">
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {renovacaoParcial
                          ? '1. Parcela de Renovação Parcial de Prazo:'
                          : '1. Parcela de Renovação de Prazo (Base Contínua):'}
                      </span>
                      <span className="font-bold text-slate-900">+ {formatCurrency(parcelaRenovacaoPrazo)}</span>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-2.5 bg-white border border-slate-200 rounded-md cursor-pointer hover:border-sempi-plum/40 transition-colors">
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
                      className="mt-0.5 rounded border-slate-300 text-sempi-plum focus:ring-sempi-plum"
                    />
                    <div className="text-[11px] leading-snug">
                      <span className="font-semibold text-slate-800 block">
                        Renovação por período inferior ao padrão pactuado (valor proporcional / customizado)
                      </span>
                      <span className="text-slate-500">
                        Permite informar uma parcela de renovação menor que {formatCurrency(baseRenovacao)} sem afetar a apuração do acréscimo no teto de 25%.
                      </span>
                    </div>
                  </label>

                  {renovacaoParcial && (
                    <div className="p-3 bg-white border border-sempi-plum/20 rounded-lg space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block font-semibold uppercase tracking-wider text-slate-700 text-[11px]">
                          Valor da Parcela de Renovação (R$) *
                        </label>
                        {proporcional && (
                          <button
                            type="button"
                            onClick={() => setValorRenovacaoParcial(proporcional.valorSugerido)}
                            className="text-[10px] font-semibold text-sempi-teal hover:underline cursor-pointer"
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
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs font-bold focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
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
                <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                  {tipo === 'ADITIVO_MISTO' ? '2. Valor do Acréscimo Aditivado (R$) *' : 'Valor da Diferença (R$) *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="Ex: 45000.00 (ou negativo para supressão)"
                  onChange={(e) => setAcrescimoAditivado(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs font-bold focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  {tipo === 'ADITIVO_MISTO'
                    ? `Informe apenas o acréscimo/reajuste além da renovação (base: ${formatCurrency(baseRenovacao)}).`
                    : 'Valores positivos indicam acréscimo/reajuste. Valores negativos indicam supressão.'}
                </span>
              </div>

              {(tipo === 'ADITIVO_VALOR' || tipo === 'ADITIVO_MISTO') && (
                <label className="flex items-start gap-2.5 p-2.5 bg-white border border-slate-200 rounded-md cursor-pointer hover:border-[#1E3A5F]/40 transition-colors">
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
                      Marque esta opção quando a variação de valor decorrer de aplicação de índice (IPCA, IGPM, etc.), nos termos do Art. 136 da Lei nº 14.133/2021.
                    </span>
                  </div>
                </label>
              )}
            </div>
          )}

          {/* Painel Consolidado de Impacto Financeiro e Teto de 25% */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2.5 shadow-xs font-mono text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-[11px] uppercase tracking-wider font-bold text-slate-600 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-sempi-plum" />
                <span>Demonstrativo Contábil do Termo Aditivo</span>
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                Base: {formatCurrency(valorInicial)}
              </span>
            </div>

            <div className="space-y-1.5 text-slate-700">
              <div className="flex justify-between">
                <span className="text-slate-500">Valor Atualizado Vigente Anterior:</span>
                <span className="font-bold">{formatCurrency(valorAtualizado)}</span>
              </div>

              {isContinuo && (tipo === 'ADITIVO_PRAZO' || tipo === 'ADITIVO_MISTO') && (
                <div className="flex justify-between text-sempi-teal font-semibold">
                  <span>
                    {renovacaoParcial
                      ? '(+) Renovação Prazo Parcial (Proporcional):'
                      : '(+) Renovação Prazo Contínuo (Base Último Termo):'}
                  </span>
                  <span>+ {formatCurrency(parcelaRenovacaoPrazo)}</span>
                </div>
              )}

              {(tipo === 'ADITIVO_MISTO' || tipo === 'ADITIVO_VALOR' || tipo === 'APOSTILAMENTO') && acrescimoAditivado !== 0 && (
                <div className="flex justify-between text-sempi-plum font-semibold">
                  <span>{acrescimoAditivado > 0 ? '(+) Acréscimo Aditivado:' : '(-) Supressão Aditivada:'}</span>
                  <span>{acrescimoAditivado > 0 ? '+' : ''}{formatCurrency(acrescimoAditivado)}</span>
                </div>
              )}

              <div className="flex justify-between font-bold border-t border-slate-200 pt-2 text-sm text-slate-900">
                <span className="text-sempi-plum">Novo Valor Global Atualizado:</span>
                <span className="text-sempi-plum">{formatCurrency(novoValorPrevisto)}</span>
              </div>
            </div>

            {/* Cálculo de Teto de 25% (Sempre em cima do Valor Base) */}
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500">Teto Legal 25% sobre o Valor Base (Art. 125):</span>
                <span className="font-semibold text-slate-800">{formatCurrency(tetoLegal25)}</span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500">Consumo Deste Aditivo no Teto de 25%:</span>
                <span className={`font-bold ${estouraTeto25 ? 'text-status-anomalia' : 'text-sempi-teal'}`}>
                  {formatPercent(percentualConsumoTeto)} ({formatCurrency(valorQueConsomeTeto)})
                </span>
              </div>

              {estouraTeto25 && (
                <div className="mt-2 p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-[10px] flex items-start gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Atenção: O acréscimo aditivado de {formatCurrency(valorQueConsomeTeto)} excede o limite legal de 25% sobre o Valor Base de {formatCurrency(valorInicial)} (Art. 125 da Lei 14.133/21). Exige justificativa formal de excepcionalidade.
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Publicações Oficiais */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                Data DOERJ
              </label>
              <input
                type="date"
                name="publicacao_doerj_data"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                Página DOERJ
              </label>
              <input
                type="text"
                name="publicacao_doerj_pagina"
                placeholder="Ex: 14"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
                Data PNCP
              </label>
              <input
                type="date"
                name="publicacao_pncp_data"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none"
              />
            </div>
          </div>

          {/* Observações */}
          <div>
            <label className="block font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Observações Adicionais
            </label>
            <textarea
              name="observacoes"
              rows={2}
              placeholder="Informações complementares de dotação ou processo..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-sempi-plum focus:ring-1 focus:ring-sempi-plum/20 outline-none resize-none"
            />
          </div>

          {/* Botões de Ação */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold uppercase tracking-wider text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="px-5 py-2 bg-sempi-plum hover:bg-sempi-plum-hover text-white text-xs font-semibold uppercase tracking-wider rounded-lg shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isPending ? 'Gravando no Banco...' : 'Confirmar e Salvar Aditivo'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </>
  );
}
