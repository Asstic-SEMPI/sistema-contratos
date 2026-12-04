import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decodeBuffer, detectDelimiter, parseDelimited } from '../src/lib/import/csv-parser';
import {
  parseContratosPlanilha,
  type ExistingContratoSnapshot,
} from '../src/lib/import/contratos-planilha';
import { parseSiafeEmpenhosRows } from '../src/lib/import/siafe-empenhos';
import { parseSiafeExecucaoRows } from '../src/lib/import/siafe-execucao';
import {
  computeFinanceiroDiff,
  matchContratoByChaveSiga,
  type SnapshotContrato,
  type SnapshotEmpenho,
} from '../src/lib/import/financeiro-diff';
import { computePreviewHash, stableStringify } from '../src/lib/import/hash';
import { createHash } from 'node:crypto';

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

async function limparTabela(supabase: SupabaseClient, tabela: string): Promise<void> {
  const { error } = await supabase
    .from(tabela)
    .delete()
    .neq('id', '00000000-0000-0000-0000-000000000000');
  if (error) {
    throw new Error(`Falha ao limpar tabela ${tabela}: ${error.message} (${error.code ?? 'no-code'})`);
  }
}

async function carregarSnapshotFinanceiro(
  supabase: SupabaseClient,
  parsedStep1: ReturnType<typeof parseSiafeEmpenhosRows>,
  parsedStep2: ReturnType<typeof parseSiafeExecucaoRows>
): Promise<{ contratos: SnapshotContrato[]; empenhos: SnapshotEmpenho[] }> {
  const { data: rawContratos, error: contratosErr } = await supabase
    .from('contratos')
    .select(
      'id, chave_siga_contrato, processo_sei, contratada_cnpj, numero_contrato, status, data_vigencia_inicio_original, data_vigencia_fim_original, alteracoes_contratuais(id, procedimento, tipo, vigencia_termo_inicio, vigencia_termo_fim)'
    );

  if (contratosErr) {
    throw new Error(`Erro ao consultar contratos: ${contratosErr.message}`);
  }

  const contratos = (rawContratos ?? []) as unknown as SnapshotContrato[];
  const contratosCasadosIds = new Set<string>();
  const nesParaBuscar = new Set<string>();

  for (const orig of parsedStep1.originais) {
    nesParaBuscar.add(orig.numero_nota_empenho);
    const m = matchContratoByChaveSiga(orig.chave_siga_norm, contratos);
    if (m.contrato) contratosCasadosIds.add(m.contrato.id);
  }
  for (const evt of parsedStep1.eventos) {
    nesParaBuscar.add(evt.numero_ne_original);
  }
  for (const ne of parsedStep2.nesPresentes) {
    nesParaBuscar.add(ne);
  }

  const empenhosMap = new Map<string, SnapshotEmpenho>();
  const selectEmpenho =
    '*, financeiro_empenhos_eventos(*), financeiro_liquidacoes(*), atas_consumo_empenhos(id)';

  const neList = Array.from(nesParaBuscar);
  for (let i = 0; i < neList.length; i += 200) {
    const chunk = neList.slice(i, i + 200);
    const { data: rowsEmp, error: empErr } = await supabase
      .from('financeiro_empenhos')
      .select(selectEmpenho)
      .in('numero_nota_empenho', chunk);
    if (empErr) {
      throw new Error(`Erro ao buscar empenhos por NE: ${empErr.message}`);
    }
    for (const r of (rowsEmp ?? []) as unknown as SnapshotEmpenho[]) {
      empenhosMap.set(r.id, r);
    }
  }

  const contratoIdsList = Array.from(contratosCasadosIds);
  for (let i = 0; i < contratoIdsList.length; i += 200) {
    const chunk = contratoIdsList.slice(i, i + 200);
    const { data: rowsEmp, error: empErr } = await supabase
      .from('financeiro_empenhos')
      .select(selectEmpenho)
      .in('contrato_id', chunk);
    if (empErr) {
      throw new Error(`Erro ao buscar empenhos por contrato: ${empErr.message}`);
    }
    for (const r of (rowsEmp ?? []) as unknown as SnapshotEmpenho[]) {
      empenhosMap.set(r.id, r);
    }
  }

  return {
    contratos,
    empenhos: Array.from(empenhosMap.values()),
  };
}

