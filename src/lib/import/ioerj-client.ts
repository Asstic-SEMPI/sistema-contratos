import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeDoerjText } from './documento-extractor';
import type { DoerjTabela } from './types';

const IOERJ_BASE = 'https://www.ioerj.com.br';
const IOERJ_SEARCH_URL = `${IOERJ_BASE}/portal/modules/conteudoonline/busca_do.php?acao=busca`;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface IoerjSearchHit {
  tabela: DoerjTabela;
  id_registro: number;
  tipo: string;
  data_publicacao: string | null;
  ano: number | null;
  pagina: string | null;
  jornal: string | null;
  snippet: string;
  url_origem: string;
  view_path: string;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function brDateToIso(ddmmyyyy: string): string | null {
  const m = (ddmmyyyy || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function classifyTipoMateria(tipoMateria: string): DoerjTabela | null {
  const clean = tipoMateria.replace(/\s+/g, ' ').trim();
  if (/extrato\s+de\s+instrumento\s+contratual/i.test(clean)) {
    return 'extrato_instrumento_contratual';
  }
  if (/extrato\s+de\s+termo\s+aditivo/i.test(clean)) {
    return 'extrato_termo_aditivo';
  }
  if (/extrato\s+de\s+termo\b/i.test(clean)) {
    return 'extrato_termo';
  }
  return null;
}

export function parseIoerjSearchHtml(rawHtml: string): IoerjSearchHit[] {
  const activeHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
  const trMatches = [...activeHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const hits: IoerjSearchHit[] = [];
  const seenIds = new Set<number>();

  for (let i = 0; i < trMatches.length; i++) {
    const row1Html = trMatches[i][1];
    const linkMatch = row1Html.match(/href\s*=\s*["']([^"']*view_publicacao\.php[^"']*)["']/i);
    if (!linkMatch) continue;

    const rawHref = decodeHtmlEntities(linkMatch[1]);
    const cleanHref = rawHref.replace(/&tb=.*$/i, '');

    const headerText = stripTags(row1Html);
    const dateMatch = headerText.match(/(\d{2}\/\d{2}\/\d{4})/);
    const pageMatch = headerText.match(/p[áa]gina\s*(\d+)/i);
    const idMatch = headerText.match(/Mat[ée]ria\s*Id:\s*(\d+)/i);

    const materiaId = idMatch ? Number(idMatch[1]) : 0;
    if (!materiaId || seenIds.has(materiaId)) continue;

    const row2Html = trMatches[i + 1]?.[1] ?? '';
    const row3Html = trMatches[i + 2]?.[1] ?? '';

    const tdMatches = [...row2Html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    const jornal = tdMatches[0]
      ? stripTags(tdMatches[0][1]).replace(/^Jornal:\s*/i, '').trim()
      : '';
    const tipoMateria = tdMatches[1]
      ? stripTags(tdMatches[1][1]).replace(/^Tipo:\s*/i, '').trim()
      : '';

    const tabela = classifyTipoMateria(tipoMateria);
    if (!tabela) continue;

    seenIds.add(materiaId);
    const dataPublicacao = dateMatch ? brDateToIso(dateMatch[1]) : null;
    const ano = dataPublicacao ? Number(dataPublicacao.slice(0, 4)) : null;
    const pagina = pageMatch ? pageMatch[1] : null;
    const snippet = stripTags(row3Html);
    const urlOrigem = cleanHref.startsWith('http') ? cleanHref : `${IOERJ_BASE}${cleanHref}`;

    hits.push({
      tabela,
      id_registro: materiaId,
      tipo: tipoMateria,
      data_publicacao: dataPublicacao,
      ano,
      pagina,
      jornal: jornal || null,
      snippet,
      url_origem: urlOrigem,
      view_path: cleanHref,
    });
  }

  return hits;
}

async function postIoerjSearch(term: string): Promise<IoerjSearchHit[]> {
  const exactQuery = `"${term.trim()}"`;
  const form = new URLSearchParams();
  form.set('textobusca', exactQuery);
  form.set('busca[jornal]', '');
  form.set('datapublicacao[dia]', '');
  form.set('datapublicacao[mes]', '');
  form.set('datapublicacao[ano]', '');
  form.set('tipobusca', 'texto');
  form.set('buscaordem', 'datapublicacao desc');
  form.set('buscar', 'Buscar');

  const res = await fetch(IOERJ_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
      Origin: IOERJ_BASE,
      Referer: `${IOERJ_BASE}/portal/modules/conteudoonline/busca_do.php`,
    },
    body: form.toString(),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Falha HTTP ${res.status} ao consultar o portal IOERJ.`);
  }

  const html = await res.text();
  return parseIoerjSearchHtml(html);
}

export async function searchIoerjLive(
  query: string,
  tabelaFiltro?: DoerjTabela | 'TODAS'
): Promise<IoerjSearchHit[]> {
  const trimmed = query.trim();
  let hits = await postIoerjSearch(trimmed);

  // Fallback sem prefixo SEI- caso a edição tenha separado "SEI-" por quebra de linha
  if (hits.length === 0 && /^SEI[-\s]+/i.test(trimmed)) {
    const core = trimmed.replace(/^SEI[-\s]+/i, '').trim();
    if (core.length >= 4) {
      hits = await postIoerjSearch(core);
    }
  }

  if (tabelaFiltro && tabelaFiltro !== 'TODAS') {
    return hits.filter((h) => h.tabela === tabelaFiltro);
  }
  return hits;
}

function reconstruct3ColumnFromBbox(xml: string): string {
  const pageMatch = xml.match(/<page\s+width="([\d.]+)"\s+height="([\d.]+)">/);
  if (!pageMatch) return '';

  const wPage = Number(pageMatch[1]);
  const hPage = Number(pageMatch[2]);

  interface WordBox {
    xmin: number;
    ymin: number;
    xmax: number;
    txt: string;
  }

  const rawWords: WordBox[] = [];
  const wordRegex =
    /<word\s+xMin="([\d.]+)"\s+yMin="([\d.]+)"\s+xMax="([\d.]+)"\s+yMax="([\d.]+)">([\s\S]*?)<\/word>/g;

  for (const m of xml.matchAll(wordRegex)) {
    const xmin = Number(m[1]);
    const ymin = Number(m[2]);
    const xmax = Number(m[3]);
    const txt = decodeHtmlEntities(m[5]);

    if (ymin < 72 || ymin > hPage - 68) continue;
    rawWords.push({ xmin, ymin, xmax, txt });
  }

  if (rawWords.length === 0) return '';

  const findGutter = (targetX: number) => {
    let bestX = targetX;
    let bestCount = Infinity;
    for (let x = Math.floor(targetX - 40); x <= Math.ceil(targetX + 40); x++) {
      let count = 0;
      for (const w of rawWords) {
        if (w.xmin <= x && x <= w.xmax) count++;
      }
      if (count < bestCount) {
        bestCount = count;
        bestX = x;
      }
    }
    return bestX;
  };

  const g1 = findGutter(wPage / 3);
  const g2 = findGutter((2 * wPage) / 3);

  const yBins = new Map<number, WordBox[]>();
  for (const w of rawWords) {
    const b = Math.floor(w.ymin / 8);
    const list = yBins.get(b) ?? [];
    list.push(w);
    yBins.set(b, list);
  }

  const binKeys = [...yBins.keys()].sort((a, b) => a - b);
  const minBin = binKeys[0];
  const maxBin = binKeys[binKeys.length - 1];

  const wideBins = new Set<number>();
  for (const b of binKeys) {
    const ws = yBins.get(b) ?? [];
    const crossesBoth =
      ws.some((w) => w.xmin < g1 - 2 && w.xmax > g1 + 2) &&
      ws.some((w) => w.xmin < g2 - 2 && w.xmax > g2 + 2);
    if (crossesBoth) wideBins.add(b);
  }

  const rawBands: Array<{ type: 'wide' | '3col'; y0: number; y1: number }> = [];
  let curType: 'wide' | '3col' = wideBins.has(minBin) ? 'wide' : '3col';
  let curStart = minBin;
  for (let b = minBin + 1; b <= maxBin; b++) {
    const t: 'wide' | '3col' = wideBins.has(b) ? 'wide' : '3col';
    if (t !== curType) {
      rawBands.push({ type: curType, y0: curStart * 8, y1: b * 8 });
      curType = t;
      curStart = b;
    }
  }
  rawBands.push({ type: curType, y0: curStart * 8, y1: (maxBin + 1) * 8 });

  const bands: Array<{ type: 'wide' | '3col'; y0: number; y1: number }> = [];
  for (const b of rawBands) {
    const normalizedType: 'wide' | '3col' =
      b.type === 'wide' && b.y1 - b.y0 < 24 ? '3col' : b.type;
    if (bands.length > 0 && bands[bands.length - 1].type === normalizedType) {
      bands[bands.length - 1].y1 = b.y1;
    } else {
      bands.push({ type: normalizedType, y0: b.y0, y1: b.y1 });
    }
  }

  const lines: string[] = [];
  for (const band of bands) {
    const bWords = rawWords.filter((w) => w.ymin >= band.y0 && w.ymin < band.y1);
    if (bWords.length === 0) continue;

    if (band.type === 'wide') {
      bWords.sort((a, b) => a.ymin - b.ymin || a.xmin - b.xmin);
      let curY: number | null = null;
      let curLine: WordBox[] = [];
      for (const w of bWords) {
        if (curY === null || Math.abs(w.ymin - curY) > 4.0) {
          if (curLine.length > 0) {
            curLine.sort((a, b) => a.xmin - b.xmin);
            lines.push(curLine.map((item) => item.txt).join(' '));
          }
          curY = w.ymin;
          curLine = [w];
        } else {
          curLine.push(w);
        }
      }
      if (curLine.length > 0) {
        curLine.sort((a, b) => a.xmin - b.xmin);
        lines.push(curLine.map((item) => item.txt).join(' '));
      }
    } else {
      const colWords = bWords.map((w) => ({
        col: w.xmin < g1 ? 0 : w.xmin < g2 ? 1 : 2,
        ymin: w.ymin,
        xmin: w.xmin,
        txt: w.txt,
      }));
      colWords.sort((a, b) => a.col - b.col || a.ymin - b.ymin || a.xmin - b.xmin);

      let curCol: number | null = null;
      let curY: number | null = null;
      let curLine: typeof colWords = [];
      for (const w of colWords) {
        if (curCol !== w.col || curY === null || Math.abs(w.ymin - curY) > 4.0) {
          if (curLine.length > 0) {
            curLine.sort((a, b) => a.xmin - b.xmin);
            lines.push(curLine.map((item) => item.txt).join(' '));
          }
          curCol = w.col;
          curY = w.ymin;
          curLine = [w];
        } else {
          curLine.push(w);
        }
      }
      if (curLine.length > 0) {
        curLine.sort((a, b) => a.xmin - b.xmin);
        lines.push(curLine.map((item) => item.txt).join(' '));
      }
    }
  }

  return lines.join('\n');
}

async function extractTextFromPdfBuffer(
  pdfBuffer: Buffer,
  mode: false | true | 'raw' = false
): Promise<string> {
  const tmpFile = path.join(
    os.tmpdir(),
    `doerj_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`
  );
  try {
    fs.writeFileSync(tmpFile, pdfBuffer);
    if (mode === 'raw') {
      return execFileSync('pdftotext', ['-raw', tmpFile, '-'], {
        maxBuffer: 10 * 1024 * 1024,
      }).toString('utf-8');
    }
    if (mode === true) {
      return execFileSync('pdftotext', [tmpFile, '-'], {
        maxBuffer: 10 * 1024 * 1024,
      }).toString('utf-8');
    }

    const bboxXml = execFileSync('pdftotext', ['-bbox', tmpFile, '-'], {
      maxBuffer: 15 * 1024 * 1024,
    }).toString('utf-8');
    const reconstructed = reconstruct3ColumnFromBbox(bboxXml);
    if (reconstructed && reconstructed.length > 50) {
      return reconstructed;
    }

    return execFileSync('pdftotext', ['-raw', tmpFile, '-'], {
      maxBuffer: 10 * 1024 * 1024,
    }).toString('utf-8');
  } catch {
    try {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(pdfBuffer));
      const extracted = await extractText(pdf, { mergePages: true });
      return (extracted.text || '').trim();
    } catch {
      return '';
    }
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  }
}

function cleanPageChrome(pageText: string): string {
  return (pageText || '')
    .replace(/A IMPRENSA OFICIAL DO ESTADO DO RIO DE JANEIRO garante a autenticidade deste[\s\S]*?$/gi, '')
    .replace(/Assinado digitalmente em [^\n]+/gi, '')
    .replace(/\f/g, '\n')
    .trim();
}

function extractBlockById(text: string, materiaId: string): { id: string; text: string } | null {
  const idRegex = /\bId:\s*(\d{5,10})\b/g;
  const blocks: Array<{ id: string; text: string }> = [];
  let lastIndex = 0;

  for (const match of text.matchAll(idRegex)) {
    const id = match[1];
    const endIdx = (match.index ?? 0) + match[0].length;
    blocks.push({
      id,
      text: text.slice(lastIndex, endIdx).trim(),
    });
    lastIndex = endIdx;
  }

  return blocks.find((b) => b.id === String(materiaId)) ?? null;
}

function trimToCanonicalAgencyHeader(rawBlock: string): string {
  let text = normalizeDoerjText(rawBlock);
  const headerMatches = [
    ...text.matchAll(
      /(?:^|\n)((?:SECRETARIA DE ESTADO DA MULHER[^\n]*|SECRETARIA DE ESTADO DE ASSIST[ÊE]NCIA[^\n]*|EXTRATO DE [^\n]+))(?:\s*(?:\n|$))/gi
    ),
  ];
  if (headerMatches.length > 0) {
    const sempiHeader = [...headerMatches]
      .reverse()
      .find((m) => /MULHER|POL[ÍI]TICAS INCLUSIVAS|ASSIST[ÊE]NCIA/i.test(m[1]));
    const fallbackHeader = [...headerMatches]
      .reverse()
      .find((m) => /EXTRATO DE/i.test(m[1]));
    const chosen = sempiHeader ?? (headerMatches.length > 1 ? fallbackHeader : null);
    if (chosen && chosen.index !== undefined) {
      const sliced = text.slice(chosen.index).trim();
      if (sliced.length >= 80) {
        text = sliced;
      }
    }
  }
  return text;
}

export async function fetchIoerjPublicationFullText(
  viewPath: string,
  materiaId: number | string | null
): Promise<{ fullText: string; resolvedUrl: string }> {
  const fullViewUrl = viewPath.startsWith('http') ? viewPath : `${IOERJ_BASE}${viewPath}`;

  const r1 = await fetch(fullViewUrl, {
    headers: { 'User-Agent': USER_AGENT },
    cache: 'no-store',
  });
  if (!r1.ok) {
    throw new Error(`HTTP ${r1.status} ao abrir view_publicacao.php no IOERJ.`);
  }

  const cookies1 = (r1.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const html1 = await r1.text();

  const refreshMatch = html1.match(/url=([^"'>\s]+)/i);
  if (!refreshMatch) {
    throw new Error('Redirecionamento para mostra_edicao.php não encontrado no IOERJ.');
  }

  const edicaoRelUrl = refreshMatch[1].replace(/&amp;/g, '&');
  const edicaoUrl = edicaoRelUrl.startsWith('http')
    ? edicaoRelUrl
    : `${IOERJ_BASE}${edicaoRelUrl.startsWith('/') ? '' : '/portal/modules/conteudoonline/'}${edicaoRelUrl}`;

  const r2 = await fetch(edicaoUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      ...(cookies1 ? { Cookie: cookies1 } : {}),
    },
    cache: 'no-store',
  });
  if (!r2.ok) {
    throw new Error(`HTTP ${r2.status} ao abrir mostra_edicao.php no IOERJ.`);
  }

  const cookies2 = (r2.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const mergedCookie = [cookies1, cookies2].filter(Boolean).join('; ');
  const html2 = await r2.text();

  const pdMatch = html2.match(/var\s+pd\s*=\s*"([^"]+)"/);
  const pageMatch = html2.match(/InitialBookmark\s*=\s*"page=(\d+)"/);
  if (!pdMatch || !pageMatch) {
    throw new Error('Token da edição ou página inicial não encontrados no IOERJ.');
  }

  const pd = pdMatch[1];
  const pageNum = Number(pageMatch[1]);

  const fetchSinglePagePdfBuf = async (pNum: number): Promise<Buffer | null> => {
    if (pNum < 1) return null;
    const singlePdfUrl = `${IOERJ_BASE}/portal/modules/conteudoonline/mostra_edicao.php?k=${pd.slice(0, 12)}F${pd.slice(12)}${pNum}`;
    const rPdf = await fetch(singlePdfUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        ...(mergedCookie ? { Cookie: mergedCookie } : {}),
      },
      cache: 'no-store',
    });
    if (!rPdf.ok) return null;
    const buf = Buffer.from(await rPdf.arrayBuffer());
    if (buf.length < 100 || buf.subarray(0, 5).toString() !== '%PDF-') {
      return null;
    }
    return buf;
  };

  const mainBuf = await fetchSinglePagePdfBuf(pageNum);
  const mainPageText = mainBuf ? await extractTextFromPdfBuffer(mainBuf, false) : '';
  if (!mainPageText) {
    return { fullText: '', resolvedUrl: fullViewUrl };
  }

  const rawPageText = mainBuf ? await extractTextFromPdfBuffer(mainBuf, 'raw') : '';
  let prevPageText = '';
  let nextPageText = '';

  const matIdStr = materiaId ? String(materiaId) : '';
  if (matIdStr) {
    const idRegex = new RegExp(`\\bId:\\s*${matIdStr}\\b`);
    if (!idRegex.test(mainPageText)) {
      const nextBuf = await fetchSinglePagePdfBuf(pageNum + 1);
      nextPageText = nextBuf ? await extractTextFromPdfBuffer(nextBuf, false) : '';
    } else {
      const firstIdMatch = mainPageText.match(/\bId:\s*(\d{5,10})\b/);
      if (firstIdMatch && firstIdMatch[1] === matIdStr && pageNum > 1) {
        const beforeFirstId = mainPageText.slice(0, firstIdMatch.index);
        if (
          !/\b(?:INSTRUMENTO\s*:|ESP[EÉ]CIE\s*:|EXTRATO\s+DE|PORTARIA\b|RESOLU[ÇC][ÃA]O\b)/i.test(
            beforeFirstId
          )
        ) {
          const prevBuf = await fetchSinglePagePdfBuf(pageNum - 1);
          prevPageText = prevBuf ? await extractTextFromPdfBuffer(prevBuf, false) : '';
        }
      }
    }
  }

  const combined = [
    prevPageText ? cleanPageChrome(prevPageText) : '',
    cleanPageChrome(mainPageText),
    nextPageText ? cleanPageChrome(nextPageText) : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (matIdStr) {
    const found = extractBlockById(combined, matIdStr);
    if (found && found.text.length >= 40) {
      let isolated = trimToCanonicalAgencyHeader(found.text);
      const hasHeader =
        /\b(?:MULHER|POL[ÍI]TICAS INCLUSIVAS|ASSIST[ÊE]NCIA)\b/i.test(isolated) &&
        /\b(?:INSTRUMENTO|EXTRATO DE)\b/i.test(isolated);
      if (!hasHeader && rawPageText) {
        const rawFound = extractBlockById(cleanPageChrome(rawPageText), matIdStr);
        if (rawFound && rawFound.text.length >= 80) {
          const rawTrimmed = trimToCanonicalAgencyHeader(rawFound.text);
          if (/\b(?:MULHER|POL[ÍI]TICAS INCLUSIVAS|EXTRATO DE)\b/i.test(rawTrimmed)) {
            isolated = rawTrimmed;
          }
        }
      }
      return { fullText: isolated, resolvedUrl: fullViewUrl };
    }
  }

  return {
    fullText: normalizeDoerjText(cleanPageChrome(mainPageText)),
    resolvedUrl: fullViewUrl,
  };
}
