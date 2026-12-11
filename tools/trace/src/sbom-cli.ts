// pnpm sbom > sbom.cdx.json (NFR-17, D-063): the CycloneDX SBOM of the committed lockfile.
import { readFileSync } from 'node:fs';
import { sbomFromLockfile } from './sbom.ts';

const lockfile = readFileSync(new URL('../../../pnpm-lock.yaml', import.meta.url), 'utf8');
console.log(JSON.stringify(sbomFromLockfile(lockfile), null, 2));
