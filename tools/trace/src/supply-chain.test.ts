// Supply chain controls (NFR-17, addendum 2.10, D-063): workflows pinned by commit SHA and image
// digest, installs from the frozen lockfile with no install scripts, updates held back seven days, a
// nightly audit, and an SBOM that lists every locked package with its hash.
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { sbomFromLockfile } from './sbom.ts';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const WORKFLOWS = readdirSync(new URL('../../../.github/workflows/', import.meta.url)).map(
  (name) => ({ name, text: read(`.github/workflows/${name}`) }),
);
const values = (text: string, key: string) =>
  [...text.matchAll(new RegExp(`^\\s*(?:- )?${key}:\\s*(\\S+)`, 'gm'))].map((m) => m[1] ?? '');

describe('pinned workflows', () => {
  it('NFR-17: every action is pinned to a full commit SHA and every image to a digest', () => {
    const uses = WORKFLOWS.flatMap((w) => values(w.text, 'uses'));
    const images = WORKFLOWS.flatMap((w) => values(w.text, 'image'));

    expect(uses.length).toBeGreaterThan(0);
    expect(uses.filter((u) => !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(u))).toEqual([]);
    expect(images.filter((i) => !/@sha256:[0-9a-f]{64}$/.test(i))).toEqual([]);
  });

  it('NFR-17: every workflow install uses the frozen lockfile', () => {
    const installs = WORKFLOWS.flatMap((w) => w.text.match(/pnpm install[^\n]*/g) ?? []);

    expect(installs.length).toBeGreaterThan(0);
    expect(installs.filter((i) => !i.includes('--frozen-lockfile'))).toEqual([]);
  });

  it('NFR-17: a nightly workflow audits the dependencies and opens an issue on a finding', () => {
    const audit = WORKFLOWS.find((w) => w.name === 'audit.yml')?.text ?? '';

    expect(audit).toMatch(/schedule:\s*\n\s*- cron:/);
    expect(audit).toContain('pnpm audit');
    expect(audit).toContain('gh issue create');
  });
});

describe('the app image', () => {
  it('NFR-17: the Dockerfile pins its base image to a digest and installs from the lockfile', () => {
    const docker = read('Dockerfile');
    const bases = [...docker.matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1] ?? '');
    const installs = docker.match(/pnpm install[^\n]*/g) ?? [];

    expect(bases.length).toBeGreaterThan(0);
    expect(bases.filter((b) => !/@sha256:[0-9a-f]{64}$/.test(b))).toEqual([]);
    expect(installs.length).toBeGreaterThan(0);
    expect(installs.filter((i) => !i.includes('--frozen-lockfile'))).toEqual([]);
  });
});

describe('dependency policy', () => {
  it('NFR-17: no dependency may run an install script', () => {
    const pkg = JSON.parse(read('package.json')) as { pnpm?: { onlyBuiltDependencies?: unknown } };

    expect(pkg.pnpm?.onlyBuiltDependencies).toEqual([]);
  });

  it('NFR-17: Renovate holds every update back for seven days', () => {
    const renovate = JSON.parse(read('renovate.json')) as { minimumReleaseAge?: string };

    expect(renovate.minimumReleaseAge).toBe('7 days');
  });
});

describe('sbomFromLockfile', () => {
  const LOCK = `
lockfileVersion: '9.0'
packages:
  '@scope/pkg@1.2.3':
    resolution: {integrity: sha512-AQID}
  plain@4.5.6:
    resolution: {integrity: sha512-BAUG}
    engines: {node: '>=18'}
`;

  it('NFR-17: the SBOM lists each locked package with its version, package URL and hash', () => {
    expect(sbomFromLockfile(LOCK)).toEqual({
      bomFormat: 'CycloneDX',
      specVersion: '1.6',
      version: 1,
      components: [
        {
          type: 'library',
          name: '@scope/pkg',
          version: '1.2.3',
          purl: 'pkg:npm/%40scope/pkg@1.2.3',
          hashes: [{ alg: 'SHA-512', content: '010203' }],
        },
        {
          type: 'library',
          name: 'plain',
          version: '4.5.6',
          purl: 'pkg:npm/plain@4.5.6',
          hashes: [{ alg: 'SHA-512', content: '040506' }],
        },
      ],
    });
  });

  it('NFR-17: the SBOM of the real lockfile has every package, each with a hash', () => {
    const lock = read('pnpm-lock.yaml');
    const locked = Object.keys((parse(lock) as { packages: Record<string, unknown> }).packages);

    const { components } = sbomFromLockfile(lock);

    expect(components).toHaveLength(locked.length);
    expect(components.filter((c) => !/^[0-9a-f]{128}$/.test(c.hashes[0]?.content ?? ''))).toEqual(
      [],
    );
  });

  it('rejects a package without an integrity hash, rather than list it unverified', () => {
    expect(() => sbomFromLockfile(`packages:\n  bare@1.0.0:\n    resolution: {}`)).toThrow(
      /bare@1\.0\.0/,
    );
  });
});
