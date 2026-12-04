import { createHash } from 'node:crypto';
import type { FinanceiroDiffOps } from './types';

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    const result: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      if (v !== undefined) {
        result[k] = canonicalize(v);
      }
    }
    return result;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function computePreviewHash(
  ops: FinanceiroDiffOps | unknown,
  deleteCandidateIds: {
    empenhos: string[];
    eventos: string[];
    liquidacoes: string[];
  }
): string {
  const payload = {
    ops,
    deleteCandidateIds: {
      empenhos: [...deleteCandidateIds.empenhos].sort(),
      eventos: [...deleteCandidateIds.eventos].sort(),
      liquidacoes: [...deleteCandidateIds.liquidacoes].sort(),
    },
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}
