import { contrastRatio } from '@beacon/core';
import { changesOf, type Changes } from './changes.ts';
import { causeOf, plainOf, undecidedOf } from './plain.ts';
import { shadesFor, whatToDo, type ToDo } from './what-to-do.ts';

export type Question = {
  id: string;
  title: string;
  rationale: string;
  pageUrl: string;
  file: string;
  question: { text: string; options: string[] };
};

/** `ratio` is the new contrast, on the same background. */
export type ColourChange = {
  before: Colors;
  after: string;
  ratio: number;
  beforeCrop: string | null;
};
export type Colors = {
  text: string;
  background: string;
  ratio: number;
  needed: number;
  /** Under a faint layer: how far it can move a colour, 0 to 1 (D-113). */
  haze?: number;
};

export type ReportInput = {
  siteUrl: string;
  scannedAt: string;
  pages: { url: string; error: string | null }[];
  issues: {
    pageUrl: string;
    ruleId: string;
    actionable: boolean;
    impact: string;
    selector: string;
    html: string;
    help: string | null;
    tags: string[];
    crop: string | null;
    /** The view it shows up in, when that is not the wide, light one (FR-37). */
    view?: string | undefined;
    /** Weak contrast only: the two colours, their ratio and the ratio the text needs (D-085). */
    colors?: Colors | undefined;
  }[];
  /** Pages the agent reviewed (D-048); absent or empty when no review ran. */
  reviewedPages?: string[];
  /** The run's proposed fixes and the PRs they went into (FR-10, D-054). */
  fixes?: {
    id: string;
    status: string;
    title: string;
    rationale: string;
    ruleId: string;
    pageUrl: string;
    file: string;
    diff: string | undefined;
    risk: string | undefined;
    announcedBefore: string | null;
    announcedAfter: string | null;
    crop: string | null;
    /** FR-24: the one set_attr value a reviewer may edit (D-061). */
    edit?: { name: string; value: string };
    /** A style sheet colour (FR-18): the colours before, the new one, and the picture before. */
    colour?: { before: Colors; after: string; beforeCrop: string | null };
  }[];
  /** Questions the agent is waiting on a reviewer to answer (D-064). */
  questions?: Question[];
  pullRequests?: { number: number; url: string; branch: string; proposalIds: string[] }[];
  /** Fixes Beacon would make, checked on a copy of the live page (URL-only report, D-056). */
  previews?: {
    pageUrl: string;
    ruleId: string;
    title: string;
    rationale: string;
    before: string;
    after: string;
    announcedBefore: string | null;
    announcedAfter: string | null;
    verified: boolean;
    crop: string | null;
    /** As on a fix: a style sheet colour (FR-18). */
    colour?: { before: Colors; after: string; beforeCrop: string | null };
  }[];
  /** The rule of each fix the AI service failed to write, once per fix (FR-35). */
  unwritten?: string[];
  /** Elements a finished job made no fix for, and why (D-098). */
  left?: Left[];
  /** The path the Tab key takes through each page it was tried on (FR-36). */
  /** Whether every page was also checked small, large, for touch and dark (FR-37). */
  views?: boolean;
  keyboard?: {
    pageUrl: string;
    stops: { target: string; kind: string; name: string }[];
    picture: string | null;
    complete: boolean;
    blocked: boolean;
  }[];
  /** The last finished scan of this site (FR-48). */
  previous?: Pick<ReportInput, 'scannedAt' | 'pages' | 'issues' | 'titles' | 'headings'> & {
    sameChecks: boolean;
  };
  /** Each page's title, as written in its HTML (FR-45). */
  titles?: { pageUrl: string; title: string }[];
  /** Each page's headings in order, for the pages where they were read (FR-40). */
  headings?: { pageUrl: string; headings: { level: number; text: string }[] }[];
  /** What the checks could not decide, for a person (addendum A.5). */
  undecided?: {
    pageUrl: string;
    ruleId: string;
    selector: string;
    html: string;
    help: string;
    reason: string;
  }[];
  reviewFlags?: {
    pageUrl: string;
    candidate: 'image' | 'link';
    kind: 'unhelpful_alt' | 'vague_link';
    selector: string;
    text: string;
    reason: string;
    suggestion: string;
    crop: string | null;
  }[];
};
export type Left = {
  pageUrl: string;
  ruleId: string;
  selector: string;
  html: string;
  reason:
    | 'question'
    | 'declined'
    | 'blocked'
    | 'unmapped'
    | 'unsettled'
    /** Faint text whose style sheet line cannot be changed safely; `note` is the scanner's code. */
    | 'colour_line'
    | null;
  /** The agent's own question or explanation. */
  note: string | null;
};
type Instance = {
  pageUrl: string;
  selector: string;
  html: string;
  crop: string | null;
  view?: string;
};
export type Report = {
  /** Since the last scan (FR-48); null for a first one. */
  changes: Changes | null;
  /** One entry per cause (D-085): a rule, or the rules that one mistake sets off together. */
  groups: {
    rule: string;
    title: string;
    /** What it means for someone using the site; null for a rule we have no words for. */
    why: string | null;
    impact: string;
    kind: 'wcag' | 'best-practice';
    refs: string[];
    fixable: boolean;
    count: number;
    instances: Instance[];
    /** The instances with repeats put together: the same element on several pages is one entry. */
    elements: (Omit<Instance, 'pageUrl'> & { pages: string[] })[];
    /** Weak contrast by pair of colours, most used first. */
    colors: (Colors & { count: number })[];
    /** For each of `colors` (FR-44): a shade that passes, or null; `shared` when it passes on every background of that text. */
    shades: {
      use: string | null;
      shared: boolean;
      /** Change this instead of the text. */ background?: string;
    }[];
    /** What to change (FR-44); null for a rule we have no advice for. */
    todo: ToDo | null;
  }[];
  totals: {
    issues: number;
    byImpact: { critical: number; serious: number; moderate: number; minor: number };
    pagesScanned: number;
    pagesNotScanned: number;
  };
  notScanned: { url: string; reason: string }[];
  coverage: { summary: string; checked: string[]; notChecked: string[] };
  previews: {
    rule: string;
    pageUrl: string;
    title: string;
    rationale: string;
    before: string;
    after: string;
    announced: { before: string; after: string } | null;
    verified: boolean;
    crop: string | null;
    colour?: ColourChange;
  }[];
  fixes: {
    id: string;
    /** The rule it fixes, so it shares that issue's stop number (D-079). */
    rule: string;
    title: string;
    status: string;
    /** What the status means to the reader; a fix in a PR names it. */
    statusLabel: string;
    pr: { number: number; url: string } | null;
    /** low, medium or high: only low-risk fixes may be approved in bulk (FR-12). */
    risk: string | null;
    riskLabel: string | null;
    rationale: string;
    pageUrl: string;
    file: string;
    diff: string | null;
    announced: { before: string; after: string } | null;
    crop: string | null;
    edit?: { name: string; value: string };
    colour?: ColourChange;
  }[];
  questions: Question[];
  /** The rule of each fix that could not be written this time (FR-35). */
  unwritten: string[];
  /** Elements that got no fix, under the rule whose group lists them (D-098). */
  left: { rule: string; pageUrl: string; selector: string; why: string }[];
  /** The Tab key's path through each page (FR-36); `notes` say what is wrong or unsure at a stop. */
  keyboard: {
    pageUrl: string;
    stops: { kind: string; name: string; notes: string[] }[];
    picture: string | null;
    complete: boolean;
    blocked: boolean;
  }[];
  /** Each page's headings (FR-40); `skipped` is the first and last level a jump leaves out. */
  headings: {
    pageUrl: string;
    headings: { level: number; text: string; skipped: [number, number] | null }[];
  }[];
  /** What the checks could not decide, by rule (D-094): never part of groups or totals. */
  undecided: {
    title: string;
    why: string;
    elements: { selector: string; html: string; reason: string; pages: string[] }[];
  }[];
  review: {
    reviewedPages: number;
    notReviewed: string[];
    flags: {
      pageUrl: string;
      title: string;
      label: string;
      current: string;
      reason: string;
      suggestion: string;
      crop: string | null;
    }[];
  } | null;
};

