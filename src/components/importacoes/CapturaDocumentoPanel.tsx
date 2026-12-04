'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Users,
  FileEdit,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { FileDropzone } from './FileDropzone';
import { extrairDocumentoAction } from '@/actions/captura-documento.actions';
import { createAlteracaoAction } from '@/actions/alteracoes.actions';
import { designarFiscalAction } from '@/actions/fiscais.actions';
import { createContratoAction, updateContratoAction } from '@/actions/contratos.actions';
import {
  calcularConsumoTeto,
  calcularValorDiferencaTermo,
} from '@/lib/contratos/aditivo-calc';
import { formatCurrency, formatPercent } from '@/lib/utils';
import type { DocumentoSugestoes } from '@/lib/import/types';
import type {
  FuncaoFiscal,
  StatusInstrumento,
  TipoAlteracao,
  TipoContrato,
  TipoInstrumento,
  TipoLicitacao,
} from '@/lib/types/database.types';

export interface ContratoResumoCaptura {
  id: string;
  numero_contrato: string | null;
  chave_siga_contrato: string;
  processo_sei: string;
  contratada_cnpj: string;
  contratada_razao_social: string;
  objeto: string;
  tipo_formalizacao: TipoInstrumento;
  tipo_contrato: TipoContrato;
  tipo_licitacao: TipoLicitacao;
  emergencial: boolean;
  valor_inicial: number;
  valor_atualizado: number;
  data_publicacao_pncp: string;
  data_vigencia_inicio_original: string;
  data_vigencia_fim_original: string;
  data_vigencia_fim_atual: string;
  ata_origem_id: string | null;
  observacoes: string | null;
  status: StatusInstrumento;
}

interface CapturaDocumentoPanelProps {
  contratoAtual?: ContratoResumoCaptura | null;
  contratosDisponiveis?: ContratoResumoCaptura[];
  onSaved?: () => void;
}

type CapturaTab = 'ALTERACAO' | 'FISCAIS' | 'CONTRATO';

interface FiscalEditRow {
  incluir: boolean;
  nome: string;
  id_funcional: string;
  funcao: FuncaoFiscal;
  portaria_designacao: string;
  data_publicacao_doerj: string;
  data_inicio: string;
  statusMsg?: string;
  statusOk?: boolean;
}

