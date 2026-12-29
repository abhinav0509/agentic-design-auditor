// The reviewer page (FR-11, FR-14, D-055), framework-free like the report route:
//   GET  /review/<token>[?done=<code>]        the report with Approve, Reject and Open pull request
//   POST /review/<token>/approve/<proposal>   approve as the operator (decideProposal, D-051)
//   POST /review/<token>/reject/<proposal>    reject as the operator
//   POST /review/<token>/export               one verified PR with the approved fixes (exportRun, D-053)
//   POST /review/<token>/edit/<proposal>      value=<new value>: edit then approve (editFix, FR-24, D-061)
//   POST /review/<token>/answer/<proposal>    answer=<text> or choice=<option>: answer a question (D-064)
// Only a reviewer token (can_review) opens it. A POST must come from this page's own origin (CSRF),
// and every action answers with a 303 back to the page, which then shows the outcome.
import type { BlobStore, Clock } from '@beacon/core';
import { asApp, decideProposal, ensureOperator, resolveReviewLink, type Sql } from '@beacon/db';
import { notFound, PRIVATE, reportPage, type WebResponse } from './report-route.ts';

export type ReviewDeps = {
  sql: Sql;
  blobs: BlobStore;
  clock: Clock;
  /** Who decides on this computer's reviewer page (the CLI operator). Unused when signedInOnly. */
  operatorEmail?: string;
  /**
   * The hosted app: the link opens only for a signed-in member of its organisation, and every
   * decision is theirs. The server passes the session as the request's actor.
   */
  signedInOnly?: true;
  exportRun: (link: {
    orgId: string;
    runId: string;
  }) => Promise<{ status: string; pr?: { number: number; url: string } }>;
  /** Undo a fix in a pull request (FR-15, D-058): a revert commit before merge, a revert PR after. */
  undoFix: (
    link: { orgId: string; runId: string },
    proposalId: string,
    userId: string,
  ) => Promise<{ status: string }>;
  /**
   * Edit then approve (FR-24, D-061): re-runs the guard, verifier and risk on the edited value.
   * Answers approved, blocked, not_a_colour, failed_verification or stale.
   */
  editFix: (
    link: { orgId: string; runId: string },
    edit: {
      proposalId: string;
      userId: string;
      value: string;
      expectedVersion: number;
      key: string;
    },
  ) => Promise<{ status: string }>;
  /**
   * Answer an agent question (addendum 1.3, D-064): the fixer runs again with the answer. Answers
   * reproposed (with the next attempt's status), no_proposal, paused or stale.
   */
  answerQuestion: (
    link: { orgId: string; runId: string },
    answer: {
      proposalId: string;
      userId: string;
      answer: string;
      expectedVersion: number;
      key: string;
    },
  ) => Promise<{ status: string; next?: string }>;
};

/** A reviewer's edited value: present, and no longer than a sane attribute value. */
const MAX_EDIT = 1000;
/** A reviewer's answer to a question: a sentence or two. */
const MAX_ANSWER = 500;
/** Why a fix was rejected: as long as an answer. */
const MAX_REASON = 500;

const TOKEN = '[A-Za-z0-9_-]{32,128}';
const PAGE = new RegExp(`^/review/(${TOKEN})$`);
const ACTION = new RegExp(
  `^/review/(${TOKEN})/(?:(approve|reject|undo|edit|answer)/([0-9a-f-]{36})|(export)|(approve-all))$`,
);