const IMPACTS = ['critical', 'serious', 'moderate', 'minor'] as const;
const severity = (impact: string) => {
  const i = (IMPACTS as readonly string[]).indexOf(impact);
  return i === -1 ? IMPACTS.length : i;
};

/** The rules Beacon fixes, with their references (their rows carry no axe text or tags). */
const FIXABLE: Record<string, string[]> = {
  'image-alt': ['WCAG 1.1.1'],
  label: ['WCAG 1.3.1', 'WCAG 4.1.2'],
  'html-has-lang': ['WCAG 3.1.1'],
  'label-content-name-mismatch': ['WCAG 2.5.3'],
  'aria-prohibited-attr': ['WCAG 4.1.2'],
  'link-name': ['WCAG 2.4.4', 'WCAG 4.1.2'],
  'button-name': ['WCAG 4.1.2'],
};

/** axe tags such as `wcag244` become "WCAG 2.4.4"; references only, never a claim. */
const refsOf = (tags: string[]) =>
  tags.flatMap((t) => {
    const m = /^wcag(\d)(\d)(\d+)$/.exec(t);
    return m ? [`WCAG ${m[1] ?? ''}.${m[2] ?? ''}.${m[3] ?? ''}`] : [];
  });

const REASONS: Record<string, string> = {
  URL_NOT_ALLOWED: 'The address is private or not allowed, so it was not opened.',
  SCAN_FAILED: 'The page could not be loaded.',
};

