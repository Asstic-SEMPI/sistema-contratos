import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { decodeBuffer, detectDelimiter, parseDelimited } from '../../src/lib/import/csv-parser';
import {
  extractNumeroNE,
  extractNumeroNL,
  normalizeChaveSiga,
  parseBRDate,
  parseBRNumber,
} from '../../src/lib/import/text-normalize';
import { parseSiafeEmpenhosRows } from '../../src/lib/import/siafe-empenhos';
import { parseSiafeExecucaoRows } from '../../src/lib/import/siafe-execucao';
import {
  computeFinanceiroDiff,
  matchContratoByChaveSiga,
  type FinanceiroSnapshot,
  type SnapshotContrato,
} from '../../src/lib/import/financeiro-diff';
import { computePreviewHash } from '../../src/lib/import/hash';
import { parseContratosPlanilha } from '../../src/lib/import/contratos-planilha';
import {
  extrairSugestoes,
  extrairSugestoesDoerj,
  normalizeDoerjText,
} from '../../src/lib/import/documento-extractor';
import { parseIoerjSearchHtml } from '../../src/lib/import/ioerj-client';
import {
  calcularConsumoTeto,
  calcularConsumoTetoAcumulado,
  calcularValorDiferencaTermo,
  calcularValorRenovacaoProporcional,
  obterBaseRenovacao,
} from '../../src/lib/contratos/aditivo-calc';

const FIXTURES_DIR = path.join(process.cwd(), 'scripts', 'fixtures');

test('decodeBuffer detecta latin1 e utf-8 corretamente', () => {
  const empBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'empenhos_siafe_exemplo.csv')));
  const decLatin = decodeBuffer(empBuf);
  assert.equal(decLatin.encoding, 'latin1');
  assert.ok(decLatin.text.includes('Unidade Orçamentária'));

  const execBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'execucao_siafe_exemplo.csv')));
  const decUtf8 = decodeBuffer(execBuf);
  assert.equal(decUtf8.encoding, 'utf-8');
  assert.ok(decUtf8.text.includes('Nota de Liquidação'));
});

test('parseDelimited preserva quebra de linha dentro de aspas', () => {
  const empBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'empenhos_siafe_exemplo.csv')));
  const { text } = decodeBuffer(empBuf);
  const rows = parseDelimited(text, ';');
  // Cabeçalho + 5 registros + Total = 7
  assert.equal(rows.length, 7);
  assert.ok(rows[1].cells[1].includes('\n'));
  assert.equal(normalizeChaveSiga(rows[1].cells[1]), 'SIGA-CONTRATO-001-PARCELA-1');
});

test('normalizeChaveSiga, extractNumeroNE e extractNumeroNL', () => {
  assert.equal(normalizeChaveSiga(' siga-\n 2026 \t 001 '), 'SIGA-2026001');
  assert.equal(extractNumeroNE('140100 - 2026NE00012'), '2026NE00012');
  assert.equal(extractNumeroNE('2026ne00099'), '2026NE00099');
  assert.equal(extractNumeroNL('140100 - 2026NL00100'), '2026NL00100');
});

test('parseBRNumber suporta todos os formatos numéricos', () => {
  assert.equal(parseBRNumber('1.234,56'), 1234.56);
  assert.equal(parseBRNumber('-1.234,56'), -1234.56);
  assert.equal(parseBRNumber('(1.234,56)'), -1234.56);
  assert.equal(parseBRNumber('R$ 1.234,56'), 1234.56);
  assert.equal(parseBRNumber('1234.56'), 1234.56);
  assert.equal(parseBRNumber('1.234'), 1234);
  assert.equal(parseBRNumber('invalido'), null);
});

test('parseBRDate valida datas válidas e rejeita datas inexistentes', () => {
  assert.equal(parseBRDate('15/01/2026'), '2026-01-15');
  assert.equal(parseBRDate('15/01/2026 14:30:00'), '2026-01-15');
  assert.equal(parseBRDate('2026-12-31'), '2026-12-31');
  assert.equal(parseBRDate('31/02/2026'), null);
});

