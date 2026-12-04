import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const empenhoImportSchema = z.object({
  contrato_id: z.string().uuid(),
  processo_sei: z.string().min(3),
  chave_siga: z.string().min(3),
  numero_nota_empenho: z.string().min(5),
  tipo_empenho: z.enum(['ORDINARIO', 'ESTIMATIVO', 'GLOBAL']),
  data_emissao: z.string().regex(isoDateRegex),
  data_referencia_vigencia: z.string().regex(isoDateRegex),
  programa_trabalho: z.string().min(1),
  natureza_despesa: z.string().min(1),
  fonte_recurso: z.string().min(1),
  valor_empenhado_inicial: z.number().positive(),
  unidade_orcamentaria: z.string().nullable(),
  credor: z.string().nullable(),
  acao_descricao: z.string().nullable(),
  fonte_descricao: z.string().nullable(),
  marcador_fonte: z.string().nullable(),
  tipo_licitacao_siafe: z.string().nullable(),
  nota_reserva: z.string().nullable(),
});

export const eventoImportSchema = z.object({
  id: z.string().uuid().optional(),
  numero_ne_original: z.string().min(5),
  tipo_evento: z.enum(['REFORCO', 'ANULACAO_PARCIAL', 'ANULACAO_TOTAL', 'CANCELAMENTO_RP']),
  numero_ne_evento: z.string().min(5),
  processo_sei: z.string().min(3),
  chave_siga: z.string().nullable(),
  data_evento: z.string().regex(isoDateRegex),
  valor_evento: z.number().positive(),
  motivo: z.string().min(3),
});

export const liquidacaoImportSchema = z.object({
  numero_ne: z.string().min(5),
  processo_sei: z.string().min(3),
  numero_nota_fiscal: z.string().min(1),
  data_emissao_nota_fiscal: z.string().regex(isoDateRegex),
  competencia_mes_ano: z.string().regex(/^\d{2}\/\d{4}$/),
  numero_nota_liquidacao: z.string().min(5),
  data_emissao_nl: z.string().regex(isoDateRegex),
  valor_liquidado: z.number().positive(),
  ordem_bancaria: z.string().nullable(),
  valor_pago: z.number().nonnegative(),
});

export const commitFinanceiroSchema = z.object({
  previewHash: z.string().length(64, 'Hash da prévia inválido.'),
  dataBaseExtrato: z.string().regex(isoDateRegex, 'Data-base do extrato inválida (AAAA-MM-DD).'),
  deleteIds: z.object({
    empenhos: z.array(z.string().uuid()),
    eventos: z.array(z.string().uuid()),
    liquidacoes: z.array(z.string().uuid()),
  }),
  confirmarExclusoes: z.boolean(),
});

export const commitContratosSchema = z.object({
  previewHash: z.string().length(64, 'Hash da prévia inválido.'),
});

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateUploadedFile(
  file: File,
  allowedExtensions: readonly string[]
): string | null {
  if (!file || file.size === 0) {
    return `O arquivo "${file?.name || 'enviado'}" está vazio.`;
  }
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return `O arquivo "${file.name}" excede o limite de 10 MB.`;
  }
  const lower = file.name.toLowerCase();
  const hasExt = allowedExtensions.some((ext) => lower.endsWith(ext));
  if (!hasExt) {
    return `Extensão não suportada para "${file.name}". Permitidas: ${allowedExtensions.join(', ')}.`;
  }
  return null;
}