const ALONE = 'Using the site with a keyboard alone, and where focus goes';
const SMALL = 'The pages on a small screen, with large text or in a dark theme';
const COVERAGE = {
  summary:
    'Automated checks find only part of the barriers on a site. A human review, and testing with disabled people, are still needed before relying on these results.',
  checked: [
    'The rendered pages listed below, as a visitor would load them',
    'The rules that axe-core, a widely used accessibility engine, runs by default',
  ],
  notChecked: [
    ALONE,
    SMALL,
    'How the pages sound in a screen reader, in order',
    'Whether text alternatives and labels actually make sense',
    'Video, audio, PDFs and other documents',
    'Pages behind a log in, and anything after a form is sent',
    'Pages not in the list below',
  ],
};

/** The Tab key's (FR-36), the other views' (FR-37) and the headings' (FR-40) parts of the coverage, only when they ran. */
const coverageOf = (keyboard: boolean, views: boolean, headings: boolean): Report['coverage'] => ({
  ...COVERAGE,
  checked: [
    ...COVERAGE.checked,
    ...(headings ? ['The headings a screen reader gets, and the levels they skip'] : []),
    ...(keyboard ? ['Moving through the pages with the Tab key, on a wide screen'] : []),
    ...(views
      ? [
          'The pages at 320 pixels wide, zoomed to 200%, and with only the text twice as big',
          'The size of buttons and links for touch, at 320 pixels wide',
          'Text contrast in the dark theme, when the site follows the device',
        ]
      : []),
  ],
  notChecked: [
    ...(keyboard
      ? [
          'Enter, Space and the arrow keys, and whatever they open',
          'Whether a focus mark that can be seen is strong enough',
        ]
      : []),
    ...(views
      ? ['The pages on a real phone, or turned sideways', 'A dark theme that a button switches on']
      : []),
    ...COVERAGE.notChecked.filter((c) => !(keyboard && c === ALONE) && !(views && c === SMALL)),
  ],
});

/** The rules that speak about one stop on the path. */
const AT_A_STOP = new Set([
  'keyboard-trap',
  'focus-not-visible',
  'keyboard-loop',
  'focus-hard-to-see',
  'focus-order',
]);

function pathsOf(input: ReportInput): Report['keyboard'] {
  const said = [
    ...input.issues.map((i) => ({ ...i, title: plainOf(i.ruleId)?.title })),
    ...(input.undecided ?? []).map((u) => ({ ...u, title: undecidedOf(u.ruleId, '').title })),
  ].filter((x) => AT_A_STOP.has(x.ruleId));
  return (input.keyboard ?? []).map(({ stops, ...path }) => ({
    ...path,
    stops: stops.map(({ target, kind, name }) => ({
      kind,
      name,
      notes: said.flatMap((x) =>
        x.pageUrl === path.pageUrl && x.selector === target && x.title ? [x.title] : [],
      ),
    })),
  }));
}