test('cabeçalho sem coluna Valor gera ERRO bloqueante', () => {
  const csvSemValor = 'Unidade Orçamentária;Chave SIGA;Data Emissão;Nota de Empenho\n140100;SIGA-1;15/01/2026;2026NE00001';
  const rows = parseDelimited(csvSemValor, ';');
  const parsed = parseSiafeEmpenhosRows(rows);
  assert.ok(parsed.erros.some((e) => e.linha === 1 && e.mensagem.includes('Valor')));
});

test('parseSiafeEmpenhosRows mapeia originais, reforços e anulações do fixture', () => {
  const empBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'empenhos_siafe_exemplo.csv')));
  const { text } = decodeBuffer(empBuf);
  const parsed = parseSiafeEmpenhosRows(parseDelimited(text, ';'));

  assert.equal(parsed.erros.length, 0);
  assert.equal(parsed.originais.length, 3);
  assert.equal(parsed.eventos.length, 2);

  const reforco = parsed.eventos.find((e) => e.numero_ne_evento === '2026NE00200');
  assert.equal(reforco?.tipo_evento, 'REFORCO');
  assert.equal(reforco?.numero_ne_original, '2026NE00012');
  assert.equal(reforco?.valor_evento, 30000);

  const anulacao = parsed.eventos.find((e) => e.numero_ne_evento === '2026NE00201');
  assert.equal(anulacao?.tipo_evento, 'ANULACAO_PARCIAL');
  assert.equal(anulacao?.numero_ne_original, '2026NE00013');
  assert.equal(anulacao?.valor_evento, 10000);
});

test('matchContratoByChaveSiga aplica includes, chave mais longa e detecta ambiguidade', () => {
  const contratos: SnapshotContrato[] = [
    {
      id: 'c1',
      chave_siga_contrato: 'SIGA-CONTRATO',
      processo_sei: 'SEI-1',
      contratada_cnpj: '12345678000190',
      numero_contrato: '001/2026',
      status: 'VIGENTE',
      data_vigencia_inicio_original: '2026-01-01',
      data_vigencia_fim_original: '2026-12-31',
      alteracoes_contratuais: [],
    },
    {
      id: 'c2',
      chave_siga_contrato: 'SIGA-CONTRATO-001',
      processo_sei: 'SEI-2',
      contratada_cnpj: '12345678000190',
      numero_contrato: '002/2026',
      status: 'VIGENTE',
      data_vigencia_inicio_original: '2026-01-01',
      data_vigencia_fim_original: '2026-12-31',
      alteracoes_contratuais: [],
    },
    {
      id: 'c3',
      chave_siga_contrato: 'SIGA-DUPLICADA',
      processo_sei: 'SEI-3',
      contratada_cnpj: '12345678000190',
      numero_contrato: '003/2026',
      status: 'VIGENTE',
      data_vigencia_inicio_original: '2026-01-01',
      data_vigencia_fim_original: '2026-12-31',
      alteracoes_contratuais: [],
    },
    {
      id: 'c4',
      chave_siga_contrato: 'SIGA-DUPLICADA',
      processo_sei: 'SEI-4',
      contratada_cnpj: '12345678000190',
      numero_contrato: '004/2026',
      status: 'VIGENTE',
      data_vigencia_inicio_original: '2026-01-01',
      data_vigencia_fim_original: '2026-12-31',
      alteracoes_contratuais: [],
    },
  ];

  // Vence chave mais longa (c2)
  const m1 = matchContratoByChaveSiga('SIGA-CONTRATO-001-PARCELA-1', contratos);
  assert.equal(m1.contrato?.id, 'c2');
  assert.equal(m1.ambiguo.length, 0);

  // Empate de mesmo tamanho gera ambiguidade
  const m2 = matchContratoByChaveSiga('SIGA-DUPLICADA-2026', contratos);
  assert.equal(m2.contrato, null);
  assert.equal(m2.ambiguo.length, 2);
});

