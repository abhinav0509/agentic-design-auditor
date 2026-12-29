// The reviewer page (FR-11, FR-14, D-055): a reviewer link shows the report with controls; its forms
// approve, reject and export through the same code as the CLI. A share link cannot reach it, and a
// cross-site form post is refused.
import { makeProposal } from '@beacon/core/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, createReportLink, saveProposal } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleReviewRequest, type ReviewDeps } from './review-route.ts';

const ORG = '00000000-0000-4000-8000-0000000000d5';
const REVIEW = 'Reviewreviewreviewreviewreviewreviewreview1';
const SHARE = 'Shareshareshareshareshareshareshareshare123';
const NOW = new Date('2026-10-30T09:00:00Z'); // before the example proposal expires
const HOST = '127.0.0.1:4180';
const ORIGIN = `http://${HOST}`;
let db: TestDb;
let runId: string;
const exported: string[] = [];
const undone: string[] = [];
let deps: ReviewDeps;

beforeAll(async () => {
  db = await createTestDb('review_route');
  const seed = await seedOrg(db.sql, ORG);
  runId = seed['run'] ?? '';
  const [finding] = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
    values (${ORG}, ${runId}, ${seed['page'] ?? ''}, 'fp-review', 'image-alt', 'critical', 'img', '<img>')
    returning id`;
  await asApp(db.sql, ORG, async (tx) => {
    for (const [i, id] of [
      '00000000-0000-4000-8000-000000000b01',
      '00000000-0000-4000-8000-000000000b02',
    ].entries()) {
      const [f] =
        i === 0
          ? [finding]
          : await tx<{ id: string }[]>`
        insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
        values (${ORG}, ${runId}, ${seed['page'] ?? ''}, 'fp-review-2', 'image-alt', 'critical', 'img.b', '<img>') returning id`;
      await saveProposal(tx, {
        orgId: ORG,
        findingId: f?.id ?? '',
        proposal: makeProposal({ proposal_id: id, run_id: runId, title: `Fix ${String(i + 1)}` }),
        status: 'pending',
      });
    }
    await createReportLink(tx, {
      orgId: ORG,
      runId,
      token: REVIEW,
      expiresAt: new Date('2026-11-29T00:00:00Z'),
      canReview: true,
    });
    await createReportLink(tx, {
      orgId: ORG,
      runId,
      token: SHARE,
      expiresAt: new Date('2026-11-29T00:00:00Z'),
    });
  });
  deps = {
    editFix: () => Promise.resolve({ status: 'approved' }),
    answerQuestion: () => Promise.resolve({ status: 'reproposed', next: 'pending' }),
    undoFix: (link, proposalId) => {
      undone.push(proposalId);
      return Promise.resolve({ status: 'reverted_on_branch' });
    },
    sql: db.sql,
    blobs: new InMemoryBlobStore(),
    clock: { now: () => NOW },
    operatorEmail: 'operator@beacon.test',
    exportRun: (link) => {
      exported.push(link.runId);
      return Promise.resolve({
        status: 'pr_open',
        pr: { number: 9, url: 'https://github.com/jo/shop/pull/9' },
      });
    },
  };
});
afterAll(async () => {
  await db.drop();
});

const get = (path: string) =>
  handleReviewRequest(deps, { method: 'GET', path, origin: null, host: HOST });
const post = (path: string, origin: string | null = ORIGIN, body = '') =>
  handleReviewRequest(deps, { method: 'POST', path, origin, host: HOST, body });
const statusOf = async (id: string) =>
  (await db.sql`select status from proposals where id = ${id}`)[0]?.['status'] as string;

describe('handleReviewRequest', () => {
  it('FR-11: a reviewer link shows the report with controls and a CSP that lets its forms post only to itself', async () => {
    const res = await get(`/review/${REVIEW}`);

    expect(res.status).toBe(200);
    expect(String(res.body)).toContain(
      `action="/review/${REVIEW}/approve/00000000-0000-4000-8000-000000000b01"`,
    );
    expect(res.headers['content-security-policy']).toContain("form-action 'self'");
    expect(res.headers['content-security-policy']).not.toContain('script-src');
    // same-origin, not no-referrer: under no-referrer browsers send Origin: null on the form posts.
    expect(res.headers['referrer-policy']).toBe('same-origin');
  });

  it('FR-11: a share link cannot open the reviewer page', async () => {
    expect((await get(`/review/${SHARE}`)).status).toBe(404);
    expect(
      (await post(`/review/${SHARE}/approve/00000000-0000-4000-8000-000000000b01`)).status,
    ).toBe(404);
  });

  it('FR-11: Approve and Reject decide as the operator and come back to the page with what happened', async () => {
    const approve = await post(`/review/${REVIEW}/approve/00000000-0000-4000-8000-000000000b01`);
    const reject = await post(`/review/${REVIEW}/reject/00000000-0000-4000-8000-000000000b02`);

    expect(approve).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=approved` },
    });
    expect(reject).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=rejected` },
    });
    expect(await statusOf('00000000-0000-4000-8000-000000000b01')).toBe('approved');
    expect(await statusOf('00000000-0000-4000-8000-000000000b02')).toBe('rejected');
    expect(String((await get(`/review/${REVIEW}?done=approved`)).body)).toContain('role="status"');
  });

  it('FR-12: bulk approve approves only low-risk waiting fixes; medium and high risk wait for one-by-one approval', async () => {
    const low = '00000000-0000-4000-8000-000000000b03';
    const medium = '00000000-0000-4000-8000-000000000b04';
    for (const [id, level, fp] of [
      [low, 'low', 'fp-review-3'],
      [medium, 'medium', 'fp-review-4'],
    ] as const) {
      const [finding] = await db.sql<{ id: string }[]>`
        insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
        select ${ORG}, ${runId}, page_id, ${fp}, 'image-alt', 'critical', ${`img.${fp}`}, '<img>'
        from findings where run_id = ${runId} limit 1 returning id`;
      await asApp(db.sql, ORG, (tx) =>
        saveProposal(tx, {
          orgId: ORG,
          findingId: finding?.id ?? '',
          proposal: makeProposal({
            proposal_id: id,
            run_id: runId,
            title: `Fix ${level}`,
            risk: { level, reasons: [], reversible: true },
          }),
          status: 'pending',
        }),
      );
    }

    const res = await post(`/review/${REVIEW}/approve-all`);

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=approved_low` },
    });
    expect(await statusOf(low)).toBe('approved');
    expect(await statusOf(medium)).toBe('pending');
    expect(String((await get(`/review/${REVIEW}?done=approved_low`)).body)).toContain(
      'Low-risk fixes approved',
    );
  });

  it('FR-14: Open pull request exports the run and comes back with the outcome', async () => {
    const res = await post(`/review/${REVIEW}/export`);

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=exported` },
    });
    expect(exported).toEqual([runId]);
  });

  it('FR-28: an export refused because agent work is paused says so', async () => {
    const paused = { ...deps, exportRun: () => Promise.resolve({ status: 'paused' }) };

    const res = await handleReviewRequest(paused, {
      method: 'POST',
      path: `/review/${REVIEW}/export`,
      origin: ORIGIN,
      host: HOST,
    });

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=paused` },
    });
    expect(String((await get(`/review/${REVIEW}?done=paused`)).body)).toContain(
      'Agent work is paused',
    );
  });

  it('FR-15: Undo reverts the fix through the injected undo and says so', async () => {
    const id = '00000000-0000-4000-8000-000000000b01';

    const res = await post(`/review/${REVIEW}/undo/${id}`);

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=undone` },
    });
    expect(undone).toEqual([id]);
    expect(String((await get(`/review/${REVIEW}?done=undone`)).body)).toContain('Fix undone');
  });

  it('FR-11: a form post from another site, or with no origin, is refused and changes nothing', async () => {
    const id = '00000000-0000-4000-8000-000000000b01';
    expect((await post(`/review/${REVIEW}/reject/${id}`, 'https://evil.test')).status).toBe(403);
    expect((await post(`/review/${REVIEW}/reject/${id}`, null)).status).toBe(403);
    expect(await statusOf(id)).toBe('approved');
  });

  it('FR-11: unknown paths, unknown actions and an unknown notice code are a 404 or ignored', async () => {
    expect((await post(`/review/${REVIEW}/delete/x`)).status).toBe(404);
    expect((await get(`/review/${REVIEW}/../r/${SHARE}`)).status).toBe(404);
    expect(String((await get(`/review/${REVIEW}?done=<script>`)).body)).not.toContain('<script>');
  });
});

describe('handleReviewRequest: edit then approve', () => {
  // A pending fix of its own: the fixes above are approved, rejected or undone by earlier tests.
  const id = '00000000-0000-4000-8000-000000000b10';
  beforeAll(async () => {
    const [page] = await db.sql<{ id: string }[]>`select page_id as id from findings limit 1`;
    await asApp(db.sql, ORG, async (tx) => {
      const [f] = await tx<{ id: string }[]>`
        insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
        values (${ORG}, ${runId}, ${page?.id ?? ''}, 'fp-review-edit', 'image-alt', 'critical', 'img.e', '<img>')
        returning id`;
      await saveProposal(tx, {
        orgId: ORG,
        findingId: f?.id ?? '',
        proposal: makeProposal({ proposal_id: id, run_id: runId, title: 'Fix to edit' }),
        status: 'pending',
      });
    });
  });
  const withEdit = (status: string, seen: unknown[] = []) => {
    deps = {
      ...deps,
      editFix: (link, edit) => {
        seen.push({ runId: link.runId, ...edit });
        return Promise.resolve({ status });
      },
    };
    return seen;
  };

  it('FR-24: Save and approve sends the edited value through the injected edit and says what happened', async () => {
    const seen = withEdit('approved');

    const res = await post(`/review/${REVIEW}/edit/${id}`, ORIGIN, 'value=A+potter+%26+wheel');

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=edited` },
    });
    expect(seen).toMatchObject([{ proposalId: id, value: 'A potter & wheel', expectedVersion: 1 }]);
    expect(String((await get(`/review/${REVIEW}?done=edited`)).body)).toContain(
      'Your edit passed the checks again and is approved.',
    );
  });

  it.each([
    ['blocked', 'edit_blocked'],
    ['not_a_colour', 'edit_not_a_colour'],
    ['failed_verification', 'edit_failed'],
    ['stale', 'stale'],
  ])('FR-24: an edit that comes back %s is reported, not approved', async (status, done) => {
    withEdit(status);

    const res = await post(`/review/${REVIEW}/edit/${id}`, ORIGIN, 'value=x');

    expect(res).toMatchObject({ headers: { location: `/review/${REVIEW}?done=${done}` } });
  });

  it('FR-24: an edit with no value, or a value over 1000 characters, is refused', async () => {
    const seen = withEdit('approved');

    expect((await post(`/review/${REVIEW}/edit/${id}`, ORIGIN, '')).status).toBe(400);
    expect(
      (await post(`/review/${REVIEW}/edit/${id}`, ORIGIN, `value=${'a'.repeat(1001)}`)).status,
    ).toBe(400);
    expect(seen).toEqual([]);
  });
});

