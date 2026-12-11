// Answering an agent question (addendum 1.3, D-064): the reviewer's answer goes back to the fixer
// with the same finding and page, and whatever it proposes next (a fix, another question, a
// decline) follows the question as the next attempt. The question is only marked answered together
// with that next attempt, so a failed run leaves it waiting.
import type { FixerLimits, LlmClient } from '@beacon/agent';
import { DomainError, type BlobStore, type Clock, type IdGen, type Status } from '@beacon/core';
import { agentPaused, answerProposal, asApp, loadAnswerable, type Sql } from '@beacon/db';
import type { Finding } from '@beacon/scanner';
import type { SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { runFixJob, sha } from './fix-job.ts';

export type AnswerResult =
  | { status: 'reproposed'; nextId: string; next: Status }
  /** The fixer produced nothing to review (a model error, a refused patch); the question waits. */
  | { status: 'no_proposal' }
  | { status: 'paused' };

export async function answerQuestion(
  deps: {
    sql: Sql;
    browser: Browser;
    llm: LlmClient;
    /** The files of a commit; nothing in them is ever run (D-008). */
    checkout: (sha: string) => Promise<SiteFiles>;
    clock: Clock;
    ids: IdGen;
    limits?: FixerLimits;
    blobs?: BlobStore;
  },
  input: {
    orgId: string;
    proposalId: string;
    userId: string;
    key: string;
    expectedVersion: number;
    answer: string;
  },
): Promise<AnswerResult> {
  const { orgId, proposalId } = input;
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  const stored = await app((tx) => loadAnswerable(tx, proposalId));
  if (!stored) throw new DomainError('NOT_FOUND', `no proposal ${proposalId}`);
  const { proposal: p } = stored;
  const store = (next: Parameters<typeof answerProposal>[1]['next']) =>
    app((tx) =>
      answerProposal(tx, {
        orgId,
        proposalId,
        userId: input.userId,
        input: {
          action: 'answer',
          key: input.key,
          expectedVersion: input.expectedVersion,
          answer: input.answer,
        },
        at: deps.clock.now().toISOString(),
        next,
      }),
    );

  // Not waiting for an answer: a retry replays its stored attempt, anything else is refused by
  // decide(). Either way no model runs.
  if (stored.status !== 'awaiting_input' || p.kind !== 'needs_input') {
    const { nextId } = await store(null);
    const [next] = await app(
      (tx) => tx<{ status: Status }[]>`select status from proposals where id = ${nextId}`,
    );
    if (!next) throw new DomainError('NOT_FOUND', `no proposal ${nextId}`);
    return { status: 'reproposed', nextId, next: next.status };
  }
  // FR-28: a paused org runs no agent work.
  if (await app((tx) => agentPaused(tx))) return { status: 'paused' };

  // The new attempt works on the file the question was asked about, unchanged since (addendum 1.2).
  const files = await deps.checkout(p.base.commit_sha);
  const source = files[p.target.file];
  if (typeof source !== 'string' || sha(source) !== p.base.content_hash)
    throw new DomainError(
      'STALE_PROPOSAL',
      `${p.target.file} changed since the question was asked`,
    );

  const result = await runFixJob(deps, {
    runId: p.run_id,
    site: { files, commitSha: p.base.commit_sha, url: stored.siteUrl },
    page: stored.page,
    finding: stored.finding as Finding, // stored from the scanner's own Finding (D-038)
    answered: { question: p.question.text, answer: input.answer },
  });
  if (result.kind !== 'proposal') return { status: 'no_proposal' };

  const { nextId } = await store({
    proposal: result.proposal,
    status: result.status,
    ...(result.announced ? { announced: result.announced } : {}),
    ...(result.fixer.kind === 'patch' ? { ops: result.fixer.ops } : {}),
  });
  return { status: 'reproposed', nextId, next: result.status };
}