test('parseSiafeExecucaoRows agrupa NL com múltiplas OBs', () => {
  const execBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'execucao_siafe_exemplo.csv')));
  const { text } = decodeBuffer(execBuf);
  const parsed = parseSiafeExecucaoRows(parseDelimited(text, ';'));

  assert.equal(parsed.erros.length, 0);
  assert.equal(parsed.liquidacoes.length, 1);
  assert.equal(parsed.liquidacoes[0].numero_nota_liquidacao, '2026NL00100');
  assert.equal(parsed.liquidacoes[0].numero_ne, '2026NE00012');
  assert.equal(parsed.liquidacoes[0].valor_liquidado, 60000);
  assert.equal(parsed.liquidacoes[0].valor_pago, 60000);
  assert.equal(parsed.liquidacoes[0].ordem_bancaria, '2026OB00501, 2026OB00502');
});

test('computeFinanceiroDiff produz INSERT, UPDATE com FieldChange e deleteCandidate no recorte', () => {
  const empBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'empenhos_siafe_exemplo.csv')));
  const execBuf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'execucao_siafe_exemplo.csv')));

  const parsedStep1 = parseSiafeEmpenhosRows(parseDelimited(decodeBuffer(empBuf).text, ';'));
  const parsedStep2 = parseSiafeExecucaoRows(parseDelimited(decodeBuffer(execBuf).text, ';'));

  const snapshot: FinanceiroSnapshot = {
    contratos: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        chave_siga_contrato: 'SIGA-CONTRATO-001',
        processo_sei: 'SEI-150001/000001/2026',
        contratada_cnpj: '12345678000190',
        numero_contrato: '001/2026',
        status: 'VIGENTE',
        data_vigencia_inicio_original: '2026-01-01',
        data_vigencia_fim_original: '2026-12-31',
        alteracoes_contratuais: [],
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        chave_siga_contrato: 'SIGA-CONTRATO-002',
        processo_sei: 'SEI-150001/000002/2026',
        contratada_cnpj: '98765432000110',
        numero_contrato: '002/2026',
        status: 'VIGENTE',
        data_vigencia_inicio_original: '2026-01-01',
        data_vigencia_fim_original: '2026-12-31',
        alteracoes_contratuais: [],
      },
    ],
    empenhos: [
      {
        id: 'eeeeeeee-1111-1111-1111-111111111111',
        contrato_id: '11111111-1111-1111-1111-111111111111',
        processo_sei: 'SEI-150001/000001/2026',
        chave_siga: 'SIGA-CONTRATO-001-PARCELA-1',
        numero_nota_empenho: '2026NE00012',
        tipo_empenho: 'ORDINARIO',
        data_emissao: '2026-01-15',
        data_referencia_vigencia: '2026-01-15',
        programa_trabalho: '2001',
        natureza_despesa: '339039',
        fonte_recurso: '100',
        valor_empenhado_inicial: 90000, // Diverge de 100000 -> UPDATE
        financeiro_empenhos_eventos: [],
        financeiro_liquidacoes: [],
        atas_consumo_empenhos: [],
      },
      {
        id: 'eeeeeeee-9999-9999-9999-999999999999',
        contrato_id: '11111111-1111-1111-1111-111111111111',
        processo_sei: 'SEI-150001/000001/2026',
        chave_siga: 'SIGA-CONTRATO-001-ANTIGA',
        numero_nota_empenho: '2026NE00888', // Mesmo contrato e ano, ausente no arquivo -> deleteCandidate
        tipo_empenho: 'ORDINARIO',
        data_emissao: '2026-01-20',
        data_referencia_vigencia: '2026-01-20',
        programa_trabalho: '2001',
        natureza_despesa: '339039',
        fonte_recurso: '100',
        valor_empenhado_inicial: 10000,
        financeiro_empenhos_eventos: [],
        financeiro_liquidacoes: [],
        atas_consumo_empenhos: [],
      },
    ],
  };

  const diff = computeFinanceiroDiff(parsedStep1, parsedStep2, snapshot, '2026-03-31');
  assert.equal(diff.erros.length, 0);
  assert.equal(diff.empenhos.inserts.length, 1); // 2026NE00013
  assert.equal(diff.empenhos.updates.length, 1); // 2026NE00012
  assert.ok(
    diff.empenhos.updates[0].changes.some((c) => c.campo === 'valor_empenhado_inicial')
  );
  assert.equal(diff.empenhos.deleteCandidates.length, 1);
  assert.equal(diff.empenhos.deleteCandidates[0].numero_nota_empenho, '2026NE00888');
  assert.equal(diff.liquidacoes.inserts.length, 1); // 2026NL00100
  assert.equal(diff.ignorados.length, 1); // 2026NE00999
});