const REVIEW_KINDS = {
  unhelpful_alt: { title: 'Alt text that does not describe the image', label: 'Alt text' },
  vague_link: { title: 'Link text that does not say where it goes', label: 'Link text' },
} as const;

const STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved, not yet in a pull request',
  rejected: 'Rejected',
  failed_verification: 'Did not pass verification',
  apply_failed: 'No longer applies to the site',
  stale: 'Out of date',
  expired: 'Expired',
  merged: 'Merged',
  reverted: 'Reverted',
  blocked: 'Blocked by the safety guard',
};
const RISK_LABELS: Record<string, string> = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
};

// The colours come from the scanned page, so anything but a plain hex value is dropped (NFR-02).
const HEX = /^#[0-9a-f]{6}$/i;

function colourOf(c: NonNullable<ReportInput['fixes']>[number]['colour']): {
  colour?: ColourChange;
} {
  if (!c || ![c.before.text, c.before.background, c.after].every((h) => HEX.test(h))) return {};
  // Rounded down, so the page never claims more contrast than there is.
  const ratio = Math.floor(contrastRatio(c.after, c.before.background) * 100) / 100;
  return { colour: { ...c, ratio } };
}

function fixesOf(input: ReportInput): Report['fixes'] {
  const prs = input.pullRequests ?? [];
  return (input.fixes ?? []).map((f) => {
    const pr = prs.find((p) => p.proposalIds.includes(f.id));
    return {
      id: f.id,
      rule: f.ruleId,
      title: f.title,
      status: f.status,
      statusLabel:
        f.status === 'applied' && pr
          ? `In pull request #${String(pr.number)}`
          : (STATUS_LABELS[f.status] ?? f.status),
      pr: pr ? { number: pr.number, url: pr.url } : null,
      risk: f.risk ?? null,
      riskLabel: f.risk ? (RISK_LABELS[f.risk] ?? null) : null,
      rationale: f.rationale,
      pageUrl: f.pageUrl,
      file: f.file,
      diff: f.diff ?? null,
      announced:
        f.announcedBefore !== null && f.announcedAfter !== null
          ? { before: f.announcedBefore, after: f.announcedAfter }
          : null,
      crop: f.crop,
      ...(f.edit ? { edit: f.edit } : {}),
      ...colourOf(f.colour),
    };
  });
}

/** The agent review (D-048): null when none ran. */
function reviewOf(input: ReportInput): Report['review'] {
  const reviewed = input.reviewedPages ?? [];
  const flags = input.reviewFlags ?? [];
  // shortcut: no reviewed page reads as "no review ran"; a run whose every review failed looks the
  // same. Store the run's review setting when that needs telling apart.
  if (reviewed.length === 0 && flags.length === 0) return null;
  const done = new Set(reviewed);
  return {
    reviewedPages: reviewed.length,
    notReviewed: input.pages.filter((p) => p.error === null && !done.has(p.url)).map((p) => p.url),
    flags: flags.map((f) => ({
      pageUrl: f.pageUrl,
      ...REVIEW_KINDS[f.kind],
      current: f.text,
      reason: f.reason,
      suggestion: f.suggestion,
      crop: f.crop,
    })),
  };
}

/** The same element (same selector and code) on several pages is one, with all its pages. */
function elementsOf(instances: Instance[]): Report['groups'][number]['elements'] {
  const seen = new Map<string, Report['groups'][number]['elements'][number]>();
  for (const { pageUrl, ...e } of instances) {
    const key = `${e.selector}\n${e.html}\n${e.view ?? ''}`;
    const same = seen.get(key);
    if (!same) seen.set(key, { ...e, pages: [pageUrl] });
    else {
      if (!same.pages.includes(pageUrl)) same.pages.push(pageUrl);
      same.crop ??= e.crop;
    }
  }
  return [...seen.values()];
}

