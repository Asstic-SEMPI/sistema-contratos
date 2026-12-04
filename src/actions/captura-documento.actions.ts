'use server';

import { getUserProfile } from '@/lib/auth/get-user-profile';
import { decodeBuffer } from '@/lib/import/csv-parser';
import { extrairSugestoes } from '@/lib/import/documento-extractor';
import type { DocumentoSugestoes } from '@/lib/import/types';
import { validateUploadedFile } from '@/lib/validators/importacao.schema';
import type { TipoAlteracao } from '@/lib/types/database.types';

export interface ExtrairDocumentoResponse {
  success: boolean;
  message?: string;
  sugestoes?: DocumentoSugestoes;
  textoExtraido?: string;
  avisos?: string[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function flattenJsonToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(flattenJsonToText).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${flattenJsonToText(v)}`)
      .join('\n');
  }
  return '';
}

export async function extrairDocumentoAction(
  formData: FormData
): Promise<ExtrairDocumentoResponse> {
  const { user, profile } = await getUserProfile();
  if (!user) {
    return { success: false, message: 'Não autenticado.' };
  }
  if (!profile || !['ADMIN', 'GESTOR_CONTRATOS'].includes(profile.role)) {
    return {
      success: false,
      message: 'Permissão negada. Apenas Administradores ou Gestores de Contratos podem capturar documentos.',
    };
  }

  const rawFile = formData.get('arquivo');
  const rawTexto = String(formData.get('textoColado') || '').trim();
  const avisos: string[] = [];

  let texto = '';
  let jsonDirectSugestoes: DocumentoSugestoes | null = null;

  if (rawFile instanceof File && rawFile.size > 0) {
    const fileErr = validateUploadedFile(rawFile, [
      '.txt',
      '.csv',
      '.html',
      '.htm',
      '.json',
      '.pdf',
    ]);
    if (fileErr) {
      return { success: false, message: fileErr };
    }

    const lower = rawFile.name.toLowerCase();
    const buf = new Uint8Array(await rawFile.arrayBuffer());

    if (lower.endsWith('.pdf')) {
      try {
        const { extractText, getDocumentProxy } = await import('unpdf');
        const pdf = await getDocumentProxy(buf);
        const extracted = await extractText(pdf, { mergePages: true });
        texto = (extracted.text || '').trim();
        if (texto.length < 30) {
          avisos.push(
            'PDF digitalizado sem camada de texto; OCR não suportado — cole o texto manualmente no campo ao lado.'
          );
        }
      } catch {
        return {
          success: false,
          message: 'Não foi possível ler o PDF enviado. Tente colar o texto do DOERJ ou extrato diretamente.',
        };
      }
    } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const decoded = decodeBuffer(buf);
      texto = stripHtml(decoded.text);
    } else if (lower.endsWith('.json')) {
      const decoded = decodeBuffer(buf);
      try {
        const parsed = JSON.parse(decoded.text) as Record<string, unknown>;
        texto = flattenJsonToText(parsed);

        const knownKeys = [
          'processo_sei',
          'tipo',
          'vigencia_termo_inicio',
          'vigencia_termo_fim',
          'procedimento',
          'numero_contrato',
        ];
        const hasKnown = knownKeys.some((k) => typeof parsed[k] === 'string');
        if (hasKnown) {
          const base = extrairSugestoes(texto);
          const validTipos: TipoAlteracao[] = [
            'ADITIVO_PRAZO',
            'ADITIVO_VALOR',
            'ADITIVO_MISTO',
            'APOSTILAMENTO',
          ];
          const tipoRaw = typeof parsed.tipo === 'string' ? parsed.tipo : undefined;
          const tipo =
            tipoRaw && validTipos.includes(tipoRaw as TipoAlteracao)
              ? (tipoRaw as TipoAlteracao)
              : base.alteracao.tipo;

          jsonDirectSugestoes = {
            ...base,
            tipoDetectado: parsed.procedimento || tipo ? 'ALTERACAO' : base.tipoDetectado,
            contrato: {
              ...base.contrato,
              numero_contrato:
                typeof parsed.numero_contrato === 'string'
                  ? parsed.numero_contrato
                  : base.contrato.numero_contrato,
              processo_sei:
                typeof parsed.processo_sei === 'string'
                  ? parsed.processo_sei
                  : base.contrato.processo_sei,
              contratada_cnpj:
                typeof parsed.contratada_cnpj === 'string'
                  ? parsed.contratada_cnpj.replace(/\D/g, '')
                  : base.contrato.contratada_cnpj,
              contratada_razao_social:
                typeof parsed.contratada_razao_social === 'string'
                  ? parsed.contratada_razao_social
                  : base.contrato.contratada_razao_social,
              objeto: typeof parsed.objeto === 'string' ? parsed.objeto : base.contrato.objeto,
            },
            alteracao: {
              ...base.alteracao,
              procedimento:
                typeof parsed.procedimento === 'string'
                  ? parsed.procedimento
                  : base.alteracao.procedimento,
              processo_sei:
                typeof parsed.processo_sei === 'string'
                  ? parsed.processo_sei
                  : base.alteracao.processo_sei,
              tipo,
              vigencia_termo_inicio:
                typeof parsed.vigencia_termo_inicio === 'string'
                  ? parsed.vigencia_termo_inicio
                  : base.alteracao.vigencia_termo_inicio,
              vigencia_termo_fim:
                typeof parsed.vigencia_termo_fim === 'string'
                  ? parsed.vigencia_termo_fim
                  : base.alteracao.vigencia_termo_fim,
              valor_diferenca:
                typeof parsed.valor_diferenca === 'number'
                  ? parsed.valor_diferenca
                  : base.alteracao.valor_diferenca,
              justificativa_resumo:
                typeof parsed.justificativa_resumo === 'string'
                  ? parsed.justificativa_resumo
                  : base.alteracao.justificativa_resumo,
            },
            evidencias: {
              ...base.evidencias,
              json_estruturado: {
                trecho: `Campos extraídos diretamente do arquivo JSON (${rawFile.name}).`,
                confianca: 'ALTA',
              },
            },
          };
        }
      } catch {
        texto = decoded.text;
        avisos.push('Arquivo .json não pôde ser interpretado como JSON válido; analisado como texto.');
      }
    } else {
      const decoded = decodeBuffer(buf);
      texto = decoded.text;
    }
  } else if (rawTexto) {
    texto = rawTexto;
  } else {
    return {
      success: false,
      message: 'Envie um arquivo (.txt, .csv, .html, .json, .pdf) ou cole o texto da matéria/extrato.',
    };
  }

  const sugestoes = jsonDirectSugestoes ?? extrairSugestoes(texto);

  return {
    success: true,
    sugestoes,
    textoExtraido: texto.slice(0, 20000),
    avisos,
  };
}