test('parseContratosPlanilha valida regras Art. 95 e Contrato Formal', () => {
  const buf = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'contratos_carga_exemplo.csv')));
  const { text } = decodeBuffer(buf);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const rows = parseDelimited(text, detectDelimiter(firstLine));

  const diff = parseContratosPlanilha(rows, []);
  assert.equal(diff.inserts.length, 2); // Formal válido + Art. 95 sem número
  assert.equal(diff.erros.length, 1); // Formal sem número
  assert.ok(diff.erros[0].mensagem.includes('número do contrato'));
});

test('extrairSugestoes extrai aditivo misto, vigência, valor, DOERJ e 2 fiscais do fixture', () => {
  const texto = fs.readFileSync(path.join(FIXTURES_DIR, 'extrato_aditivo_doerj.txt'), 'utf-8');
  const sug = extrairSugestoes(texto);

  assert.equal(sug.tipoDetectado, 'ALTERACAO');
  assert.equal(sug.alteracao.tipo, 'ADITIVO_MISTO');
  assert.equal(sug.alteracao.procedimento, '2º Termo Aditivo');
  assert.equal(sug.alteracao.processo_sei, 'SEI-150001/000432/2026');
  assert.equal(sug.alteracao.vigencia_termo_inicio, '2027-01-01');
  assert.equal(sug.alteracao.vigencia_termo_fim, '2027-12-31');
  assert.equal(sug.alteracao.valor_diferenca, 50000);
  assert.equal(sug.alteracao.publicacao_doerj_pagina, '23');
  assert.equal(sug.fiscais.length, 2);
  assert.equal(sug.fiscais[0].funcao, 'GESTOR');
  assert.equal(sug.fiscais[1].funcao, 'FISCAL_TECNICO');
});

test('computePreviewHash é estável para diferentes ordens de chaves e arrays de delete', () => {
  const opsA = {
    empenhos_insert: [],
    empenhos_update: [],
    eventos_upsert: [],
    liquidacoes_insert: [],
    liquidacoes_update: [],
  };
  const opsB = {
    liquidacoes_update: [],
    liquidacoes_insert: [],
    eventos_upsert: [],
    empenhos_update: [],
    empenhos_insert: [],
  };

  const hash1 = computePreviewHash(opsA, { empenhos: ['b', 'a'], eventos: [], liquidacoes: [] });
  const hash2 = computePreviewHash(opsB, { empenhos: ['a', 'b'], eventos: [], liquidacoes: [] });
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
});