export function CapturaDocumentoPanel({
  contratoAtual,
  contratosDisponiveis = [],
  onSaved,
}: CapturaDocumentoPanelProps) {
  const router = useRouter();
  const [selectedContratoId, setSelectedContratoId] = useState<string>(
    contratoAtual?.id ?? ''
  );

  const contratoSelecionado =
    contratoAtual ??
    contratosDisponiveis.find((c) => c.id === selectedContratoId) ??
    null;

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [textoColado, setTextoColado] = useState('');
  const [textoExtraido, setTextoExtraido] = useState('');
  const [showTextoExtraido, setShowTextoExtraido] = useState(false);
  const [avisosExtracao, setAvisosExtracao] = useState<string[]>([]);
  const [evidencias, setEvidencias] = useState<DocumentoSugestoes['evidencias']>({});

  const [activeTab, setActiveTab] = useState<CapturaTab>('ALTERACAO');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [isExtracting, startExtract] = useTransition();
  const [isSaving, startSave] = useTransition();

  // Estado da aba Alteração Contratual
  const [altProcedimento, setAltProcedimento] = useState('');
  const [altProcessoSei, setAltProcessoSei] = useState(
    contratoSelecionado?.processo_sei ?? ''
  );
  const [altTipo, setAltTipo] = useState<TipoAlteracao>('ADITIVO_PRAZO');
  const [altAcrescimo, setAltAcrescimo] = useState<number>(0);
  const [altDataAssinatura, setAltDataAssinatura] = useState('');
  const [altVigInicio, setAltVigInicio] = useState('');
  const [altVigFim, setAltVigFim] = useState('');
  const [altDoerjData, setAltDoerjData] = useState('');
  const [altDoerjPagina, setAltDoerjPagina] = useState('');
  const [altJustificativa, setAltJustificativa] = useState('');
  const [isReforma50, setIsReforma50] = useState(false);

  // Estado da aba Fiscais
  const [fiscaisRows, setFiscaisRows] = useState<FiscalEditRow[]>([]);

  // Estado da aba Contrato
  const [ctTipoFormalizacao, setCtTipoFormalizacao] = useState<TipoInstrumento>(
    contratoSelecionado?.tipo_formalizacao ?? 'CONTRATO_FORMAL'
  );
  const [ctNumero, setCtNumero] = useState(contratoSelecionado?.numero_contrato ?? '');
  const [ctProcessoSei, setCtProcessoSei] = useState(
    contratoSelecionado?.processo_sei ?? ''
  );
  const [ctChaveSiga, setCtChaveSiga] = useState(
    contratoSelecionado?.chave_siga_contrato ?? ''
  );
  const [ctCnpj, setCtCnpj] = useState(contratoSelecionado?.contratada_cnpj ?? '');
  const [ctRazao, setCtRazao] = useState(
    contratoSelecionado?.contratada_razao_social ?? ''
  );
  const [ctObjeto, setCtObjeto] = useState(contratoSelecionado?.objeto ?? '');
  const [ctValorInicial, setCtValorInicial] = useState<number>(
    contratoSelecionado?.valor_inicial ?? 0
  );
  const [ctVigInicio, setCtVigInicio] = useState(
    contratoSelecionado?.data_vigencia_inicio_original ?? ''
  );
  const [ctVigFim, setCtVigFim] = useState(
    contratoSelecionado?.data_vigencia_fim_original ?? ''
  );
  const [ctPncp, setCtPncp] = useState(
    contratoSelecionado?.data_publicacao_pncp ?? ''
  );

  const isArt95 = contratoSelecionado?.tipo_formalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO';
  const isContinuo = (contratoSelecionado?.tipo_contrato ?? 'CONTINUO') === 'CONTINUO';
  const valorInicialContrato = Number(contratoSelecionado?.valor_inicial ?? 0);

  const valorDiferencaCalculado = calcularValorDiferencaTermo({
    tipo: altTipo,
    isContinuo,
    valorInicial: valorInicialContrato,
    acrescimo: altAcrescimo,
  });

  const tetoInfo = calcularConsumoTeto({
    tipo: altTipo,
    valorInicial: valorInicialContrato,
    acrescimo: altAcrescimo,
    limitePercentual: isReforma50 ? 50 : 25,
  });

  const handleSelectContrato = (newId: string) => {
    setSelectedContratoId(newId);
    const found = contratosDisponiveis.find((c) => c.id === newId) ?? null;
    if (found) {
      setCtTipoFormalizacao(found.tipo_formalizacao);
      setCtNumero(found.numero_contrato ?? '');
      setCtProcessoSei(found.processo_sei);
      setCtChaveSiga(found.chave_siga_contrato);
      setCtCnpj(found.contratada_cnpj);
      setCtRazao(found.contratada_razao_social);
      setCtObjeto(found.objeto);
      setCtValorInicial(found.valor_inicial);
      setCtVigInicio(found.data_vigencia_inicio_original);
      setCtVigFim(found.data_vigencia_fim_original);
      setCtPncp(found.data_publicacao_pncp);
      if (found.tipo_formalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO') {
        setAltTipo('APOSTILAMENTO');
      }
    }
  };

  const handleExtrair = () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const fd = new FormData();
    if (arquivo) fd.set('arquivo', arquivo);
    if (textoColado.trim()) fd.set('textoColado', textoColado);

    startExtract(async () => {
      const res = await extrairDocumentoAction(fd);
      if (!res.success || !res.sugestoes) {
        setErrorMessage(res.message || 'Falha na extração do documento.');
        return;
      }

      const sug = res.sugestoes;
      setTextoExtraido(res.textoExtraido ?? '');
      setAvisosExtracao(res.avisos ?? []);
      setEvidencias(sug.evidencias);
      setActiveTab(sug.tipoDetectado);

      // Preenche Alteração
      if (sug.alteracao.procedimento) setAltProcedimento(sug.alteracao.procedimento);
      if (sug.alteracao.processo_sei) setAltProcessoSei(sug.alteracao.processo_sei);
      if (sug.alteracao.tipo) {
        setAltTipo(isArt95 ? 'APOSTILAMENTO' : sug.alteracao.tipo);
      }
      if (sug.alteracao.valor_diferenca !== undefined) {
        setAltAcrescimo(sug.alteracao.valor_diferenca);
      }
      if (sug.alteracao.data_assinatura) setAltDataAssinatura(sug.alteracao.data_assinatura);
      if (sug.alteracao.vigencia_termo_inicio) {
        setAltVigInicio(sug.alteracao.vigencia_termo_inicio);
      }
      if (sug.alteracao.vigencia_termo_fim) setAltVigFim(sug.alteracao.vigencia_termo_fim);
      if (sug.alteracao.publicacao_doerj_data) {
        setAltDoerjData(sug.alteracao.publicacao_doerj_data);
      }
      if (sug.alteracao.publicacao_doerj_pagina) {
        setAltDoerjPagina(sug.alteracao.publicacao_doerj_pagina);
      }
      if (sug.alteracao.justificativa_resumo) {
        setAltJustificativa(sug.alteracao.justificativa_resumo);
      }

      // Preenche Fiscais
      const hoje = new Date().toISOString().split('T')[0];
      setFiscaisRows(
        sug.fiscais.map((f) => ({
          incluir: true,
          nome: f.nome,
          id_funcional: f.id_funcional,
          funcao: f.funcao,
          portaria_designacao: f.portaria_designacao || '',
          data_publicacao_doerj: f.data_publicacao_doerj || hoje,
          data_inicio: f.data_inicio || hoje,
        }))
      );

      // Preenche Contrato (mantendo existentes se já houver)
      if (sug.contrato.numero_contrato && !ctNumero) {
        setCtNumero(sug.contrato.numero_contrato);
      }
      if (sug.contrato.processo_sei && !ctProcessoSei) {
        setCtProcessoSei(sug.contrato.processo_sei);
      }
      if (sug.contrato.contratada_cnpj && !ctCnpj) {
        setCtCnpj(sug.contrato.contratada_cnpj);
      }
      if (sug.contrato.valor_inicial && !ctValorInicial) {
        setCtValorInicial(sug.contrato.valor_inicial);
      }
      if (sug.contrato.data_vigencia_inicio_original && !ctVigInicio) {
        setCtVigInicio(sug.contrato.data_vigencia_inicio_original);
      }
      if (sug.contrato.data_vigencia_fim_original && !ctVigFim) {
        setCtVigFim(sug.contrato.data_vigencia_fim_original);
      }
    });
  };

  const renderBadgeSugestao = (key: string) => {
    const ev = evidencias[key];
    if (!ev) return null;
    return (
      <span
        title={`Trecho detectado: "${ev.trecho}"`}
        className="ml-1.5 px-1.5 py-0.5 text-[9px] font-mono uppercase bg-[#335C67]/10 text-[#335C67] border border-[#335C67]/25 rounded-sm cursor-help"
      >
        sugerido · {ev.confianca}
      </span>
    );
  };

  const handleSaveAlteracao = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!contratoSelecionado) {
      setErrorMessage('Selecione um contrato destino para registrar a alteração contratual.');
      return;
    }

    const fd = new FormData();
    fd.set('contrato_id', contratoSelecionado.id);
    fd.set('procedimento', altProcedimento);
    fd.set('processo_sei', altProcessoSei);
    fd.set('tipo', isArt95 ? 'APOSTILAMENTO' : altTipo);
    fd.set('justificativa_resumo', altJustificativa);
    fd.set('valor_diferenca', String(valorDiferencaCalculado));
    if (altDataAssinatura) fd.set('data_assinatura', altDataAssinatura);
    if (altVigInicio) fd.set('vigencia_termo_inicio', altVigInicio);
    if (altVigFim) fd.set('vigencia_termo_fim', altVigFim);
    if (altDoerjData) fd.set('publicacao_doerj_data', altDoerjData);
    if (altDoerjPagina) fd.set('publicacao_doerj_pagina', altDoerjPagina);
    fd.set('em_elaboracao', 'false');

    startSave(async () => {
      const res = await createAlteracaoAction(fd);
      if (!res.success) {
        setErrorMessage(res.message || 'Erro ao registrar alteração contratual.');
        return;
      }
      setSuccessMessage(res.message || 'Alteração contratual salva com sucesso!');
      router.refresh();
      onSaved?.();
    });
  };

  const handleSaveFiscais = () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!contratoSelecionado) {
      setErrorMessage('Selecione um contrato destino para designar os fiscais.');
      return;
    }

    const selecionados = fiscaisRows.filter((f) => f.incluir);
    if (selecionados.length === 0) {
      setErrorMessage('Marque ao menos um servidor para designar.');
      return;
    }

    startSave(async () => {
      let okCount = 0;
      const updated = [...fiscaisRows];

      for (let i = 0; i < updated.length; i++) {
        const row = updated[i];
        if (!row.incluir) continue;

        const fd = new FormData();
        fd.set('contrato_id', contratoSelecionado.id);
        fd.set('nome', row.nome);
        fd.set('id_funcional', row.id_funcional);
        fd.set('funcao', row.funcao);
        fd.set('portaria_designacao', row.portaria_designacao);
        fd.set('data_publicacao_doerj', row.data_publicacao_doerj);
        fd.set('data_inicio', row.data_inicio);

        const res = await designarFiscalAction(fd);
        updated[i] = {
          ...row,
          statusOk: res.success,
          statusMsg: res.message || (res.success ? 'Designado' : 'Erro'),
        };
        if (res.success) okCount++;
      }

      setFiscaisRows(updated);
      if (okCount > 0) {
        setSuccessMessage(`${okCount} fiscal(is) designado(s) com sucesso!`);
        router.refresh();
        onSaved?.();
      } else {
        setErrorMessage('Nenhum fiscal pôde ser designado. Verifique os erros por linha.');
      }
    });
  };

  const handleSaveContrato = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const fd = new FormData();
    fd.set('tipo_formalizacao', ctTipoFormalizacao);
    fd.set('tipo_contrato', contratoSelecionado?.tipo_contrato ?? 'CONTINUO');
    fd.set('tipo_licitacao', contratoSelecionado?.tipo_licitacao ?? 'PREGAO_ELETRONICO');
    fd.set('emergencial', String(contratoSelecionado?.emergencial ?? false));
    if (ctNumero) fd.set('numero_contrato', ctNumero);
    fd.set('processo_sei', ctProcessoSei);
    fd.set('chave_siga_contrato', ctChaveSiga);
    fd.set('contratada_cnpj', ctCnpj);
    fd.set('contratada_razao_social', ctRazao);
    fd.set('objeto', ctObjeto);
    fd.set('valor_inicial', String(ctValorInicial));
    fd.set('data_publicacao_pncp', ctPncp);
    fd.set('data_vigencia_inicio_original', ctVigInicio);
    fd.set('data_vigencia_fim_original', ctVigFim);
    if (contratoSelecionado?.ata_origem_id) {
      fd.set('ata_origem_id', contratoSelecionado.ata_origem_id);
    }
    if (contratoSelecionado?.observacoes) {
      fd.set('observacoes', contratoSelecionado.observacoes);
    }
    fd.set('status', contratoSelecionado?.status ?? 'VIGENTE');

    startSave(async () => {
      const res = contratoSelecionado
        ? await updateContratoAction(contratoSelecionado.id, fd)
        : await createContratoAction(fd);
      if (!res.success) {
        setErrorMessage(res.message || 'Erro ao salvar instrumento contratual.');
        return;
      }
      setSuccessMessage(res.message || 'Instrumento contratual salvo com sucesso!');
      router.refresh();
      onSaved?.();
    });
  };

  return (
    <div className="space-y-5">
      {/* Seletor de Contrato quando usado no Hub */}
      {!contratoAtual && (
        <div className="bg-white border border-[#E2E8F0] p-4 rounded-sm space-y-1.5">
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-700">
            Instrumento de Destino
          </label>
          <select
            value={selectedContratoId}
            onChange={(e) => handleSelectContrato(e.target.value)}
            className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-sm text-xs font-mono text-slate-900"
          >
            <option value="">+ Novo instrumento contratual</option>
            {contratosDisponiveis.map((c) => (
              <option key={c.id} value={c.id}>
                {c.numero_contrato || 'Art. 95'} · {c.chave_siga_contrato} ·{' '}
                {c.contratada_razao_social}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Entrada do Documento */}
      <div className="bg-white border border-[#E2E8F0] p-5 rounded-sm space-y-4">
        <div className="border-b border-[#E2E8F0] pb-3">
          <h3 className="text-sm font-serif font-bold text-slate-900">
            1. Envio de Extrato, Termo Aditivo ou Publicação DOERJ
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Aceita arquivos <code className="font-mono">.pdf, .txt, .csv, .html, .json</code> ou texto colado.
            Os campos sugeridos permanecem totalmente editáveis para revisão humana.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <FileDropzone
            label="Arquivo de Documento / Extrato"
            helperText=".pdf (com camada de texto), .txt, .html, .csv, .json"
            accept=".pdf,.txt,.csv,.html,.htm,.json"
            file={arquivo}
            onFileChange={setArquivo}
          />
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Ou colar matéria do DOERJ / texto do extrato
            </label>
            <textarea
              rows={4}
              value={textoColado}
              onChange={(e) => setTextoColado(e.target.value)}
              placeholder="Cole aqui o texto da publicação do DOERJ, extrato de aditivo ou portaria de fiscalização..."
              className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-sm text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-sempi-plum"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleExtrair}
            disabled={(!arquivo && !textoColado.trim()) || isExtracting}
            className="px-4 py-2 bg-[#335C67] hover:bg-[#274851] disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 transition-colors cursor-pointer"
          >
            {isExtracting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>Extrair sugestões</span>
          </button>
        </div>

        {avisosExtracao.length > 0 && (
          <div className="border border-amber-300 bg-amber-50 p-3 rounded-sm text-xs text-amber-900">
            {avisosExtracao.map((a, i) => (
              <div key={i}>{a}</div>
            ))}
          </div>
        )}

        {textoExtraido && (
          <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-sm">
            <button
              type="button"
              onClick={() => setShowTextoExtraido(!showTextoExtraido)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <span>Texto extraído ({textoExtraido.length} caracteres)</span>
              {showTextoExtraido ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {showTextoExtraido && (
              <pre className="p-3 border-t border-[#E2E8F0] text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-48 overflow-y-auto bg-white">
                {textoExtraido}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Feedback */}
      {errorMessage && (
        <div className="border border-red-300 bg-red-50 text-red-900 p-3.5 rounded-sm flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>{errorMessage}</div>
        </div>
      )}
      {successMessage && (
        <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 p-3.5 rounded-sm flex items-start gap-2.5 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div>{successMessage}</div>
        </div>
      )}

      {/* Abas de Revisão Humana */}
      <div className="bg-white border border-[#E2E8F0] rounded-sm">
        <div className="flex flex-wrap border-b border-[#E2E8F0] bg-[#F8FAFC]">
          <button
            type="button"
            onClick={() => setActiveTab('ALTERACAO')}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-r border-[#E2E8F0] ${
              activeTab === 'ALTERACAO'
                ? 'bg-white text-sempi-plum border-b-2 border-b-sempi-plum'
                : 'text-slate-600'
            }`}
          >
            <FileEdit className="w-3.5 h-3.5" />
            <span>Alteração Contratual</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('FISCAIS')}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-r border-[#E2E8F0] ${
              activeTab === 'FISCAIS'
                ? 'bg-white text-sempi-plum border-b-2 border-b-sempi-plum'
                : 'text-slate-600'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Designação de Fiscais ({fiscaisRows.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('CONTRATO')}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-r border-[#E2E8F0] ${
              activeTab === 'CONTRATO'
                ? 'bg-white text-sempi-plum border-b-2 border-b-sempi-plum'
                : 'text-slate-600'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Dados do Contrato</span>
          </button>
        </div>

        <div className="p-5">
          {activeTab === 'ALTERACAO' && (
            <form onSubmit={handleSaveAlteracao} className="space-y-4">
              {isArt95 && (
                <div className="border border-amber-300 bg-amber-50 p-3 rounded-sm text-xs text-amber-900">
                  Instrumento Art. 95 (Nota de Empenho Substitutiva): Termos Aditivos bloqueados; apenas Apostilamento é permitido.
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipo de Alteração
                  </label>
                  <select
                    value={isArt95 ? 'APOSTILAMENTO' : altTipo}
                    onChange={(e) => setAltTipo(e.target.value as TipoAlteracao)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs bg-white"
                  >
                    <option value="ADITIVO_PRAZO" disabled={isArt95}>
                      Aditivo de Prazo
                    </option>
                    <option value="ADITIVO_VALOR" disabled={isArt95}>
                      Aditivo de Valor
                    </option>
                    <option value="ADITIVO_MISTO" disabled={isArt95}>
                      Aditivo Misto (Prazo + Valor)
                    </option>
                    <option value="APOSTILAMENTO">Apostilamento</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Procedimento {renderBadgeSugestao('procedimento')}
                  </label>
                  <input
                    type="text"
                    required
                    value={altProcedimento}
                    onChange={(e) => setAltProcedimento(e.target.value)}
                    placeholder="Ex: 2º Termo Aditivo"
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Processo SEI {renderBadgeSugestao('processo_sei')}
                  </label>
                  <input
                    type="text"
                    required
                    value={altProcessoSei}
                    onChange={(e) => setAltProcessoSei(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data de Assinatura
                  </label>
                  <input
                    type="date"
                    required
                    value={altDataAssinatura}
                    onChange={(e) => setAltDataAssinatura(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Início Nova Vigência {renderBadgeSugestao('vigencia')}
                  </label>
                  <input
                    type="date"
                    value={altVigInicio}
                    onChange={(e) => setAltVigInicio(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fim Nova Vigência
                  </label>
                  <input
                    type="date"
                    value={altVigFim}
                    onChange={(e) => setAltVigFim(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Acréscimo / Supressão (R$) {renderBadgeSugestao('valor')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={altAcrescimo}
                    onChange={(e) => setAltAcrescimo(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Publicação DOERJ (Data) {renderBadgeSugestao('publicacao_doerj_data')}
                  </label>
                  <input
                    type="date"
                    value={altDoerjData}
                    onChange={(e) => setAltDoerjData(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Página DOERJ {renderBadgeSugestao('publicacao_doerj_pagina')}
                  </label>
                  <input
                    type="text"
                    value={altDoerjPagina}
                    onChange={(e) => setAltDoerjPagina(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Justificativa / Resumo
                </label>
                <textarea
                  rows={2}
                  required
                  value={altJustificativa}
                  onChange={(e) => setAltJustificativa(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs"
                />
              </div>

              {/* Prévia de Cálculo Contínuo + Teto Art. 125 */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 rounded-sm space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono">
                    Valor diferença calculado:{' '}
                    <strong className="text-slate-900">
                      {formatCurrency(valorDiferencaCalculado)}
                    </strong>
                    {isContinuo && (altTipo === 'ADITIVO_PRAZO' || altTipo === 'ADITIVO_MISTO') && (
                      <span className="text-slate-500 ml-1">
                        (inclui renovação de {formatCurrency(valorInicialContrato)})
                      </span>
                    )}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isReforma50}
                      onChange={(e) => setIsReforma50(e.target.checked)}
                    />
                    <span>Reforma de edifício/equipamento (limite 50%)</span>
                  </label>
                </div>
                <div className="font-mono text-[11px] text-slate-700">
                  Consumo do teto legal (Art. 125):{' '}
                  <strong className={tetoInfo.estouraTeto ? 'text-red-700' : 'text-emerald-800'}>
                    {formatPercent(tetoInfo.percentualConsumo)}
                  </strong>{' '}
                  (teto: {formatCurrency(tetoInfo.tetoLegal)})
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-sempi-plum hover:bg-sempi-plum-hover disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Salvar Alteração Contratual</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'FISCAIS' && (
            <div className="space-y-4">
              {fiscaisRows.length === 0 ? (
                <div className="text-xs text-slate-500 font-mono py-6 text-center">
                  Nenhum servidor detectado ainda. Extraia uma portaria DOERJ ou adicione manualmente abaixo.
                </div>
              ) : (
                <div className="space-y-3">
                  {fiscaisRows.map((row, idx) => (
                    <div
                      key={idx}
                      className="border border-[#E2E8F0] bg-[#F8FAFC]/60 p-3 rounded-sm grid grid-cols-1 md:grid-cols-6 gap-2 items-end"
                    >
                      <label className="inline-flex items-center gap-2 text-xs font-semibold md:col-span-6">
                        <input
                          type="checkbox"
                          checked={row.incluir}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = { ...row, incluir: e.target.checked };
                            setFiscaisRows(next);
                          }}
                        />
                        <span>Incluir servidor #{idx + 1}</span>
                        {row.statusMsg && (
                          <span
                            className={`ml-2 text-[11px] font-mono ${
                              row.statusOk ? 'text-emerald-800' : 'text-red-700'
                            }`}
                          >
                            [{row.statusMsg}]
                          </span>
                        )}
                      </label>
                      <div className="md:col-span-2">
                        <label className="block text-[10px] font-mono uppercase text-slate-500">
                          Nome
                        </label>
                        <input
                          type="text"
                          value={row.nome}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = { ...row, nome: e.target.value };
                            setFiscaisRows(next);
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-[#E2E8F0] rounded-sm text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500">
                          ID Funcional
                        </label>
                        <input
                          type="text"
                          value={row.id_funcional}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = { ...row, id_funcional: e.target.value };
                            setFiscaisRows(next);
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-[#E2E8F0] rounded-sm text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500">
                          Função
                        </label>
                        <select
                          value={row.funcao}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = { ...row, funcao: e.target.value as FuncaoFiscal };
                            setFiscaisRows(next);
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-[#E2E8F0] rounded-sm text-xs"
                        >
                          <option value="GESTOR">Gestor</option>
                          <option value="FISCAL_TECNICO">Fiscal Técnico</option>
                          <option value="FISCAL_ADMINISTRATIVO">Fiscal Admin.</option>
                          <option value="SUPLENTE">Suplente</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500">
                          Portaria
                        </label>
                        <input
                          type="text"
                          value={row.portaria_designacao}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = { ...row, portaria_designacao: e.target.value };
                            setFiscaisRows(next);
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-[#E2E8F0] rounded-sm text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500">
                          Publicação DOERJ
                        </label>
                        <input
                          type="date"
                          value={row.data_publicacao_doerj}
                          onChange={(e) => {
                            const next = [...fiscaisRows];
                            next[idx] = {
                              ...row,
                              data_publicacao_doerj: e.target.value,
                              data_inicio: e.target.value,
                            };
                            setFiscaisRows(next);
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-[#E2E8F0] rounded-sm text-xs font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveFiscais}
                  disabled={isSaving || fiscaisRows.length === 0}
                  className="px-5 py-2 bg-sempi-plum hover:bg-sempi-plum-hover disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Designar Fiscais Selecionados</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'CONTRATO' && (
            <form onSubmit={handleSaveContrato} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipo de Formalização
                  </label>
                  <select
                    value={ctTipoFormalizacao}
                    onChange={(e) => setCtTipoFormalizacao(e.target.value as TipoInstrumento)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs bg-white"
                  >
                    <option value="CONTRATO_FORMAL">Contrato Formal</option>
                    <option value="NOTA_EMPENHO_FORCA_CONTRATO">
                      Empenho Art. 95
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Número do Contrato {renderBadgeSugestao('numero_contrato')}
                  </label>
                  <input
                    type="text"
                    value={ctNumero}
                    onChange={(e) => setCtNumero(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Processo SEI {renderBadgeSugestao('processo_sei')}
                  </label>
                  <input
                    type="text"
                    required
                    value={ctProcessoSei}
                    onChange={(e) => setCtProcessoSei(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Chave SIGA
                  </label>
                  <input
                    type="text"
                    required
                    value={ctChaveSiga}
                    onChange={(e) => setCtChaveSiga(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CNPJ Contratada {renderBadgeSugestao('contratada_cnpj')}
                  </label>
                  <input
                    type="text"
                    required
                    value={ctCnpj}
                    onChange={(e) => setCtCnpj(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Razão Social
                  </label>
                  <input
                    type="text"
                    required
                    value={ctRazao}
                    onChange={(e) => setCtRazao(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Objeto
                </label>
                <textarea
                  rows={2}
                  required
                  value={ctObjeto}
                  onChange={(e) => setCtObjeto(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Valor Inicial (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={ctValorInicial}
                    onChange={(e) => setCtValorInicial(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Publicação PNCP
                  </label>
                  <input
                    type="date"
                    required
                    value={ctPncp}
                    onChange={(e) => setCtPncp(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Início Vigência
                  </label>
                  <input
                    type="date"
                    required
                    value={ctVigInicio}
                    onChange={(e) => setCtVigInicio(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fim Vigência
                  </label>
                  <input
                    type="date"
                    required
                    value={ctVigFim}
                    onChange={(e) => setCtVigFim(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-sm text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-sempi-plum hover:bg-sempi-plum-hover disabled:opacity-50 text-white text-xs font-semibold uppercase tracking-wide rounded-sm flex items-center gap-2 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {contratoSelecionado ? 'Atualizar Contrato' : 'Cadastrar Novo Contrato'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
