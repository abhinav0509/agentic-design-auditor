// The hosted app's HTTP server (M2, D-069): one Node server for sign-in, the app, share links and
// reviewer pages. The route handlers stay framework-free; this file is only transport: body cap,
// client address, the auth rate limit, HSTS, and a 500 that says nothing.
import type { BlobStore } from '@beacon/core';
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { handleAppRequest, type AppDeps } from './app-route.ts';
import { handleAuthRequest, sessionFrom, type AuthDeps } from './auth-route.ts';
import { handleReportRequest, type WebResponse } from './report-route.ts';
import { handleReviewRequest, type ReviewDeps } from './review-route.ts';

export type AppServerOptions = AuthDeps &
  AppDeps & {
    blobs: BlobStore;
    /** What the reviewer page's buttons do. The page is for signed-in members only (D-070). */
    review?: Pick<ReviewDeps, 'exportRun' | 'undoFix' | 'editFix' | 'answerQuestion'>;
    log?: (error: unknown) => void;
  };

const MAX_BODY = 16 * 1024;
/** Sign-in requests one client address may make per minute (addendum 2.7). */
const AUTH_PER_MINUTE = 20;
/** Free checks one address may start a day (FR-32, D-090). */
const CHECKS_PER_DAY = 5;

const plain = (
  status: number,
  body: string,
  headers: Record<string, string> = {},
): WebResponse => ({
  status,
  headers: {
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...headers,
  },
  body,
});

/** Compares hashes, so the time taken says nothing about the token. */
const bearer = (header: string | undefined, token: string): boolean => {
  const hash = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(hash(header ?? ''), hash(`Bearer ${token}`));
};

function readBody(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on('end', () => {
      done(size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', fail);
  });
}

/**
 * Sends a response: the body at once, then any stream part by part (D-086). A client that goes away
 * stops the stream at its next part.
 */
export async function writeResponse(
  res: http.ServerResponse,
  r: WebResponse,
  head: boolean,
): Promise<void> {
  res.writeHead(r.status, r.headers);
  if (head || !r.stream) {
    res.end(head ? undefined : r.body);
    return;
  }
  res.write(r.body);
  for await (const part of r.stream) {
    if (res.destroyed) return;
    res.write(part);
  }
  res.end();
}

export function createAppServer(o: AppServerOptions): http.Server {
  const log = o.log ?? console.error;
  // shortcut: counts live in this process, move them to the database when there is a second machine
  const hits = new Map<string, { minute: number; count: number }>();
  const limited = (ip: string): boolean => {
    const minute = Math.floor(o.clock.now().getTime() / 60_000);
    const hit = hits.get(ip);
    if (!hit || hit.minute !== minute) {
      if (hits.size > 10_000) hits.clear();
      hits.set(ip, { minute, count: 1 });
      return false;
    }
    return ++hit.count > AUTH_PER_MINUTE;
  };
  // shortcut: counts live in this process and reset on restart, move them to the database when
  // there is a second machine
  const checks = new Map<string, { day: number; count: number }>();
  const tooManyChecks = (ip: string): boolean => {
    const day = Math.floor(o.clock.now().getTime() / 86_400_000);
    const hit = checks.get(ip);
    if (!hit || hit.day !== day) {
      if (checks.size > 10_000) checks.clear();
      checks.set(ip, { day, count: 1 });
      return false;
    }
    return ++hit.count > CHECKS_PER_DAY;
  };

  async function answer(req: http.IncomingMessage): Promise<WebResponse> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://app.local');
    const path = `${url.pathname}${url.search}`;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST')
      return plain(405, '', { allow: 'GET, HEAD, POST' });
    if (url.pathname === '/healthz') return plain(200, 'ok');
    // The scheduler's own address (FR-21). A wrong token looks like a page that is not there. The answer
    // waits for the scan, because the host only gives a request its processor while it is open.
    if (url.pathname === '/weekly') {
      if (method !== 'POST' || !o.weekly || !bearer(req.headers.authorization, o.weekly.token))
        return plain(404, 'Not found.');
      return plain(200, (await o.weekly.run()) ? 'checked one site' : 'nothing is due');
    }

    const body = await readBody(req);
    if (body === null) return plain(413, 'That request is too large.');
    const request = {
      method: method === 'HEAD' ? 'GET' : method,
      path,
      origin: req.headers.origin ?? null,
      host: req.headers.host ?? '',
      cookie: req.headers.cookie ?? null,
      body,
    };

    // Behind a proxy the socket is the proxy. Fly sets its own header; Cloud Run's front end
    // appends the address it saw to x-forwarded-for, after any the client sent itself.
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .pop()
      ?.trim();
    const ip = String(
      req.headers['fly-client-ip'] ?? (forwarded || req.socket.remoteAddress) ?? '',
    );
    if (method === 'POST' && url.pathname === '/check' && tooManyChecks(ip))
      return plain(
        429,
        'You have started as many free checks as you can today. Try again tomorrow.',
        {
          'retry-after': '86400',
        },
      );
    if (url.pathname.startsWith('/auth/')) {
      if (limited(ip))
        return plain(429, 'Too many sign-in attempts. Try again in a minute.', {
          'retry-after': '60',
        });
      return (await handleAuthRequest(o, request)) ?? plain(404, 'Not found.');
    }
    if (url.pathname.startsWith('/r/'))
      return handleReportRequest({ sql: o.sql, blobs: o.blobs, clock: o.clock }, url.pathname);
    if (url.pathname.startsWith('/review/') && o.review)
      return handleReviewRequest(
        { sql: o.sql, blobs: o.blobs, clock: o.clock, ...o.review, signedInOnly: true },
        { ...request, actor: await sessionFrom(o, request.cookie) },
      );
    // One slug for both: sign-in's install link and the app pages' Connect GitHub button.
    const appSlug = o.appSlug ?? o.github.appSlug;
    const app = appSlug === undefined ? o : { ...o, appSlug };
    return (await handleAppRequest(app, request)) ?? plain(404, 'Not found.');
  }

  return http.createServer((req, res) => {
    answer(req)
      .catch((e: unknown) => {
        log(e); // details stay in the log, never in the response
        return plain(500, 'Something went wrong.');
      })
      .then((r) => {
        const hsts = o.baseUrl.startsWith('https://')
          ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' }
          : {};
        return writeResponse(
          res,
          { ...r, headers: { ...r.headers, ...hsts } },
          req.method === 'HEAD',
        );
      })
      .catch(log);
  });
}