/** Why a line's colour is left alone (FR-18): a change there could miss, or reach too far. */
const COLOUR_LINE: Record<string, string> = {
  important: 'Its colour is set with !important, so Tenji leaves it to a person.',
  conditional: 'Its colour only applies in some conditions, such as certain screen sizes.',
  inline_style: 'Its colour is set in the page itself, not in a style sheet.',
  style_tag: 'Its colour is set in the page itself, not in a style sheet.',
  other_site: 'Its style sheet comes from another site.',
  see_through: 'The text is faded or see-through, so changing its colour may not be enough.',
  not_found: 'Tenji could not find the line that sets its colour.',
};

/** Why an element got no fix, in plain words. The note is the agent's, so it is shown as its words. */
function whyLeft({ reason, note }: Left): string {
  if (reason === 'question' && note) return `Tenji asks: ${note}`;
  if (reason === 'declined' && note) return `Tenji chose not to change it: ${note}`;
  if (reason === 'colour_line')
    return (
      (Object.hasOwn(COLOUR_LINE, note ?? '') ? COLOUR_LINE[note ?? ''] : undefined) ??
      'Tenji could not change this colour safely.'
    );
  if (reason === 'blocked') return 'The fix Tenji wrote broke its safety rules, so it was dropped.';
  if (reason === 'unmapped') return 'Tenji could not repeat the problem on a copy of the page.';
  if (reason === 'unsettled') return 'Tenji did not settle on a fix.';
  return 'Tenji did not make a fix for this one.';
}

function undecidedGroups(input: ReportInput): Report['undecided'] {
  const rules = new Map<string, Report['undecided'][number]>();
  for (const { pageUrl, ruleId, help, ...e } of input.undecided ?? []) {
    const g = rules.get(ruleId) ?? { ...undecidedOf(ruleId, help), elements: [] };
    rules.set(ruleId, g);
    const same = g.elements.find((x) => x.selector === e.selector && x.html === e.html);
    if (!same) g.elements.push({ ...e, pages: [pageUrl] });
    else if (!same.pages.includes(pageUrl)) same.pages.push(pageUrl);
  }
  return [...rules.values()];
}

function addColors(pairs: Report['groups'][number]['colors'], c: Colors | undefined) {
  if (!c || !HEX.test(c.text) || !HEX.test(c.background)) return;
  const same = pairs.find(
    (p) => p.text === c.text && p.background === c.background && p.needed === c.needed,
  );
  if (same) {
    same.count++;
    if ((c.haze ?? 0) > (same.haze ?? 0)) same.haze = c.haze ?? 0;
  } else pairs.push({ ...c, count: 1 });
}

/** Pages that show different things under one title (FR-45). The first heading tells them apart. */
function sharedTitles({ titles = [], headings = [] }: ReportInput): ReportInput['issues'] {
  const first = new Map(headings.map((p) => [p.pageUrl, p.headings[0]?.text]));
  return titles.flatMap(({ pageUrl, title }) => {
    const same = titles.filter((t) => t.title === title && first.get(t.pageUrl) !== undefined);
    if (!title || new Set(same.map((t) => first.get(t.pageUrl))).size < 2) return [];
    return [
      {
        pageUrl,
        ruleId: 'page-title-repeated',
        actionable: false,
        impact: 'moderate',
        selector: 'title',
        html: `<title>${title}</title>`,
        help: null,
        tags: ['wcag242'],
        crop: null,
      },
    ];
  });
}

