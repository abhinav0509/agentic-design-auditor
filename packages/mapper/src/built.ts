// The source line on a site built from components (FR-46, D-115).
export type BuiltReason = 'no_file' | 'no_match' | 'ambiguous';
export type BuiltResult =
  | {
      mapped: true;
      file: string;
      at: number;
      line: number;
      /** One text fits everything this line draws. */
      fixed: boolean;
    }
  | { mapped: false; reason: BuiltReason };

export function mapBuilt(_input: {
  files: Record<string, string | Uint8Array>;
  pageUrl: string;
  html: string;
  at: number;
}): BuiltResult {
  return { mapped: false, reason: 'no_file' };
}