describe('handleReviewRequest: answer a question (D-064)', () => {
  const id = '00000000-0000-4000-8000-000000000b20';
  const QUESTION = { text: 'What is the person <doing>?', options: ['Throwing a pot', 'Glazing'] };
  beforeAll(async () => {
    const [page] = await db.sql<{ id: string }[]>`select page_id as id from findings limit 1`;
    await asApp(db.sql, ORG, async (tx) => {
      const [f] = await tx<{ id: string }[]>`
        insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
        values (${ORG}, ${runId}, ${page?.id ?? ''}, 'fp-review-ask', 'image-alt', 'critical', 'img.q', '<img>')
        returning id`;
      await saveProposal(tx, {
        orgId: ORG,
        findingId: f?.id ?? '',
        proposal: makeProposal({
          proposal_id: id,
          run_id: runId,
          title: 'Ask about the photo',
          kind: 'needs_input',
          change: null,
          risk: null,
          verification: null,
          question: QUESTION,
        }),
        status: 'awaiting_input',
      });
    });
  });
  const withAnswer = (result: { status: string; next?: string }, seen: unknown[] = []) => {
    deps = {
      ...deps,
      answerQuestion: (link, a) => {
        seen.push({ runId: link.runId, ...a });
        return Promise.resolve(result);
      },
    };
    return seen;
  };

  it('FR-09: the reviewer page shows the question with its options and a form to answer it', async () => {
    const body = String((await get(`/review/${REVIEW}`)).body);

    expect(body).toContain(`action="/review/${REVIEW}/answer/${id}"`);
    expect(body).toContain('What is the person &lt;doing&gt;?');
    expect(body).toContain('value="Throwing a pot"');
  });

  it('FR-09: an answer goes through the injected answer step, and the page says a fix is waiting', async () => {
    const seen = withAnswer({ status: 'reproposed', next: 'pending' });

    const res = await post(`/review/${REVIEW}/answer/${id}`, ORIGIN, 'answer=Shaping+a+bowl');

    expect(res).toMatchObject({
      status: 303,
      headers: { location: `/review/${REVIEW}?done=answered` },
    });
    expect(seen).toMatchObject([
      { runId, proposalId: id, answer: 'Shaping a bowl', expectedVersion: 1 },
    ]);
    expect(String((await get(`/review/${REVIEW}?done=answered`)).body)).toContain(
      'Tenji used your answer and proposed a fix.',
    );
  });

  it('a chosen option is the answer when nothing is typed', async () => {
    const seen = withAnswer({ status: 'reproposed', next: 'pending' });

    await post(`/review/${REVIEW}/answer/${id}`, ORIGIN, 'choice=Throwing+a+pot&answer=');

    expect(seen).toMatchObject([{ answer: 'Throwing a pot' }]);
  });

  it.each([
    [{ status: 'reproposed', next: 'awaiting_input' }, 'asked_again'],
    [{ status: 'reproposed', next: 'declined' }, 'answer_no_fix'],
    [{ status: 'reproposed', next: 'failed_verification' }, 'answer_no_fix'],
    [{ status: 'no_proposal' }, 'answer_failed'],
    [{ status: 'paused' }, 'paused'],
    [{ status: 'stale' }, 'stale'],
  ])('an answer that comes back %o is reported as it is', async (result, done) => {
    withAnswer(result);

    const res = await post(`/review/${REVIEW}/answer/${id}`, ORIGIN, 'answer=x');

    expect(res).toMatchObject({ headers: { location: `/review/${REVIEW}?done=${done}` } });
  });

  it('an empty answer, or one over 500 characters, is refused', async () => {
    const seen = withAnswer({ status: 'reproposed', next: 'pending' });

    expect((await post(`/review/${REVIEW}/answer/${id}`, ORIGIN, 'answer=+')).status).toBe(400);
    expect(
      (await post(`/review/${REVIEW}/answer/${id}`, ORIGIN, `answer=${'a'.repeat(501)}`)).status,
    ).toBe(400);
    expect(seen).toEqual([]);
  });

  it('an answer to something that is not a waiting question changes nothing', async () => {
    const seen = withAnswer({ status: 'reproposed', next: 'pending' });

    const res = await post(
      `/review/${REVIEW}/answer/00000000-0000-4000-8000-000000000b10`,
      ORIGIN,
      'answer=x',
    );

    expect(res).toMatchObject({ headers: { location: `/review/${REVIEW}?done=conflict` } });
    expect(seen).toEqual([]);
  });

  describe('in the hosted app', () => {
    const SIGNED = '00000000-0000-4000-8000-000000000b02';
    const hosted = (actor: { userId: string; orgId: string } | null, method = 'GET', path = '') =>
      handleReviewRequest(
        { ...deps, signedInOnly: true },
        { method, path: `/review/${REVIEW}${path}`, origin: ORIGIN, host: HOST, actor },
      );

    it('FR-01: a reviewer link opens only for a signed-in member of its organisation', async () => {
      const [user] = await db.sql<{ id: string }[]>`
        select user_id as id from memberships where org_id = ${ORG} limit 1`;
      const member = { userId: user?.id ?? '', orgId: ORG };

      expect((await hosted(null)).status).toBe(404);
      const stranger = { userId: member.userId, orgId: '00000000-0000-4000-8000-0000000000ff' };
      expect((await hosted(stranger)).status).toBe(404);
      expect((await hosted(stranger, 'POST', `/approve/${SIGNED}`)).status).toBe(404);
      expect((await hosted(member)).status).toBe(200);
    });

    it('FR-11: a decision in the hosted app is recorded as the signed-in person', async () => {
      const FRESH = '00000000-0000-4000-8000-000000000bf1';
      const [user] = await db.sql<{ id: string }[]>`
        select m.user_id as id from memberships m join users u on u.id = m.user_id
        where m.org_id = ${ORG} and u.email <> 'operator@beacon.test' limit 1`;
      const member = { userId: user?.id ?? '', orgId: ORG };
      await asApp(db.sql, ORG, async (tx) => {
        const [page] = await tx<{ id: string }[]>`select id from pages where run_id = ${runId}`;
        const [f] = await tx<{ id: string }[]>`
          insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
          values (${ORG}, ${runId}, ${page?.id ?? ''}, 'fp-review-hosted', 'image-alt', 'critical', 'img.hosted', '<img>')
          returning id`;
        await saveProposal(tx, {
          orgId: ORG,
          findingId: f?.id ?? '',
          proposal: makeProposal({ proposal_id: FRESH, run_id: runId, title: 'Fix 3' }),
          status: 'pending',
        });
      });

      const res = await hosted(member, 'POST', `/approve/${FRESH}`);

      expect(res.headers['location']).toContain('done=approved');
      const decided = await db.sql<{ user_id: string }[]>`
        select user_id from decisions where proposal_id = ${FRESH}`;
      expect(decided).toEqual([{ user_id: member.userId }]);
    });
  });
});