/** The only notices the page shows; a code outside this list shows nothing. */
const NOTICES: Record<string, string> = {
  approved: 'Fix approved. Open a pull request when you are ready.',
  approved_low:
    'Low-risk fixes approved. Medium and high risk fixes need approving one by one before the pull request.',
  rejected: 'Fix rejected. It will not be exported.',
  exported: 'Pull request opened. Each fix below links to it.',
  not_exported: 'No pull request was opened: nothing approved was ready to export.',
  conflict: 'That fix was already decided, so nothing changed.',
  undone: 'Fix undone. The pull request no longer contains it, or a revert pull request is open.',
  undo_failed: 'That fix could not be undone: it is no longer in the code as Tenji made it.',
  edited: 'Your edit passed the checks again and is approved.',
  edit_blocked:
    'Your edit was not approved: it changes more than a value may, so the fix is unchanged.',
  edit_not_a_colour:
    'Your colour was not approved: type # and six numbers or letters from a to f, such as #a05d33. The fix is unchanged.',
  edit_failed:
    'Your edit was not approved: the problem was still there when it was checked, so the fix is unchanged.',
  stale: 'That fix is out of date: the file changed since it was made, so nothing changed.',
  answered: 'Tenji used your answer and proposed a fix. It is waiting for approval below.',
  asked_again: 'Tenji used your answer and has another question.',
  answer_no_fix:
    'Tenji used your answer but has no fix that passes its checks, so there is nothing to approve.',
  answer_failed: 'Tenji could not try again just now. The question is still open.',
  paused:
    'Agent work is paused for this organisation, so nothing was exported. Resume it to export.',
};

const redirect = (token: string, done: string): WebResponse => ({
  status: 303,
  headers: { ...PRIVATE, location: `/review/${token}?done=${done}` },
  body: '',
});
const badRequest: WebResponse = {
  status: 400,
  headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
  body: 'The value is missing or too long.',
};
const forbidden: WebResponse = {
  status: 403,
  headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
  body: 'This action must come from the reviewer page.',
};

