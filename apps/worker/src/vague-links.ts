// Vague links (FR-39, D-108), after every page of a run is scanned: the proof needs all their titles.
// Code finds each link and its heading on a copy, writes the change, guards and checks it. No model.
// From the address alone the copies are the scan's; with the site's code they are its own files.
import {
  applyEditOps,
  buildProposal,
  contentHash,
  guard,
  parseNodes,
  type Clock,
  type EditOp,
  type IdGen,
} from '@beacon/core';
import {
  ADVICE,
  agentPaused,
  asApp,
  loadCopies,
  saveAdvice,
  savePreview,
  saveProposal,
  type Sql,
} from '@beacon/db';
import { mapFinding } from '@beacon/mapper';
import { findVagueLinks, type Place, type VagueLink } from '@beacon/scanner';
import { verify, withCheckoutPage, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { insideForm, pageFile } from './fix-job.ts';

type Site = { files: SiteFiles; commitSha: string; url?: string };
type Deps = { sql: Sql; browser: Browser; clock: Clock; ids: IdGen };
type Tag = { at: number; html: string; id: string | undefined };

/** shortcut: about two seconds each; raise it if pilot sites have more links that can be proven. */
const MAX_LINKS = 10;
const TITLE = 'Say where a vague link goes';

const elementsOf = (source: string) =>
  parseNodes(source).nodes.flatMap((n) => (n.kind === 'element' ? [n.element] : []));
type Element = ReturnType<typeof elementsOf>[number];
const wordsOf = (el: Element): string =>
  el.childNodes
    .map((c) =>
      'tagName' in c ? wordsOf(c) : c.nodeName === '#text' && 'value' in c ? c.value : '',
    )
    .join('');
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

const titleOf = (html: string) => {
  const el = elementsOf(html).find((e) => e.tagName === 'title');
  return el ? tidy(wordsOf(el)) : '';
};

/** The start tag at a place on the page, or nothing when the source and the page differ there. */
function tagAt(source: string, place: Place): Tag | undefined {
  const all = elementsOf(source).filter((e) => e.tagName === place.tag);
  const el = all[place.index];
  const tag = el?.sourceCodeLocation?.startTag;
  if (!el || !tag || all.length !== place.count || tidy(wordsOf(el)) !== place.text)
    return undefined;
  return {
    at: tag.startOffset,
    // A copy breaks its tags over lines (D-091).
    html: tidy(source.slice(tag.startOffset, tag.endOffset)).replace(/ >$/, '>'),
    id: el.attrs.find((a) => a.name === 'id')?.value,
  };
}

/** Ids that say what they are for, and that nothing on the page uses or points to. */
function opsFor(source: string, link: Tag, heading: Tag, words: string): EditOp[] {
  const slug = words
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40);
  const name = /^[a-z]/.test(slug) ? slug.replace(/-+$/, '') : 'heading';
  const free = (want: string) => {
    for (let n = 1; ; n++) {
      const id = n === 1 ? want : `${want}-${String(n)}`;
      if (!source.includes(`"${id}"`) && !source.includes(`#${id}`)) return id;
    }
  };
  const headingId = heading.id ?? free(name);
  const linkId = link.id ?? free(`${name}-link`);
  return [
    ...(heading.id
      ? []
      : [{ op: 'set_attr' as const, at: heading.at, name: 'id', value: headingId }]),
    ...(link.id ? [] : [{ op: 'set_attr' as const, at: link.at, name: 'id', value: linkId }]),
    { op: 'set_attr', at: link.at, name: 'aria-labelledby', value: `${linkId} ${headingId}` },
  ];
}

/** The change for one link, guarded and checked on a copy; nothing when any step says no. */
async function join(browser: Browser, files: SiteFiles, file: string, found: VagueLink) {
  const source = files[file];
  if (typeof source !== 'string') return undefined;
  const link = tagAt(source, found.link);
  const heading = tagAt(source, found.heading);
  if (!link || !heading) return undefined;
  const ops = opsFor(source, link, heading, found.heading.text);
  const after = applyEditOps(source, ops);
  const baseHash = contentHash(source);
  if (!guard({ ruleId: ADVICE, baseHash, files: [{ path: file, before: source, after }] }).ok)
    return undefined;
  const v = await verify(browser, {
    files,
    page: file,
    finding: { engine_rule: ADVICE, target: found.target },
    patch: { path: file, after },
  });
  if (v.status !== 'passed' || !v.evidence) return undefined;
  const tags = [tagAt(after, found.heading), tagAt(after, found.link)];
  return {
    ops,
    source,
    after,
    baseHash,
    verification: v,
    announced: { before: v.evidence.before, after: v.evidence.after },
    insideForm: insideForm(source, link.at),
    tags: {
      before: [heading, link].map((t) => t.html).join('\n'),
      after: tags.map((t) => t?.html ?? '').join('\n'),
    },
  };
}