test('extrairSugestoesDoerj classifica corretamente as 3 tabelas do schema doerj', () => {
  const sugContrato = extrairSugestoesDoerj({
    tabela: 'extrato_instrumento_contratual',
    id_registro: 101,
    tipo: 'EXTRATO DE CONTRATO',
    data_publicacao: '2025-03-10',
    ano: 2025,
    texto:
      'EXTRATO DE CONTRATO Nº 012/2025. Processo SEI-310003/000456/2025. Contratada CNPJ 12.345.678/0001-90. Valor R$ 150.000,00.',
    arquivo_origem: 'doerj_20250310.pdf',
    imported_at: null,
  });
  assert.equal(sugContrato.tipoDetectado, 'CONTRATO');
  assert.equal(sugContrato.contrato.processo_sei, 'SEI-310003/000456/2025');
  assert.equal(sugContrato.contrato.numero_contrato, '012/2025');
  assert.equal(sugContrato.evidencias.fonte_doerj?.confianca, 'ALTA');

  const sugAditivo = extrairSugestoesDoerj({
    tabela: 'extrato_termo_aditivo',
    id_registro: 202,
    tipo: 'TERMO ADITIVO',
    data_publicacao: '2026-03-12',
    ano: 2026,
    texto:
      'EXTRATO DE 1º TERMO ADITIVO AO CONTRATO Nº 012/2025. Processo SEI-310003/000456/2025. Prorrogação de vigência de 10/03/2026 a 09/03/2027.',
    arquivo_origem: 'doerj_20260312.pdf',
    imported_at: null,
  });
  assert.equal(sugAditivo.tipoDetectado, 'ALTERACAO');
  assert.equal(sugAditivo.alteracao.tipo, 'ADITIVO_PRAZO');
  assert.equal(sugAditivo.alteracao.publicacao_doerj_data, '2026-03-12');

  const sugApostilamento = extrairSugestoesDoerj({
    tabela: 'extrato_termo',
    id_registro: 303,
    tipo: 'TERMO DE APOSTILAMENTO',
    data_publicacao: '2026-04-01',
    ano: 2026,
    texto:
      '1º APOSTILAMENTO AO CONTRATO Nº 012/2025. Processo SEI-310003/000456/2025. Reajuste contratual no valor de R$ 7.500,00.',
    arquivo_origem: 'doerj_20260401.pdf',
    imported_at: null,
  });
  assert.equal(sugApostilamento.tipoDetectado, 'ALTERACAO');
  assert.equal(sugApostilamento.alteracao.tipo, 'APOSTILAMENTO');
  assert.equal(sugApostilamento.alteracao.publicacao_doerj_data, '2026-04-01');
});

