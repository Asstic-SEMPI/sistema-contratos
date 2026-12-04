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
import { extrairSugestoes } from '../../src/lib/import/documento-extractor';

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
