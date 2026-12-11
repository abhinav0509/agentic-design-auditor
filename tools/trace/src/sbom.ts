// The software bill of materials (NFR-17, addendum 2.10, D-063): every package in pnpm-lock.yaml as
// a CycloneDX component with its hash. Built from the lockfile alone, so it lists what a frozen
// install puts on disk, and the same lockfile always gives the same SBOM.
import { parse } from 'yaml';

export type Component = {
  type: 'library';
  name: string;
  version: string;
  purl: string;
  hashes: { alg: string; content: string }[];
};
export type Sbom = {
  bomFormat: 'CycloneDX';
  specVersion: '1.6';
  version: 1;
  components: Component[];
};

const ALG: Record<string, string> = { sha512: 'SHA-512', sha256: 'SHA-256', sha1: 'SHA-1' };

export function sbomFromLockfile(lockfile: string): Sbom {
  const { packages = {} } = (parse(lockfile) ?? {}) as {
    packages?: Record<string, { resolution?: { integrity?: string } }>;
  };
  const components = Object.entries(packages).map(([key, pkg]): Component => {
    const at = key.lastIndexOf('@');
    const [name, version] = [key.slice(0, at), key.slice(at + 1)];
    const [alg = '', digest = ''] = pkg.resolution?.integrity?.split('-', 2) ?? [];
    const hashAlg = ALG[alg];
    if (at < 1 || hashAlg === undefined || digest === '')
      throw new Error(`no integrity hash for ${key} in the lockfile`);
    return {
      type: 'library',
      name,
      version,
      purl: `pkg:npm/${name.replace('@', '%40')}@${version}`,
      hashes: [{ alg: hashAlg, content: Buffer.from(digest, 'base64').toString('hex') }],
    };
  });
  return { bomFormat: 'CycloneDX', specVersion: '1.6', version: 1, components };
}
