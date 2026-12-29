// A site whose code is components, not pages (FR-46, FR-47, D-115). A fix is written and tested on a
// copy of the scanned page, as for a site with no code connected (D-091). Then it is carried to the one
// source line that drew the element. Nothing in the code is ever run (D-008).
import { applySourceEdit, guardSource, type EditOp } from '@beacon/core';
import {
  mapBuilt,
  mapFinding,
  repoPathOf,
  type BuiltReason,
  type UnmappedReason,
} from '@beacon/mapper';
import type { SiteFiles } from '@beacon/verifier';
import { pageFile, sha } from './fix-job.ts';

export type ScannedPage = { url: string; served: string; rendered?: string | null; text: string };
type Place = { files: SiteFiles; pageUrl: string; siteUrl?: string; html: string };
export type BuiltReasons = UnmappedReason | BuiltReason | 'drawn_many_times';

/**
 * The copy a fix is made on: the HTML as served when the element is in it, else the page as
 * rendered, for a client-rendered site whose served HTML is an empty shell (FR-33, D-091).
 */
export function copyOf(
  page: { url: string; served: string; rendered?: string | null },
  finding: { target: string; html: string },
): string {
  const found = (html: string) =>
    mapFinding({ files: { [pageFile(page.url)]: html }, pageUrl: page.url, served: html, finding })
      .mapped;
  return page.rendered && !found(page.served) && found(page.rendered) ? page.rendered : page.served;
}

/** The picture an element shows, from the public folder, at the address the page asks for it. */
function pictureOf(files: SiteFiles, pageUrl: string, snippet: string): SiteFiles {
  const src = /\ssrc="([^"]*)"/.exec(snippet)?.[1]?.replaceAll('&amp;', '&');
  if (src === undefined) return {};
  const asked = new URL(src, pageUrl);
  // next/image serves a picture through an address of its own.
  const real = asked.pathname === '/_next/image' ? asked.searchParams.get('url') : null;
  const path = repoPathOf(real === null ? asked : new URL(real, pageUrl));
  const at = repoPathOf(asked);
  const data = files[`public/${path ?? ''}`];
  return at !== undefined && data !== undefined ? { [at]: data } : {};
}

/** The copy of the page, and the line that drew the element; or why no line can take a fixed text. */
export function placeOf(input: {
  files: SiteFiles;
  siteUrl?: string;
  page: ScannedPage;
  finding: { target: string; html: string };
}):
  | { ok: true; html: string; copy: SiteFiles; path: string; at: number; line: SourceLine }
  | { ok: false; reason: BuiltReasons } {
  const { page, finding, files } = input;
  const html = copyOf(page, finding);
  const path = pageFile(page.url);
  const copy: SiteFiles = { ...pictureOf(files, page.url, finding.html), [path]: html };
  const found = mapFinding({ files: { [path]: html }, pageUrl: page.url, served: html, finding });
  if (!found.mapped) return { ok: false, reason: found.reason };
  const place: Place = {
    files,
    pageUrl: page.url,
    html,
    ...(input.siteUrl === undefined ? {} : { siteUrl: input.siteUrl }),
  };
  const line = mapBuilt({ ...place, at: found.at });
  if (!line.mapped) return { ok: false, reason: line.reason };
  if (!line.fixed) return { ok: false, reason: 'drawn_many_times' };
  return { ok: true, html, copy, path, at: found.at, line };
}
export type SourceLine = { file: string; at: number };

/** Where on the copy a source line's element is, or undefined when the code no longer draws it there. */
export function onPage(place: Place, line: SourceLine): number | undefined {
  for (const { index } of place.html.matchAll(/<[a-z]/gi)) {
    const m = mapBuilt({ ...place, at: index });
    if (m.mapped && m.file === line.file && m.at === line.at) return index;
  }
  return undefined;
}

/** The same one change, in the source: null when it is not one text on an element the code drew once. */
export function carry(
  place: Place,
  ruleId: string,
  ops: EditOp[],
): { file: string; source: string; after: string; ops: EditOp[] } | null {
  const [op, ...more] = ops;
  if (op?.op !== 'set_attr' || more.length > 0) return null;
  const line = mapBuilt({ ...place, at: op.at });
  const source = line.mapped ? place.files[line.file] : undefined;
  if (!line.mapped || !line.fixed || typeof source !== 'string') return null;
  const { file, at } = line;
  const after = applySourceEdit({ path: file, source, at, name: op.name, value: op.value });
  const files = [{ path: file, before: source, after }];
  if (!guardSource({ ruleId, baseHash: sha(source), files }).ok) return null;
  return { file, source, after, ops: [{ ...op, at }] };
}
