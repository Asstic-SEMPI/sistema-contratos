import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  extrairSugestoesDoerj,
  normalizeDoerjText,
} from '../src/lib/import/documento-extractor';
import {
  fetchIoerjPublicationFullText,
  searchIoerjLive,
  type IoerjSearchHit,
} from '../src/lib/import/ioerj-client';
import { stripAccents } from '../src/lib/import/text-normalize';
import type { DoerjRegistro } from '../src/lib/import/types';
import type {
  TipoAlteracao,
  TipoInstrumento,
} from '../src/lib/types/database.types';

interface ContratoRow {
  id: string;
  tipo_formalizacao: TipoInstrumento;
  numero_contrato: string | null;
  processo_sei: string;
  chave_siga_contrato: string;
  contratada_cnpj: string;
  contratada_razao_social: string;
  objeto: string;
  valor_inicial: number;
  data_publicacao_pncp: string;
  data_vigencia_inicio_original: string;
  data_vigencia_fim_original: string;
}

interface AlteracaoRow {
  id: string;
  contrato_id: string;
  procedimento: string;
  publicacao_doerj_data: string | null;
  publicacao_doerj_pagina: string | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function loadEnvLocal(): Record<string, string> {
  const envPath = path.join(process.cwd(), '.env.local');
  const raw = fs.readFileSync(envPath, 'utf-8');
  const env: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    env[k] = v;
  }
  return env;
}