test('extrairSugestoesDoerj extrai campos reais do DOERJ-RJ (R sem $, SEM nº, razão social, objeto e vigência em meses)', () => {
  const realContrato = extrairSugestoesDoerj({
    tabela: 'extrato_instrumento_contratual',
    id_registro: 2603639,
    tipo: 'I - Extrato de Instrumento Contratual',
    data_publicacao: '2024-10-25',
    ano: 2024,
    texto: [
      'EXTRATO DE INSTRUMENTO CONTRATUAL',
      'Contrato SEM nº 004/2024.',
      'ESTADO DO RIO DE JANEIRO, PELA SECRETARIA DE ESTADO DA MULHER e a WEBTRIP AGÊNCIA DE VIAGENS E TURISMO EIRELI.',
      'Prestação de serviços de agenciamento de viagens na forma do Termo de Referência e do instrumento convocatório.',
      'De 12 (doze) meses, valendo a data da publicação do extrato como termo inicial de vigência.',
      '24/10/2024.',
      'R 355.200,0000 (trezentos e cinquenta e cinco mil e duzentos reais).',
      'PROCESSO Nº SEI-380001/000653/2024.',
    ].join('\n'),
    arquivo_origem: null,
    imported_at: null,
  });

  assert.equal(realContrato.tipoDetectado, 'CONTRATO');
  assert.equal(realContrato.contrato.numero_contrato, '004/2024');
  assert.equal(realContrato.contrato.processo_sei, 'SEI-380001/000653/2024');
  assert.equal(
    realContrato.contrato.contratada_razao_social,
    'WEBTRIP AGÊNCIA DE VIAGENS E TURISMO EIRELI'
  );
  assert.equal(realContrato.contrato.valor_inicial, 355200);
  assert.equal(realContrato.contrato.data_vigencia_inicio_original, '2024-10-25');
  assert.equal(realContrato.contrato.data_vigencia_fim_original, '2025-10-24');
  assert.equal(realContrato.contrato.data_publicacao_pncp, '2024-10-25');
  assert.ok(realContrato.contrato.objeto?.includes('agenciamento de viagens'));

  const realAditivo = extrairSugestoesDoerj({
    tabela: 'extrato_termo_aditivo',
    id_registro: 2774010,
    tipo: 'I - Extrato de Termo Aditivo',
    data_publicacao: '2026-10-29',
    ano: 2026,
    texto: [
      'EXTRATO DE TERMO ADITIVO',
      '3º Termo Aditivo ao Contrato SEMPI n° 004/2024',
      ': SECRETARIA DE ESTADO DA MULHER E DE POLÍTICAS INCLUSIVAS E A EMPRESA WEBTRIP AGÊNCIA DE VIAGENS E TURISMO LTDA',
      'Constitui objeto do presente instrumento a prorrogação do prazo de vigência do Contrato SEMPI nº 004/2024.',
      ': 20/10/2026',
      ': Pelo presente instrumento fica prorrogado o prazo de vigência do contrato por 12 (doze) meses, contados a partir de 25/10/2026, dando-se ao contrato o prazo total de 36 (trinta e seis) meses.',
      'Dá-se ao termo aditivo o valor de R 444.000,00 (quatrocentos e quarenta e quatro mil reais), totalizando o contrato o valor de R 1.332.000,00 (um milhão e trezentos e trinta e dois mil reais).',
      'SEI-380001/000653/2024.',
    ].join('\n'),
    arquivo_origem: null,
    imported_at: null,
  });

  assert.equal(realAditivo.tipoDetectado, 'ALTERACAO');
  assert.equal(realAditivo.alteracao.procedimento, '3º Termo Aditivo');
  assert.equal(realAditivo.alteracao.tipo, 'ADITIVO_MISTO');
  assert.equal(realAditivo.alteracao.valor_diferenca, 444000);
  assert.equal(realAditivo.alteracao.data_assinatura, '2026-10-20');
  assert.equal(realAditivo.alteracao.vigencia_termo_inicio, '2026-10-25');
  assert.equal(realAditivo.alteracao.vigencia_termo_fim, '2027-10-24');
  assert.equal(realAditivo.alteracao.publicacao_doerj_data, '2026-10-29');

  const realApostil = extrairSugestoesDoerj({
    tabela: 'extrato_termo',
    id_registro: 2781708,
    tipo: 'I - Extrato de Termo',
    data_publicacao: '2026-12-03',
    ano: 2026,
    texto: [
      ': 4º Termo de Apostilamento Contrato SEM nº 002/2023.',
      ': Secretaria de Estado da Mulher e de Políticas Inclusivas e a EMPRESA INTELIGÊNCIA ARTIFICIAL TECNOLOGIA E REFRIGERAÇÃO EIRELI.',
      ': Inclusão de Fonte de Recurso 1.761.122 e 2.761.122 no Contrato Administrativo SEM nº 002/2023.',
      ': 30/11/2026.',
    ].join('\n'),
    arquivo_origem: null,
    imported_at: null,
  });

  assert.equal(realApostil.tipoDetectado, 'ALTERACAO');
  assert.equal(realApostil.alteracao.procedimento, '4º Apostilamento');
  assert.equal(realApostil.alteracao.tipo, 'APOSTILAMENTO');
  assert.equal(realApostil.contrato.numero_contrato, '002/2023');
  assert.equal(realApostil.alteracao.data_assinatura, '2026-11-30');
  assert.equal(realApostil.alteracao.publicacao_doerj_data, '2026-12-03');
  assert.ok(realApostil.alteracao.justificativa_resumo?.includes('Inclusão de Fonte'));
});