const rationaleOf = ({ words, heading }: VagueLink) =>
  [
    `“${words}” does not say where it goes when a screen reader lists the links of a page.`,
    `This joins it to the heading “${heading.text}”, which the page shows belongs to it.`,
    'Nothing changes on screen, and no new words are written.',
    'This is advice, not a problem: the text around the link may already make it clear.',
  ].join(' ');

/** False when the org is paused (FR-28). One link that goes wrong never stops the run. */
export async function runVagueLinks(
  deps: Deps,
  { orgId, runId, site }: { orgId: string; runId: string; site?: Site },
): Promise<boolean> {
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  const pages = await app((tx) => loadCopies(tx, runId));
  const titles = Object.fromEntries(pages.map((p) => [p.url, titleOf(p.served)]));
  let left = MAX_LINKS;
  for (const page of pages) {
    const copy = site ? site.files : page.rendered && { [pageFile(page.url)]: page.rendered };
    if (!copy) continue;
    const file = site ? servedAsIs(site, page) : pageFile(page.url);
    if (!file) continue;
    try {
      const nothing = () => Promise.resolve();
      const found = await withCheckoutPage(deps.browser, copy, file, nothing, (p) =>
        findVagueLinks(p, { url: page.url, titles }),
      );
      for (const link of found) {
        if (left-- <= 0) return true;
        if (await app((tx) => agentPaused(tx))) return false;
        const made = await join(deps.browser, copy, file, link);
        if (!made) continue;
        const finding = {
          page_url: page.url,
          rule_id: ADVICE,
          impact: 'minor',
          target: link.target,
          html: link.html,
        };
        const said = { title: TITLE, rationale: rationaleOf(link) };
        await app(async (tx) => {
          const findingId = await saveAdvice(tx, { orgId, runId, finding });
          if (!site)
            return savePreview(tx, {
              orgId,
              runId,
              findingId,
              preview: {
                ruleId: ADVICE,
                ...said,
                before: made.tags.before,
                after: made.tags.after,
                announcedBefore: made.announced.before,
                announcedAfter: made.announced.after,
                verified: true,
                crop: null,
              },
            });
          const built = buildProposal(
            {
              runId,
              agent: { name: 'beacon-links', version: '1' },
              finding: {
                ruleId: ADVICE,
                impact: finding.impact,
                selector: link.target,
                pageUrl: page.url,
              },
              file: {
                path: file,
                source: made.source,
                baseHash: made.baseHash,
                commitSha: site.commitSha,
              },
              context: {
                pageUrl: page.url,
                insideForm: made.insideForm,
                decorativeAgreed: false,
                visualDiffRatio: made.verification.visualDiffRatio,
              },
              // Code chose the heading from proof, so there is no doubt of a model's to weigh.
              result: {
                kind: 'patch',
                ...said,
                confidence: 1,
                ops: made.ops,
                after: made.after,
                verification: made.verification,
              },
            },
            deps,
          );
          await saveProposal(tx, {
            orgId,
            findingId,
            ...built,
            announced: made.announced,
            ops: made.ops,
          });
        });
      }
    } catch (e) {
      console.error(e); // advice is extra: the rest of the report must not wait for it
    }
  }
  return true;
}

/** The repo file behind a page, when the live page is that file unchanged. */
function servedAsIs(site: Site, page: { url: string; served: string }): string | undefined {
  const map = mapFinding({
    files: site.files,
    pageUrl: page.url,
    ...(site.url ? { siteUrl: site.url } : {}),
    served: page.served,
    finding: { target: 'html', html: /<html[^>]*>/i.exec(page.served)?.[0] ?? '' },
  });
  return map.mapped ? map.file : undefined;
}