export function buildReport(raw: ReportInput): Report {
  // Without a main part, everything on the page is outside it: one mistake, and one change (D-114).
  const noMain = new Set(
    raw.issues.flatMap((i) => (i.ruleId === 'landmark-one-main' ? [i.pageUrl] : [])),
  );
  const isOutside = (i: ReportInput['issues'][number]) =>
    i.ruleId === 'region' && noMain.has(i.pageUrl);
  const outside = raw.issues.filter(isOutside).length;
  const input = {
    ...raw,
    issues: [...raw.issues.filter((i) => !isOutside(i)), ...sharedTitles(raw)],
  };
  const groups = new Map<string, Report['groups'][number]>();
  const counted = new Set<string>();
  for (const i of input.issues) {
    const cause = causeOf(i.ruleId);
    const refs = (i.actionable ? FIXABLE[i.ruleId] : undefined) ?? refsOf(i.tags);
    let g = groups.get(cause);
    if (!g) {
      const plain = plainOf(cause);
      g = {
        rule: cause,
        title: plain?.title ?? i.help ?? i.ruleId,
        why: plain?.why ?? null,
        impact: i.impact,
        kind: i.tags.includes('best-practice') ? 'best-practice' : 'wcag',
        refs: [],
        fixable: i.actionable && Object.hasOwn(FIXABLE, i.ruleId),
        count: 0,
        instances: [],
        elements: [],
        colors: [],
        shades: [],
        todo: null,
      };
      groups.set(cause, g);
    }
    if (severity(i.impact) < severity(g.impact)) g.impact = i.impact;
    for (const ref of refs) if (!g.refs.includes(ref)) g.refs.push(ref);
    // One element can break several rules of one cause: it is still one element.
    const key = [cause, i.pageUrl, i.selector, i.html].join('\n');
    if (counted.has(key)) continue;
    counted.add(key);
    g.count++;
    const { pageUrl, selector, html, crop } = i;
    g.instances.push({ pageUrl, selector, html, crop, ...(i.view ? { view: i.view } : {}) });
    addColors(g.colors, i.colors);
  }
  const headings: Report['headings'] = (input.headings ?? []).map((p) => ({
    ...p,
    headings: p.headings.map((h, i) => {
      const before = p.headings[i - 1]; // the first heading may start at any level, as in axe
      return {
        ...h,
        skipped: before && h.level > before.level + 1 ? [before.level + 1, h.level - 1] : null,
      };
    }),
  }));
  for (const g of groups.values()) {
    g.elements = elementsOf(g.instances);
    g.colors.sort((a, b) => b.count - a.count || a.ratio - b.ratio);
    g.shades = shadesFor(g.colors, input.previews);
    g.todo = whatToDo(g, { headings, outside, siteUrl: input.siteUrl });
  }

  const byImpact = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const i of input.issues) {
    if (i.impact in byImpact) byImpact[i.impact as keyof typeof byImpact]++;
  }
  const failed = input.pages.filter((p) => p.error !== null);
  return {
    changes: changesOf(raw, (i) => buildReport(i).groups),
    groups: [...groups.values()].sort(
      (a, b) =>
        severity(a.impact) - severity(b.impact) || b.count - a.count || (a.rule < b.rule ? -1 : 1),
    ),
    totals: {
      issues: input.issues.length,
      byImpact,
      pagesScanned: input.pages.length - failed.length,
      pagesNotScanned: failed.length,
    },
    notScanned: failed.map((p) => ({
      url: p.url,
      reason: REASONS[p.error ?? ''] ?? 'The page could not be scanned.',
    })),
    coverage: coverageOf(
      (input.keyboard ?? []).length > 0,
      input.views === true,
      (input.headings ?? []).length > 0,
    ),
    headings,
    keyboard: pathsOf(input),
    previews: (input.previews ?? []).map((p) => ({
      rule: p.ruleId,
      pageUrl: p.pageUrl,
      title: p.title,
      rationale: p.rationale,
      before: p.before,
      after: p.after,
      announced:
        p.announcedBefore !== null && p.announcedAfter !== null
          ? { before: p.announcedBefore, after: p.announcedAfter }
          : null,
      verified: p.verified,
      crop: p.crop,
      ...colourOf(p.colour),
    })),
    fixes: fixesOf(input),
    questions: input.questions ?? [],
    unwritten: input.unwritten ?? [],
    left: (input.left ?? []).map((l) => ({
      rule: causeOf(l.ruleId),
      pageUrl: l.pageUrl,
      selector: l.selector,
      why: whyLeft(l),
    })),
    undecided: undecidedGroups(input),
    review: reviewOf(input),
  };
}
