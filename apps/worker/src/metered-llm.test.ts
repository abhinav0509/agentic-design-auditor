// The model as one organisation sees it in the hosted app (NFR-05, D-071): every turn's cost goes
// on that organisation's ledger, and once its daily spend is used up no new turn starts.
import { FakeLlm, textOnly } from '@beacon/agent/testing';
import { DomainError, ERROR_CODES } from '@beacon/core';
import { asApp, usageSince } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { meteredLlm } from './metered-llm.ts';

const ORG = '00000000-0000-4000-8000-0000000000f5';
const OTHER = '00000000-0000-4000-8000-0000000000f6';
const NOW = new Date('2026-12-12T10:00:00Z');
const DAY_AGO = new Date('2026-12-11T10:00:00Z');
const REQUEST = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tools: [] };
let db: TestDb;

beforeAll(async () => {
  db = await createTestDb('metered_llm');
  await seedOrg(db.sql, ORG);
  await seedOrg(db.sql, OTHER);
});
afterAll(async () => {
  await db.drop();
});

const spent = (org: string) =>
  asApp(db.sql, org, (tx) => usageSince(tx, DAY_AGO)).then((u) => u.costMicros);

it('NFR-05: each turn is recorded against the organisation, and none starts past its daily spend', async () => {
  const inner = new FakeLlm([textOnly('one'), textOnly('two'), textOnly('three')]);
  const before = await spent(ORG);
  const llm = meteredLlm({
    sql: db.sql,
    orgId: ORG,
    clock: { now: () => NOW },
    spendMicrosPerDay: before + 100,
    inner,
  });

  expect((await llm.complete(REQUEST)).text).toBe('one');
  expect(await spent(ORG)).toBe(before + 50);
  await llm.complete(REQUEST);
  expect(await spent(ORG)).toBe(before + 100);

  const refused = llm.complete(REQUEST);
  await expect(refused).rejects.toBeInstanceOf(DomainError);
  await expect(refused).rejects.toMatchObject({ code: 'USAGE_LIMIT' });
  expect(inner.calls).toHaveLength(2);
  expect(await spent(OTHER)).toBe(1); // only seedOrg's own row: another org pays for nothing here
});

it('NFR-05: a caller that records its own cost is held to the limit but not charged twice', async () => {
  const inner = new FakeLlm([textOnly('one')]);
  const before = await spent(ORG);
  const meter = (spendMicrosPerDay: number) =>
    meteredLlm({
      sql: db.sql,
      orgId: ORG,
      clock: { now: () => NOW },
      spendMicrosPerDay,
      inner,
      callerRecords: true,
    });

  expect((await meter(before + 1).complete(REQUEST)).text).toBe('one');
  expect(await spent(ORG)).toBe(before);
  await expect(meter(before).complete(REQUEST)).rejects.toMatchObject({ code: 'USAGE_LIMIT' });
  expect(inner.calls).toHaveLength(1);
});

it('has a stable error code for a used-up limit', () => {
  expect(ERROR_CODES).toContain('USAGE_LIMIT');
});
