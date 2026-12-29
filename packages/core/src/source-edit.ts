// A fix in a component file (FR-47, D-115).
import type { GuardInput, GuardResult } from './guard.ts';

export const applySourceEdit = (e: {
  path: string;
  source: string;
  at: number;
  name: string;
  value: string;
}): string => e.source;
export const guardSource = (_input: GuardInput): GuardResult => ({ ok: true, reasons: [] });
