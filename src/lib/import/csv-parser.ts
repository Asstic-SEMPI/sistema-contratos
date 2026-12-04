export interface DecodedText {
  text: string;
  encoding: 'utf-8' | 'latin1';
}

export interface ParsedCsvRow {
  lineNumber: number;
  cells: string[];
}

export function decodeBuffer(buf: Uint8Array): DecodedText {
  let slice = buf;
  let hadBom = false;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    slice = buf.subarray(3);
    hadBom = true;
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(slice);
    return { text, encoding: 'utf-8' };
  } catch {
    const text = new TextDecoder('windows-1252').decode(hadBom ? buf : slice);
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'latin1' };
  }
}

export function detectDelimiter(headerLine: string): ';' | ',' {
  if (headerLine.includes(';')) return ';';
  if (headerLine.includes(',')) return ',';
  return ';';
}

export function parseDelimited(text: string, delimiter: ';' | ',' = ';'): ParsedCsvRow[] {
  const rows: ParsedCsvRow[] = [];
  const cleanText = text.replace(/^\uFEFF/, '');

  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let currentLineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (next === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') {
          currentLineNumber++;
        }
        currentField += char;
      }
      continue;
    }

    if (char === '"') {
      if (currentField.length === 0) {
        inQuotes = true;
      } else {
        currentField += char;
      }
      continue;
    }

    if (char === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if (char === '\r' && next === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push({ lineNumber: rowStartLine, cells: currentRow });
      }
      currentRow = [];
      currentField = '';
      currentLineNumber++;
      rowStartLine = currentLineNumber;
      i++;
      continue;
    }

    if (char === '\n' || char === '\r') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push({ lineNumber: rowStartLine, cells: currentRow });
      }
      currentRow = [];
      currentField = '';
      currentLineNumber++;
      rowStartLine = currentLineNumber;
      continue;
    }

    currentField += char;
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim() !== '')) {
      rows.push({ lineNumber: rowStartLine, cells: currentRow });
    }
  }

  return rows;
}
