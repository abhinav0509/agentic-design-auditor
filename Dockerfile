# The hosted app (D-069, D-070, D-071): one Node process serving pages and running scans, with
# Chromium and the Smokescreen egress proxy (D-017, D-021) in the same image. Node runs the
# TypeScript sources directly, as `pnpm app` does locally.
# Base pinned by digest (NFR-17); Renovate proposes updates.
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
RUN corepack enable

COPY . .
# Full install, as in CI: with NODE_ENV=production pnpm would skip dev dependencies.
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @beacon/scanner exec playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/* \
 && node tools/smokescreen/src/install.ts

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    BEACON_BLOB_DIR=/data/blobs
EXPOSE 8080
CMD ["node", "tools/report/src/app.ts"]