describe('handleReviewRequest: why a fix was rejected', () => {
  const add = async (n: number): Promise<string> => {
    const id = `00000000-0000-4000-8000-000000000c0${String(n)}`;
    const [page] = await db.sql<{ id: string }[]>`select page_id as id from findings limit 1`;
    await asApp(db.sql, ORG, async (tx) => {
      const [f] = await tx<{ id: string }[]>`
        insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
        values (${ORG}, ${runId}, ${page?.id ?? ''}, ${`fp-why-${String(n)}`}, 'image-alt', 'critical', 'img', '<img>')
        returning id`;
      await saveProposal(tx, {
        orgId: ORG,
        findingId: f?.id ?? '',
        proposal: makeProposal({ proposal_id: id, run_id: runId }),
        status: 'pending',
      });
    });
    return id;
  };
  const reasonOf = async (id: string) =>
    (
      await db.sql<
        { reason: string | null }[]
      >`select reason from decisions where proposal_id = ${id}`
    )[0]?.reason;

  it('FR-11: keeps the reason typed next to Reject, and leaves it out when it is blank', async () => {
    const [why, blank] = [await add(1), await add(2)];
    await post(`/review/${REVIEW}/reject/${why}`, ORIGIN, 'reason=+The+photo+%26+text+differ+');
    await post(`/review/${REVIEW}/reject/${blank}`, ORIGIN, 'reason=+++');
    expect(await reasonOf(why)).toBe('The photo & text differ');
    expect(await reasonOf(blank)).toBeNull();
    expect(await statusOf(blank)).toBe('rejected');
  });

  it('FR-11: a reason longer than the box allows is refused, and nothing is decided', async () => {
    const id = await add(3);
    const res = await post(`/review/${REVIEW}/reject/${id}`, ORIGIN, `reason=${'a'.repeat(501)}`);
    expect(res.status).toBe(400);
    expect(await statusOf(id)).toBe('pending');
  });

  it('FR-11: a reason sent with Approve is not kept as one', async () => {
    const id = await add(4);
    await post(`/review/${REVIEW}/approve/${id}`, ORIGIN, 'reason=x');
    expect(await statusOf(id)).toBe('approved');
    expect(await reasonOf(id)).toBeNull();
  });
});
