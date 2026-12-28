// What the reviewer page's buttons do (D-053, D-058, D-061, D-064), shared by the local report
// server and the hosted app. They differ only in how they reach the repository: the operator's
// token locally, a GitHub App installation token when hosted.
import type { LlmClient } from '@beacon/agent';
import { DomainError, type BlobStore, type Clock } from '@beacon/core';
import type { Sql } from '@beacon/db';
import { checkout, type GitHubProvider } from '@beacon/exporter';
import type { ReviewDeps } from '@beacon/web';
import { answerQuestion, editAndApprove, exportRun, undoFix } from '@beacon/worker';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

type Link = { orgId: string; runId: string };

export function reviewActions(o: {
  sql: Sql;
  clock: Clock;
  blobs: BlobStore;
  /** The repository recorded for the run's site, or null when there is none. */
  repoFor: (link: Link) => Promise<GitHubProvider | null>;
  /**
   * The live model for answers, for the organisation that asks; made on first use, so the server
   * starts without a model key.
   */
  model: (orgId: string) => LlmClient;
}): Pick<ReviewDeps, 'exportRun' | 'undoFix' | 'editFix' | 'answerQuestion'> {
  const { sql, clock, blobs } = o;
  const ids = { uuid: randomUUID };
  const need = async (link: Link) => {
    const git = await o.repoFor(link);
    if (!git) throw new Error('no repository is recorded for this run');
    return git;
  };
  /** Runs fn with a browser; a stale proposal is an answer, not an error. */
  const withBrowser = async <T>(
    fn: (browser: Awaited<ReturnType<typeof chromium.launch>>) => Promise<T>,
  ) => {
    // The verifier serves the checkout from memory and aborts every other request: no proxy needed.
    const browser = await chromium.launch();
    try {
      return await fn(browser);
    } finally {
      await browser.close();
    }
  };
  const staleIsAnAnswer = (e: unknown): { status: string } => {
    if (e instanceof DomainError && e.code === 'STALE_PROPOSAL') return { status: 'stale' };
    throw e;
  };

  return {
    async exportRun(link) {
      const git = await o.repoFor(link);
      if (!git) return { status: 'nothing_to_export' };
      return withBrowser((browser) =>
        exportRun({ sql, browser, git, checkout: (sha) => checkout(git, sha), clock }, link),
      );
    },
    async undoFix(link, proposalId, userId) {
      const git = await o.repoFor(link);
      if (!git) return { status: 'not_applied' };
      return undoFix({ sql, git, clock }, { orgId: link.orgId, proposalId, userId });
    },
    async editFix(link, edit) {
      const git = await need(link);
      return withBrowser((browser) =>
        editAndApprove(
          { sql, browser, checkout: (sha) => checkout(git, sha), clock, ids, blobs },
          {
            orgId: link.orgId,
            proposalId: edit.proposalId,
            userId: edit.userId,
            key: edit.key,
            expectedVersion: edit.expectedVersion,
            // The page offers only fixes made of one set_attr op (D-061), or one colour (D-100).
            edits: [{ index: 0, value: edit.value }],
          },
        ),
      ).catch(staleIsAnAnswer);
    },
    async answerQuestion(link, a) {
      const git = await need(link);
      return withBrowser((browser) =>
        answerQuestion(
          {
            sql,
            browser,
            llm: o.model(link.orgId),
            checkout: (sha) => checkout(git, sha),
            clock,
            ids,
            blobs,
          },
          { orgId: link.orgId, ...a },
        ),
      ).catch(staleIsAnAnswer);
    },
  };
}