async function main(): Promise<void> {
  const env = loadEnvLocal();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Variáveis NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY ausentes em .env.local');
  }

  const supabase = createClient(url, anonKey);
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'admin@sempi.com',
    password: 'Admin@Sempi2026!',
  });

  if (authErr || !authData.user) {
    throw new Error(`Falha de autenticação: ${authErr?.message ?? 'Usuário nulo'}`);
  }
  console.log(`✅ Autenticado como ${authData.user.email} (${authData.user.id})`);

  // 1. Limpeza das tabelas operacionais (preservando logins/perfis_usuarios e audit/importacoes_lotes append-only)
  console.log('\n🧹 Limpando tabelas operacionais em ordem de FK...');
  const ordemLimpeza = [
    'atas_consumo_empenhos',
    'financeiro_liquidacoes',
    'financeiro_empenhos_eventos',
    'financeiro_empenhos',
    'contrato_fiscais',
    'alteracoes_contratuais',
    'contratos',
    'atas_itens',
    'atas_registro_preco',
  ];
  for (const tabela of ordemLimpeza) {
    await limparTabela(supabase, tabela);
    console.log(`   - ${tabela}: limpa`);
  }

  const { count: perfisCount, error: perfisErr } = await supabase
    .from('perfis_usuarios')
    .select('*', { count: 'exact', head: true });
  if (perfisErr) throw new Error(`Erro ao verificar perfis_usuarios: ${perfisErr.message}`);
  console.log(`   - perfis_usuarios preservados: ${perfisCount ?? 0}`);

  // 2. Upload 1: Planilha/CSV de Contratos Vigentes SEMPI
  console.log('\n📄 [Arquivo 1] Lendo scripts/fixtures/reais/contratos_vigentes_sempi.csv...');
  const contratosBuf = new Uint8Array(
    fs.readFileSync(path.join(process.cwd(), 'scripts/fixtures/reais/contratos_vigentes_sempi.csv'))
  );
  const contratosDec = decodeBuffer(contratosBuf);
  const firstNonEmpty = contratosDec.text
    .split(/\r?\n/)
    .find((l) => l.trim().length > 0) ?? '';
  const delimContratos = detectDelimiter(firstNonEmpty);
  const rowsContratos = parseDelimited(contratosDec.text, delimContratos);

  const previewContratos = parseContratosPlanilha(rowsContratos, []);
  console.log(
    `   - Encoding: ${contratosDec.encoding}, Delimiter: "${delimContratos}", Linhas lidas: ${previewContratos.resumo.totalLinhas}`
  );
  console.log(
    `   - Preview Contratos: inserts=${previewContratos.inserts.length}, updates=${previewContratos.updates.length}, ausentes=${previewContratos.ausentesNoArquivo.length}, erros=${previewContratos.erros.length}, avisos=${previewContratos.avisos.length}`
  );
  if (previewContratos.erros.length > 0) {
    console.error('Erros em contratos:', previewContratos.erros);
    throw new Error('Abortado devido a erros bloqueantes na planilha de contratos.');
  }
  if (previewContratos.avisos.length > 0) {
    console.log('   - Avisos:', previewContratos.avisos);
  }

  const hashContratos = createHash('sha256')
    .update(
      stableStringify({
        inserts: previewContratos.inserts,
        updates: previewContratos.updates,
      })
    )
    .digest('hex');

  const { data: rpcContratosData, error: rpcContratosErr } = await supabase.rpc(
    'fn_importar_contratos_lote',
    {
      p_payload: {
        contratos_insert: previewContratos.inserts,
        contratos_update: previewContratos.updates.map((u) => {
          const { changes: _ignored, ...rest } = u;
          return rest;
        }),
        lote: {
          arquivos: ['Chaves_SIGA_Contratos_SEMPI.xlsx (contratos_vigentes_sempi.csv)'],
          hash: hashContratos,
          resumo: previewContratos.resumo,
        },
      },
    }
  );
  if (rpcContratosErr) {
    throw new Error(`RPC fn_importar_contratos_lote falhou: ${rpcContratosErr.message}`);
  }
  console.log('   ✅ RPC fn_importar_contratos_lote concluída:', JSON.stringify(rpcContratosData));

  // 3. Upload 2 & 3: Empenhos SIAFE (Passo 1) + Execução/Liquidações SIAFE (Passo 2)
  console.log('\n💰 [Arquivos 2 e 3] Lendo empenhos_siafe_sempi.csv e execucao_siafe_sempi.csv...');
  const empBuf = new Uint8Array(
    fs.readFileSync(path.join(process.cwd(), 'scripts/fixtures/reais/empenhos_siafe_sempi.csv'))
  );
  const execBuf = new Uint8Array(
    fs.readFileSync(path.join(process.cwd(), 'scripts/fixtures/reais/execucao_siafe_sempi.csv'))
  );

  const empDec = decodeBuffer(empBuf);
  const execDec = decodeBuffer(execBuf);
  const parsedStep1 = parseSiafeEmpenhosRows(parseDelimited(empDec.text, ';'));
  const parsedStep2 = parseSiafeExecucaoRows(parseDelimited(execDec.text, ';'));

  console.log(
    `   - Passo 1 (Empenhos): originais=${parsedStep1.originais.length}, eventos=${parsedStep1.eventos.length}, erros=${parsedStep1.erros.length}, avisos=${parsedStep1.avisos.length}`
  );
  console.log(
    `   - Passo 2 (Execução): liquidacoes=${parsedStep2.liquidacoes.length}, nesPresentes=${parsedStep2.nesPresentes.length}, erros=${parsedStep2.erros.length}, avisos=${parsedStep2.avisos.length}`
  );

  const snapshot1 = await carregarSnapshotFinanceiro(supabase, parsedStep1, parsedStep2);
  const diff1 = computeFinanceiroDiff(parsedStep1, parsedStep2, snapshot1, '2026-12-04');

  console.log(
    `   - Diff Financeiro: empenhos(I=${diff1.resumo.empenhosInsert}, U=${diff1.resumo.empenhosUpdate}, D=${diff1.resumo.empenhosDeleteCandidatos}), eventos(I=${diff1.resumo.eventosInsert}, U=${diff1.resumo.eventosUpdate}, D=${diff1.resumo.eventosDeleteCandidatos}), liquidacoes(I=${diff1.resumo.liquidacoesInsert}, U=${diff1.resumo.liquidacoesUpdate}, D=${diff1.resumo.liquidacoesDeleteCandidatos}), ignorados=${diff1.resumo.ignorados}, alertasVigencia=${diff1.resumo.alertasForaVigenciaPrevistos}, erros=${diff1.erros.length}, avisos=${diff1.avisos.length}`
  );
  if (diff1.erros.length > 0) {
    console.error('Erros no diff financeiro:', diff1.erros);
    throw new Error('Abortado devido a erros bloqueantes no diff financeiro.');
  }

  const hashFin = computePreviewHash(diff1.ops, {
    empenhos: [],
    eventos: [],
    liquidacoes: [],
  });

  const { data: rpcFinData, error: rpcFinErr } = await supabase.rpc(
    'fn_importar_execucao_financeira',
    {
      p_payload: {
        empenhos_insert: diff1.ops.empenhos_insert,
        empenhos_update: diff1.ops.empenhos_update,
        empenhos_delete: [],
        eventos_upsert: diff1.ops.eventos_upsert,
        eventos_delete: [],
        liquidacoes_insert: diff1.ops.liquidacoes_insert,
        liquidacoes_update: diff1.ops.liquidacoes_update,
        liquidacoes_delete: [],
        lote: {
          arquivos: ['empenhos_siafe_sempi.csv', 'execucao_siafe_sempi.csv'],
          hash: hashFin,
          resumo: diff1.resumo,
        },
      },
    }
  );
  if (rpcFinErr) {
    throw new Error(`RPC fn_importar_execucao_financeira falhou: ${rpcFinErr.message}`);
  }
  console.log('   ✅ RPC fn_importar_execucao_financeira concluída:', JSON.stringify(rpcFinData));

  // 4. Passada 2 (Teste de Idempotência)
  console.log('\n🔁 Executando 2ª passada (teste de idempotência)...');
  const { data: dbContratos, error: dbContratosErr } = await supabase
    .from('contratos')
    .select(
      'id, tipo_formalizacao, tipo_contrato, tipo_licitacao, emergencial, numero_contrato, processo_sei, chave_siga_contrato, contratada_cnpj, contratada_razao_social, objeto, valor_inicial, data_publicacao_pncp, data_vigencia_inicio_original, data_vigencia_fim_original, observacoes, status'
    );
  if (dbContratosErr) throw new Error(`Erro ao ler contratos pós-carga: ${dbContratosErr.message}`);

  const previewContratos2 = parseContratosPlanilha(
    rowsContratos,
    (dbContratos ?? []) as unknown as ExistingContratoSnapshot[]
  );
  if (previewContratos2.inserts.length !== 0 || previewContratos2.updates.length !== 0) {
    throw new Error(
      `Idempotência de contratos falhou: inserts=${previewContratos2.inserts.length}, updates=${previewContratos2.updates.length}`
    );
  }
  console.log(
    `   ✅ Contratos idempotentes: inserts=0, updates=0, ausentes=${previewContratos2.ausentesNoArquivo.length}`
  );

  const snapshot2 = await carregarSnapshotFinanceiro(supabase, parsedStep1, parsedStep2);
  const diff2 = computeFinanceiroDiff(parsedStep1, parsedStep2, snapshot2, '2026-12-04');
  const totalChanges2 =
    diff2.ops.empenhos_insert.length +
    diff2.ops.empenhos_update.length +
    diff2.ops.eventos_upsert.length +
    diff2.ops.liquidacoes_insert.length +
    diff2.ops.liquidacoes_update.length +
    diff2.empenhos.deleteCandidates.length +
    diff2.eventos.deleteCandidates.length +
    diff2.liquidacoes.deleteCandidates.length;

  if (totalChanges2 !== 0) {
    console.error('Diff2 inesperado:', JSON.stringify(diff2.resumo, null, 2));
    throw new Error(`Idempotência financeira falhou: totalChanges2=${totalChanges2}`);
  }
  console.log('   ✅ Execução financeira 100% idempotente: 0 inserts, 0 updates, 0 deleteCandidates.');

  // 5. Resumo final consultado diretamente do Supabase
  console.log('\n📊 Resumo final gravado no Supabase:');
  const { data: resumoEmp, error: resumoEmpErr } = await supabase
    .from('financeiro_empenhos')
    .select('id, numero_nota_empenho, valor_empenhado_inicial, saldo_empenho_liquido, vinculo_automatico_detectado');
  if (resumoEmpErr) throw new Error(resumoEmpErr.message);

  const { data: resumoEvt, error: resumoEvtErr } = await supabase
    .from('financeiro_empenhos_eventos')
    .select('id, tipo_evento, valor_evento');
  if (resumoEvtErr) throw new Error(resumoEvtErr.message);

  const { data: resumoLiq, error: resumoLiqErr } = await supabase
    .from('financeiro_liquidacoes')
    .select('id, valor_liquidado, valor_pago');
  if (resumoLiqErr) throw new Error(resumoLiqErr.message);

  const totalEmpOriginal = (resumoEmp ?? []).reduce((acc, r) => acc + Number(r.valor_empenhado_inicial ?? 0), 0);
  const totalEmpLiquido = (resumoEmp ?? []).reduce((acc, r) => acc + Number(r.saldo_empenho_liquido ?? 0), 0);
  const totalLiquidado = (resumoLiq ?? []).reduce((acc, r) => acc + Number(r.valor_liquidado ?? 0), 0);
  const totalPago = (resumoLiq ?? []).reduce((acc, r) => acc + Number(r.valor_pago ?? 0), 0);

  const eventosPorTipo = (resumoEvt ?? []).reduce<Record<string, number>>((acc, r) => {
    const t = String(r.tipo_evento);
    acc[t] = (acc[t] ?? 0) + 1;
    return acc;
  }, {});

  const vinculos = (resumoEmp ?? []).reduce<Record<string, number>>((acc, r) => {
    const v = String(r.vinculo_automatico_detectado ?? 'N/A');
    acc[v] = (acc[v] ?? 0) + 1;
    return acc;
  }, {});

  console.log(`   - Contratos cadastrados: ${(dbContratos ?? []).length}`);
  console.log(`   - Empenhos gravados: ${(resumoEmp ?? []).length} | Vínculos: ${JSON.stringify(vinculos)}`);
  console.log(`   - Eventos (Reforço/Anulação): ${(resumoEvt ?? []).length} | Por tipo: ${JSON.stringify(eventosPorTipo)}`);
  console.log(`   - Liquidações gravadas: ${(resumoLiq ?? []).length}`);
  console.log(`   - Soma Valor Empenhado Original: R$ ${totalEmpOriginal.toFixed(2)}`);
  console.log(`   - Soma Saldo Empenho Líquido:    R$ ${totalEmpLiquido.toFixed(2)}`);
  console.log(`   - Soma Valor Liquidado:          R$ ${totalLiquidado.toFixed(2)}`);
  console.log(`   - Soma Valor Pago:               R$ ${totalPago.toFixed(2)}`);
  console.log(`   - Registros SIAFE ignorados (sem contrato SEMPI casado): ${diff1.resumo.ignorados}`);
}

main().catch((err) => {
  console.error('❌ Erro no teste de upload real:', err);
  process.exit(1);
});
