// GitHub App installations an organisation has connected (FR-02, D-067).
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  connectSite,
  listInstallations,
  saveInstallation,
  siteConnection,
} from './installations.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG_A = '00000000-0000-4000-8000-0000000000a7';
const ORG_B = '00000000-0000-4000-8000-0000000000b7';
let db: TestDb;
let siteA = '';

beforeAll(async () => {
  db = await createTestDb('installations');
  siteA = (await seedOrg(db.sql, ORG_A))['site'] ?? '';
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

it('FR-02: a site has one repository connection, and connecting again replaces it', async () => {
  const connect = (repoFullName: string, defaultBranch: string) =>
    asApp(db.sql, ORG_A, (tx) =>
      connectSite(tx, {
        orgId: ORG_A,
        siteId: siteA,
        installationId: '9001',
        repoFullName,
        defaultBranch,
      }),
    );
  await connect('acme/old', 'master');
  await connect('acme/site', 'main');

  expect(await asApp(db.sql, ORG_A, (tx) => siteConnection(tx, siteA))).toEqual({
    installationId: '9001',
    repoFullName: 'acme/site',
    defaultBranch: 'main',
  });
  expect(await asApp(db.sql, ORG_B, (tx) => siteConnection(tx, siteA))).toBeNull();
});