test('parseIoerjSearchHtml filtra apenas os 3 tipos permitidos e descarta Portaria/Resolução', () => {
  const sampleHtml = `
    <!-- comentário legado
    <tr><td><a href="view_publicacao.php?id=999">99/99/9999 página 1 - Matéria Id: 999</a></td></tr>
    <tr><td>Jornal: I</td><td>Tipo: I - Extrato de Termo</td></tr>
    <tr><td>ignorar</td></tr>
    -->
    <table>
      <tr><td><span class="style2"><a href="/portal/modules/conteudoonline/view_publicacao.php?id=2774010&tb=teste">29/10/2026 página 44 - Matéria Id: 2774010</a></span></td></tr>
      <tr><td>Jornal: Poder Executivo</td><td>Tipo: I - Extrato de Termo Aditivo</td></tr>
      <tr><td><span class="style4">3º Termo Aditivo ao Contrato SEMPI nº 004/2024 SEI-380001/000653/2024</span></td></tr>

      <tr><td><span class="style2"><a href="/portal/modules/conteudoonline/view_publicacao.php?id=2700001&tb=teste">10/10/2026 página 12 - Matéria Id: 2700001</a></span></td></tr>
      <tr><td>Jornal: Poder Executivo</td><td>Tipo: I - Portaria</td></tr>
      <tr><td><span class="style4">Portaria de designação de fiscal SEI-380001/000653/2024</span></td></tr>

      <tr><td><span class="style2"><a href="/portal/modules/conteudoonline/view_publicacao.php?id=2685230&tb=teste">25/11/2024 página 30 - Matéria Id: 2685230</a></span></td></tr>
      <tr><td>Jornal: Poder Executivo</td><td>Tipo: I - Extrato de Termo</td></tr>
      <tr><td><span class="style4">1º Termo de Apostilamento SEI-380001/000653/2024</span></td></tr>

      <tr><td><span class="style2"><a href="/portal/modules/conteudoonline/view_publicacao.php?id=2603639&tb=teste">25/10/2024 página 21 - Matéria Id: 2603639</a></span></td></tr>
      <tr><td>Jornal: Poder Executivo</td><td>Tipo: I - Extrato de Instrumento Contratual</td></tr>
      <tr><td><span class="style4">Contrato SEM nº 004/2024 SEI-380001/000653/2024</span></td></tr>
    </table>
  `;

  const hits = parseIoerjSearchHtml(sampleHtml);
  assert.equal(hits.length, 3);
  assert.deepEqual(
    hits.map((h) => [h.id_registro, h.tabela, h.pagina]),
    [
      [2774010, 'extrato_termo_aditivo', '44'],
      [2685230, 'extrato_termo', '30'],
      [2603639, 'extrato_instrumento_contratual', '21'],
    ]
  );
  assert.equal(hits[0].url_origem.includes('&tb='), false);

  const norm = normalizeDoerjText('V A L O R : ses-\nsenta meses SEI-\n380001/000653/2024');
  assert.ok(norm.includes('VALOR : sessenta meses SEI-380001/000653/2024'));
});

test('aditivo-calc: base de renovação segue último termo, índice não consome 25% e teto incide sobre valor inicial', () => {
  const valorInicial = 100000;

  // 1º Termo: Aditivo Misto com reajuste por índice de 10.000 (não consome 25%) -> valor_diferenca = 110.000
  // Base de renovação passa para 110.000
  const baseApos1 = obterBaseRenovacao(valorInicial, [
    { tipo: 'ADITIVO_MISTO', valor_diferenca: 110000, reajuste_indice: true },
  ]);
  assert.equal(baseApos1, 110000);

  // 2º Termo: Aditivo Misto com acréscimo quantitativo de 20.000 (consome 25% sobre valorInicial 100k = 20%)
  // Renovação usa baseApos1 (110.000) + 20.000 = 130.000
  const dif2 = calcularValorDiferencaTermo({
    tipo: 'ADITIVO_MISTO',
    isContinuo: true,
    valorInicial,
    valorBaseRenovacao: baseApos1,
    acrescimo: 20000,
  });
  assert.equal(dif2, 130000);

  const tetoComIndice = calcularConsumoTeto({
    tipo: 'ADITIVO_MISTO',
    valorInicial,
    acrescimo: 30000,
    reajusteIndice: true,
  });
  assert.equal(tetoComIndice.valorQueConsomeTeto, 0);
  assert.equal(tetoComIndice.estouraTeto, false);

  const acumulado = calcularConsumoTetoAcumulado(valorInicial, true, [
    { tipo: 'ADITIVO_MISTO', valor_diferenca: 110000, reajuste_indice: true },
    { tipo: 'ADITIVO_MISTO', valor_diferenca: 130000, reajuste_indice: false },
  ]);
  assert.equal(acumulado.acrescimoQueConsomeTetoTotal, 20000);
  assert.equal(acumulado.percentualConsumoTetoLegal, 20);
  assert.equal(acumulado.ultimaBaseRenovacao, 130000);
});