function normalizeProc(val: string | null | undefined): string {
  return stripAccents(val ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isolateContractSubblock(
  rawText: string,
  numeroContrato: string | null,
  processoSei: string
): string {
  const text = normalizeDoerjText(rawText);
  const seiCore = processoSei.replace(/^SEI[-\s]*/i, '').trim();
  const seiMatches = text.match(/\d{6}\/\d{6}\/\d{4}/g) ?? [];
  const uniqueSeis = new Set(seiMatches);

  if (uniqueSeis.size <= 1) {
    return text;
  }

  // Tenta isolar por seção iniciada por Termo de Apostilamento / Termo Aditivo / Extrato
  const chunks = text.split(/(?=\n\s*:?\s*\d+[º°o]?\s*Termo\s+(?:de\s+)?(?:Apostilamento|Aditivo))/i);
  if (chunks.length > 1) {
    const found = chunks.find(
      (c) =>
        (seiCore && c.includes(seiCore)) ||
        (numeroContrato && c.includes(numeroContrato))
    );
    if (found && found.trim().length >= 60) {
      return found.trim();
    }
  }

  return text;
}

async function main(): Promise<void> {
  const env = loadEnvLocal();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY ausentes em .env.local');
  }

  const supabase = createClient(url, anonKey);
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'admin@sempi.com',
    password: 'Admin@Sempi2026!',
  });
  if (authErr || !authData.user) {
    throw new Error(`Falha de autenticação: ${authErr?.message ?? 'Usuário nulo'}`);
  }
  console.log(`✅ Autenticado como ${authData.user.email}`);

  const { data: rawContratos, error: ctErr } = await supabase
    .from('contratos')
    .select(
      'id, tipo_formalizacao, numero_contrato, processo_sei, chave_siga_contrato, contratada_cnpj, contratada_razao_social, objeto, valor_inicial, data_publicacao_pncp, data_vigencia_inicio_original, data_vigencia_fim_original'
    )
    .order('numero_contrato', { ascending: true });
  if (ctErr) throw new Error(`Erro ao carregar contratos: ${ctErr.message}`);

  const { data: rawAlts, error: altErr } = await supabase
    .from('alteracoes_contratuais')
    .select('id, contrato_id, procedimento, publicacao_doerj_data, publicacao_doerj_pagina');
  if (altErr) throw new Error(`Erro ao carregar alteracoes_contratuais: ${altErr.message}`);

  const contratos = (rawContratos ?? []) as ContratoRow[];
  const altsPorContrato = new Map<string, AlteracaoRow[]>();
  for (const a of (rawAlts ?? []) as AlteracaoRow[]) {
    const list = altsPorContrato.get(a.contrato_id) ?? [];
    list.push(a);
    altsPorContrato.set(a.contrato_id, list);
  }

  console.log(`\n🔎 Iniciando sincronização ao vivo no IOERJ para ${contratos.length} contratos...\n`);

  let contratosComHits = 0;
  let contratosAtualizados = 0;
  let alteracoesInseridas = 0;
  let alteracoesPendentes = 0;
  const contratosParaReclassificar = new Set<string>();

  for (const ct of contratos) {
    const label = `${ct.numero_contrato || 'Art.95'} (${ct.processo_sei})`;
    let hits: IoerjSearchHit[] = [];
    try {
      hits = await searchIoerjLive(ct.processo_sei, 'TODAS');
    } catch (err) {
      console.log(`❌ ${label}: erro na busca IOERJ -> ${err instanceof Error ? err.message : String(err)}`);
      await sleep(600);
      continue;
    }

    if (hits.length === 0) {
      console.log(`⚪ ${label}: nenhuma publicação dos 3 tipos encontrada no IOERJ.`);
      await sleep(500);
      continue;
    }

    contratosComHits++;
    // Ordem cronológica para processar Contrato Inicial -> Aditivos/Termos
    const orderedHits = [...hits].sort((a, b) => {
      const da = a.data_publicacao ?? '9999-99-99';
      const db = b.data_publicacao ?? '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return a.id_registro - b.id_registro;
    });

    console.log(`📄 ${label}: ${orderedHits.length} publicação(ões) encontrada(s) no IOERJ`);

    const existingAlts = altsPorContrato.get(ct.id) ?? [];
    let ctUpdatedThisRound = false;

    for (const hit of orderedHits) {
      let fullText = '';
      try {
        const res = await fetchIoerjPublicationFullText(hit.view_path, hit.id_registro);
        fullText = isolateContractSubblock(res.fullText || hit.snippet, ct.numero_contrato, ct.processo_sei);
      } catch (err) {
        console.log(
          `   ⚠️ [Id ${hit.id_registro}] falha ao baixar PDF (${err instanceof Error ? err.message : String(err)}), usando snippet.`
        );
        fullText = hit.snippet;
      }

      const registro: DoerjRegistro = {
        tabela: hit.tabela,
        id_registro: hit.id_registro,
        tipo: hit.tipo,
        data_publicacao: hit.data_publicacao,
        ano: hit.ano,
        texto: fullText,
        arquivo_origem: hit.pagina ? `DOERJ pág. ${hit.pagina}` : null,
        imported_at: null,
        pagina: hit.pagina,
        url_origem: hit.url_origem,
        view_path: hit.view_path,
      };

      const sug = extrairSugestoesDoerj(registro);

      // Passo A: Enriquecer cadastro do contrato (somente placeholders / campos vazios)
      if (hit.tabela === 'extrato_instrumento_contratual' && !ctUpdatedThisRound) {
        const patch: Record<string, string | number> = {};

        const isCnpjPlaceholder = !ct.contratada_cnpj || /^0+$/.test(ct.contratada_cnpj.replace(/\D/g, ''));
        const isObjetoPlaceholder =
          !ct.objeto || /a\s+complementar|sem\s+objeto|objeto\s+nao\s+informado/i.test(ct.objeto);
        const isVigPlaceholder =
          ct.data_vigencia_inicio_original === '2026-01-01' &&
          ct.data_vigencia_fim_original === '2026-12-31';

        if (isCnpjPlaceholder && sug.contrato.contratada_cnpj && /^\d{14}$/.test(sug.contrato.contratada_cnpj)) {
          patch.contratada_cnpj = sug.contrato.contratada_cnpj;
        }
        if (isObjetoPlaceholder && sug.contrato.objeto && sug.contrato.objeto.length >= 15) {
          patch.objeto = sug.contrato.objeto;
        }
        if (Number(ct.valor_inicial) <= 0 && sug.contrato.valor_inicial && sug.contrato.valor_inicial > 0) {
          patch.valor_inicial = sug.contrato.valor_inicial;
        }
        if (
          isVigPlaceholder &&
          sug.contrato.data_vigencia_inicio_original &&
          sug.contrato.data_vigencia_fim_original &&
          sug.contrato.data_vigencia_fim_original >= sug.contrato.data_vigencia_inicio_original
        ) {
          patch.data_vigencia_inicio_original = sug.contrato.data_vigencia_inicio_original;
          patch.data_vigencia_fim_original = sug.contrato.data_vigencia_fim_original;
        }
        if (sug.contrato.data_publicacao_pncp && ct.data_publicacao_pncp === '2026-01-01') {
          patch.data_publicacao_pncp = sug.contrato.data_publicacao_pncp;
        }

        if (Object.keys(patch).length > 0) {
          const { error: updErr } = await supabase
            .from('contratos')
            .update(patch)
            .eq('id', ct.id);
          if (updErr) {
            console.log(`   ⚠️ Falha ao atualizar cadastro de ${label}: ${updErr.message}`);
          } else {
            ctUpdatedThisRound = true;
            contratosAtualizados++;
            contratosParaReclassificar.add(ct.id);
            console.log(
              `   ✏️ Cadastro enriquecido (${Object.keys(patch).join(', ')})`
            );
          }
        }
      }

      // Passo B: Inserir alterações contratuais (Termo Aditivo / Termo de Apostilamento)
      if (hit.tabela === 'extrato_termo_aditivo' || hit.tabela === 'extrato_termo') {
        if (ct.tipo_formalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO' && hit.tabela === 'extrato_termo_aditivo') {
          console.log(`   ⏭️ [Id ${hit.id_registro}] Contrato Art. 95 não aceita Termo Aditivo; ignorado.`);
          continue;
        }

        let tipoAlt: TipoAlteracao =
          sug.alteracao.tipo ??
          (hit.tabela === 'extrato_termo' ? 'APOSTILAMENTO' : 'ADITIVO_PRAZO');
        if (ct.tipo_formalizacao === 'NOTA_EMPENHO_FORCA_CONTRATO') {
          tipoAlt = 'APOSTILAMENTO';
        }

        let proc =
          sug.alteracao.procedimento?.trim() ||
          `${hit.tabela === 'extrato_termo' ? 'Apostilamento' : 'Termo Aditivo'} DOERJ #${hit.id_registro}`;

        const jaExiste = existingAlts.some(
          (a) =>
            normalizeProc(a.procedimento) === normalizeProc(proc) ||
            (hit.data_publicacao &&
              a.publicacao_doerj_data === hit.data_publicacao &&
              (!hit.pagina || a.publicacao_doerj_pagina === hit.pagina))
        );
        if (jaExiste) {
          console.log(`   ✓ [${proc} · Id ${hit.id_registro}] já registrado.`);
          continue;
        }

        // Garantir unicidade se procedimento já usado por outra data
        if (existingAlts.some((a) => normalizeProc(a.procedimento) === normalizeProc(proc))) {
          proc = `${proc} (DOERJ #${hit.id_registro})`;
        }

        let vigIni = sug.alteracao.vigencia_termo_inicio ?? null;
        let vigFim = sug.alteracao.vigencia_termo_fim ?? null;
        const valDif = Number(sug.alteracao.valor_diferenca ?? 0);

        if ((tipoAlt === 'ADITIVO_PRAZO' || tipoAlt === 'ADITIVO_MISTO') && (!vigIni || !vigFim || vigFim < vigIni)) {
          if (valDif !== 0) {
            tipoAlt = 'ADITIVO_VALOR';
            vigIni = null;
            vigFim = null;
          } else {
            alteracoesPendentes++;
            console.log(
              `   ⏸️ [${proc} · Id ${hit.id_registro}] sem datas explícitas de vigência para ${tipoAlt}; mantido para revisão manual no dossiê.`
            );
            continue;
          }
        }

        const payload = {
          contrato_id: ct.id,
          procedimento: proc.slice(0, 80),
          processo_sei: (sug.alteracao.processo_sei || ct.processo_sei).slice(0, 35),
          tipo: tipoAlt,
          justificativa_resumo: (
            sug.alteracao.justificativa_resumo ||
            `Extrato publicado no DOERJ em ${hit.data_publicacao ?? 'data não informada'} (Id ${hit.id_registro}).`
          ).slice(0, 500),
          valor_diferenca: valDif,
          data_assinatura: sug.alteracao.data_assinatura ?? hit.data_publicacao ?? null,
          vigencia_termo_inicio: vigIni,
          vigencia_termo_fim: vigFim,
          publicacao_doerj_data: hit.data_publicacao ?? null,
          publicacao_doerj_pagina: hit.pagina ? hit.pagina.slice(0, 20) : null,
        };

        const { data: insData, error: insErr } = await supabase
          .from('alteracoes_contratuais')
          .insert(payload)
          .select('id, contrato_id, procedimento, publicacao_doerj_data, publicacao_doerj_pagina')
          .single();

        if (insErr) {
          alteracoesPendentes++;
          console.log(`   ⚠️ [${proc} · Id ${hit.id_registro}] não inserido: ${insErr.message}`);
        } else if (insData) {
          existingAlts.push(insData as AlteracaoRow);
          alteracoesInseridas++;
          contratosParaReclassificar.add(ct.id);
          console.log(
            `   ➕ Inserido [${proc}] (${tipoAlt}, valor=${valDif}, vig=${vigIni ?? '—'}..${vigFim ?? '—'}, DOERJ ${hit.data_publicacao ?? '—'})`
          );
        }
      }

      await sleep(250);
    }

    await sleep(600);
  }

  // Passo C: Reclassificar empenhos dos contratos que tiveram vigência/alterações atualizadas
  if (contratosParaReclassificar.size > 0) {
    console.log(
      `\n🔄 Reclassificando empenhos (trg_classifica_empenho) em ${contratosParaReclassificar.size} contrato(s)...`
    );
    const ids = Array.from(contratosParaReclassificar);
    const { data: emps } = await supabase
      .from('financeiro_empenhos')
      .select('id, data_referencia_vigencia')
      .in('contrato_id', ids);

    for (const emp of emps ?? []) {
      await supabase
        .from('financeiro_empenhos')
        .update({ data_referencia_vigencia: emp.data_referencia_vigencia })
        .eq('id', emp.id);
    }
  }

  // Resumo final do banco
  const { data: finalContratos } = await supabase
    .from('contratos')
    .select('id, valor_inicial, valor_atualizado');
  const { data: finalAlts } = await supabase
    .from('alteracoes_contratuais')
    .select('id, tipo');
  const { data: finalEmps } = await supabase
    .from('financeiro_empenhos')
    .select('id, vinculo_automatico_detectado');

  const somaInicial = (finalContratos ?? []).reduce((a, r) => a + Number(r.valor_inicial ?? 0), 0);
  const somaAtual = (finalContratos ?? []).reduce((a, r) => a + Number(r.valor_atualizado ?? 0), 0);
  const vinculos = (finalEmps ?? []).reduce<Record<string, number>>((acc, e) => {
    const k = String(e.vinculo_automatico_detectado ?? 'N/A');
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

  console.log('\n📊 Resumo da Atualização via IOERJ:');
  console.log(`   - Contratos verificados: ${contratos.length}`);
  console.log(`   - Contratos com publicações encontradas no IOERJ: ${contratosComHits}`);
  console.log(`   - Contratos com cadastro enriquecido nesta execução: ${contratosAtualizados}`);
  console.log(`   - Alterações contratuais inseridas nesta execução: ${alteracoesInseridas}`);
  console.log(`   - Alterações pendentes para revisão manual: ${alteracoesPendentes}`);
  console.log(`   - Total de alterações no banco agora: ${(finalAlts ?? []).length}`);
  console.log(`   - Soma Valor Inicial dos contratos:    R$ ${somaInicial.toFixed(2)}`);
  console.log(`   - Soma Valor Atualizado dos contratos: R$ ${somaAtual.toFixed(2)}`);
  console.log(`   - Vínculos dos empenhos: ${JSON.stringify(vinculos)}`);
}

main().catch((err) => {
  console.error('❌ Erro fatal na sincronização IOERJ:', err);
  process.exit(1);
});
