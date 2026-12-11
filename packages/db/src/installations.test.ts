// GitHub App installations an organisation has connected (FR-02, D-067).
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listInstallations, saveInstallation } from './installations.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG_A = '00000000-0000-4000-8000-0000000000a7';
const ORG_B = '00000000-0000-4000-8000-0000000000b7';
let db: TestDb;

beforeAll(async () => {
  db = await createTestDb('installations');
  await seedOrg(db.sql, ORG_A);
  await seedOrg(db.sql, ORG_B);
});
afterAll(async () => {
  await db.drop();
});

it('FR-02: an organisation keeps its installations, saved once each, and sees only its own', async () => {
  await asApp(db.sql, ORG_A, async (tx) => {
    await saveInstallation(tx, { orgId: ORG_A, installationId: '9001', account: 'acme' });
    await saveInstallation(tx, { orgId: ORG_A, installationId: '9001', account: 'acme-renamed' });
    await saveInstallation(tx, { orgId: ORG_A, installationId: '9002', account: 'ada' });
  });
  await asApp(db.sql, ORG_B, (tx) =>
    saveInstallation(tx, { orgId: ORG_B, installationId: '9003', account: 'other' }),
  );

  const mine = await asApp(db.sql, ORG_A, (tx) => listInstallations(tx));
  expect(mine.filter((i) => i.installationId !== '1')).toEqual([
    { installationId: '9001', account: 'acme-renamed' },
    { installationId: '9002', account: 'ada' },
  ]);
});