test('aditivo-calc: renovação parcial preserva base padrão, calcula proporcional e apura teto corretamente', () => {
  const valorInicial = 120000;

  // 1. Cálculo proporcional: 180 dias sobre ciclo padrão de 365 dias
  const prop = calcularValorRenovacaoProporcional({
    baseCicloPadrao: valorInicial,
    vigenciaOriginalInicio: '2023-01-01',
    vigenciaOriginalFim: '2024-01-01',
    vigenciaTermoInicio: '2024-01-01',
    vigenciaTermoFim: '2024-06-29',
  });
  assert.ok(prop);
  assert.equal(prop.diasPadrao, 365);
  assert.equal(prop.diasTermo, 180);
  assert.equal(prop.ehPeriodoInferior, true);
  assert.equal(prop.valorSugerido, Math.round(valorInicial * (180 / 365) * 100) / 100);

  // 2. Renovação parcial em ADITIVO_PRAZO usa valor informado e preserva base integral
  const difParcial = calcularValorDiferencaTermo({
    tipo: 'ADITIVO_PRAZO',
    isContinuo: true,
    valorInicial,
    valorBaseRenovacao: valorInicial,
    acrescimo: 0,
    renovacaoParcial: true,
    valorRenovacaoParcial: 60000,
  });
  assert.equal(difParcial, 60000);

  const baseAposParcial = obterBaseRenovacao(valorInicial, [
    {
      tipo: 'ADITIVO_PRAZO',
      valor_diferenca: 60000,
      renovacao_parcial: true,
      valor_renovacao_prazo: 60000,
    },
  ]);
  assert.equal(baseAposParcial, 120000);

  // 3. ADITIVO_MISTO parcial separa parcela de renovação parcial do acréscimo que consome teto de 25%
  const difMistoParcial = calcularValorDiferencaTermo({
    tipo: 'ADITIVO_MISTO',
    isContinuo: true,
    valorInicial,
    valorBaseRenovacao: baseAposParcial,
    acrescimo: 12000,
    renovacaoParcial: true,
    valorRenovacaoParcial: 60000,
  });
  assert.equal(difMistoParcial, 72000);

  const acumuladoComParcial = calcularConsumoTetoAcumulado(valorInicial, true, [
    {
      tipo: 'ADITIVO_PRAZO',
      valor_diferenca: 60000,
      renovacao_parcial: true,
      valor_renovacao_prazo: 60000,
    },
    {
      tipo: 'ADITIVO_MISTO',
      valor_diferenca: 72000,
      renovacao_parcial: true,
      valor_renovacao_prazo: 60000,
      reajuste_indice: false,
    },
    {
      tipo: 'ADITIVO_MISTO',
      valor_diferenca: 78000,
      renovacao_parcial: true,
      valor_renovacao_prazo: 60000,
      reajuste_indice: true,
    },
  ]);
  assert.equal(acumuladoComParcial.acrescimoQueConsomeTetoTotal, 12000);
  assert.equal(acumuladoComParcial.percentualConsumoTetoLegal, 10);
  assert.equal(acumuladoComParcial.ultimaBaseRenovacao, 120000);
});