export async function handleReviewRequest(
  deps: ReviewDeps,
  req: {
    method: string;
    path: string;
    origin: string | null;
    host: string;
    body?: string;
    actor?: { userId: string; orgId: string } | null;
  },
): Promise<WebResponse> {
  const [pathname = '', query = ''] = req.path.split('?');
  const now = deps.clock.now();
  // Hosted: a link for another organisation, or no session, is the same 404 as no link at all.
  const allowed = (link: { orgId: string }) =>
    !deps.signedInOnly || req.actor?.orgId === link.orgId;

  if (req.method === 'GET') {
    const token = PAGE.exec(pathname)?.[1];
    if (token === undefined) return notFound();
    const link = await resolveReviewLink(deps.sql, token, now);
    if (!link || !allowed(link)) return notFound();
    const done = new URLSearchParams(query).get('done') ?? '';
    const notice = Object.hasOwn(NOTICES, done) ? NOTICES[done] : undefined;
    return reportPage(deps.sql, link, token, now, {
      actionBase: `/review/${token}`,
      ...(notice ? { notice } : {}),
    });
  }

  if (req.method !== 'POST') return notFound();
  const m = ACTION.exec(pathname);
  const token = m?.[1];
  if (!m || token === undefined) return notFound();
  const link = await resolveReviewLink(deps.sql, token, now);
  if (!link || !allowed(link)) return notFound();
  // CSRF: the form must have been posted by this page, from this origin.
  if (req.origin !== `http://${req.host}` && req.origin !== `https://${req.host}`) return forbidden;

  if (m[4] === 'export') {
    const result = await deps.exportRun(link);
    const done =
      result.status === 'pr_open'
        ? 'exported'
        : result.status === 'paused'
          ? 'paused'
          : 'not_exported';
    return redirect(token, done);
  }
  const operator =
    deps.signedInOnly && req.actor
      ? req.actor.userId
      : await ensureOperator(deps.sql, { orgId: link.orgId, email: deps.operatorEmail ?? '' });
  if (m[5] === 'approve-all') {
    // FR-12: bulk approval covers low-risk fixes only, re-checked here, not taken from the page.
    await asApp(deps.sql, link.orgId, async (tx) => {
      const waiting = await tx<{ id: string; version: number }[]>`
        select id, version from proposals
        where run_id = ${link.runId} and status = 'pending' and kind = 'patch' and risk_level = 'low'
        order by id`;
      for (const p of waiting)
        await decideProposal(tx, {
          orgId: link.orgId,
          proposalId: p.id,
          userId: operator,
          input: {
            action: 'approve',
            key: `review-approve-v${String(p.version)}`,
            expectedVersion: p.version,
          },
          at: now.toISOString(),
        });
    });
    return redirect(token, 'approved_low');
  }
  if (m[2] === 'edit') {
    const value = new URLSearchParams(req.body ?? '').get('value');
    if (value === null || value === '' || value.length > MAX_EDIT) return badRequest;
    const proposalId = m[3] ?? '';
    const [p] = await asApp(
      deps.sql,
      link.orgId,
      (tx) => tx<{ status: string; version: number }[]>`
        select status, version from proposals where id = ${proposalId} and run_id = ${link.runId}`,
    );
    if (p?.status !== 'pending') return redirect(token, 'conflict');
    const r = await deps.editFix(link, {
      proposalId,
      userId: operator,
      value,
      expectedVersion: p.version,
      // One key per proposal version: a double-submitted form replays instead of failing.
      key: `review-edit-v${String(p.version)}`,
    });
    const done: Record<string, string> = {
      approved: 'edited',
      blocked: 'edit_blocked',
      not_a_colour: 'edit_not_a_colour',
      failed_verification: 'edit_failed',
      stale: 'stale',
    };
    return redirect(token, done[r.status] ?? 'conflict');
  }
  if (m[2] === 'answer') {
    const form = new URLSearchParams(req.body ?? '');
    // What the reviewer typed wins; otherwise the option they picked.
    const answer = (form.get('answer') ?? '').trim() || (form.get('choice') ?? '').trim();
    if (answer === '' || answer.length > MAX_ANSWER) return badRequest;
    const proposalId = m[3] ?? '';
    const [p] = await asApp(
      deps.sql,
      link.orgId,
      (tx) => tx<{ status: string; version: number }[]>`
        select status, version from proposals where id = ${proposalId} and run_id = ${link.runId}`,
    );
    if (p?.status !== 'awaiting_input') return redirect(token, 'conflict');
    const r = await deps.answerQuestion(link, {
      proposalId,
      userId: operator,
      answer,
      expectedVersion: p.version,
      // One key per proposal version: a double-submitted form replays instead of failing.
      key: `review-answer-v${String(p.version)}`,
    });
    const done =
      r.status !== 'reproposed'
        ? ({ no_proposal: 'answer_failed', paused: 'paused', stale: 'stale' }[r.status] ??
          'conflict')
        : r.next === 'pending'
          ? 'answered'
          : r.next === 'awaiting_input'
            ? 'asked_again'
            : 'answer_no_fix';
    return redirect(token, done);
  }
  if (m[2] === 'undo') {
    const r = await deps.undoFix(link, m[3] ?? '', operator);
    const done =
      r.status === 'reverted_on_branch' || r.status === 'revert_pr_open'
        ? 'undone'
        : r.status === 'paused'
          ? 'paused'
          : 'undo_failed';
    return redirect(token, done);
  }
  const action = m[2] === 'approve' ? 'approve' : 'reject';
  const reason = (new URLSearchParams(req.body ?? '').get('reason') ?? '').trim();
  if (action === 'reject' && reason.length > MAX_REASON) return badRequest;
  const proposalId = m[3] ?? '';
  const decided = await asApp(deps.sql, link.orgId, async (tx) => {
    const [p] = await tx<{ status: string; version: number }[]>`
      select status, version from proposals where id = ${proposalId} and run_id = ${link.runId}`;
    if (p?.status !== 'pending') return false;
    await decideProposal(tx, {
      orgId: link.orgId,
      proposalId,
      userId: operator,
      // One key per proposal version: a double-submitted form replays instead of failing.
      input: {
        action,
        key: `review-${action}-v${String(p.version)}`,
        expectedVersion: p.version,
        ...(action === 'reject' && reason ? { reason } : {}),
      },
      at: now.toISOString(),
    });
    return true;
  });
  return redirect(token, decided ? (action === 'approve' ? 'approved' : 'rejected') : 'conflict');
}
