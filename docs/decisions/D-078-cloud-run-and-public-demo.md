# D-078: Host on Cloud Run's free tier, with a public demo page

- **Date:** 2026-12-13
- **Decision:** the hosted app (D-069) runs on Google Cloud Run, not Fly (D-071), and offers `/demo`, a page anyone can use without signing in.
- **Context:** the owner wants a live link that recruiters, designers and engineers can open and see the agent work. Fly has no free tier. A sign-in page alone shows nobody the agent, because almost no visitor will sign in with GitHub and prove they own a site.

## Hosting

- **Service:**
  - one container from the existing Dockerfile;
  - 1 vCPU and 2 GiB of memory, which Chromium needs;
  - gen2 execution environment;
  - instance-based billing (`--no-cpu-throttling`), so a scan keeps its CPU between requests;
  - `--min-instances 0` and `--max-instances 1`.
- **Cost:** the free tier is 240,000 vCPU-seconds and 450,000 GiB-seconds a month, about 60 hours running at this size. Idle time costs nothing. A $5 budget alert sits on the billing account.
- **Screenshots** stay on `FsBlobStore` (D-042). `/data` is a Cloud Storage bucket mounted as a volume, so no code changed. Standard storage in us-central1 is free up to 5 GB.
- **Secrets** live in Secret Manager: `DATABASE_URL`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` and `ANTHROPIC_API_KEY`. `.gcloudignore` keeps `.env*` and `*.pem` out of the upload to Cloud Build.
- **The sign-in rate limit** (addendum 2.7) counts the last address in `x-forwarded-for`. That's the one Google's front end appends. A client can't dodge the limit by sending its own.

## The demo

- **The site:** the owner names one of their own proven sites with `BEACON_DEMO_ORG_ID` and `BEACON_DEMO_SITE_ID`. Without both, `/demo` is a 404.
- **What it does:**
  - **The page:** `GET /demo` shows the site, its scan stages while a scan runs (the same as D-077), and its state.
  - **Starting a scan:** `POST /demo/scan` starts one. Only one runs at a time, and it's counted against the organisation's day limits and spend meter (D-071).
  - **Opening the report:** `POST /demo/open` opens the latest report through a new one-day, read-only link (FR-10). It never opens the reviewer page.
- **The posts** must come from the app's own pages (the CSRF origin check).
- **Proof:** it lapses after 30 days. The sample site keeps its tag, so the demo checks the proof again before a scan, the same way the app does. Nobody can point the demo at another site.
- **No repository:** the demo never uses one, so its scans make previews, not pull requests (D-056).

## Options

- (A) Cloud Run free tier plus the demo (chosen)
- (B) Fly at about $10 to $15 a month
- (C) a static sample report only

## Chosen

A. It costs nothing at portfolio traffic, and visitors watch a real scan instead of a recording.

## Consequences

- **First visit after a quiet spell:** it waits 10 to 20 seconds while the instance starts.
- **A demo scan can stop early.** A scan keeps the instance alive only while someone's page refreshes. If every visitor leaves mid-scan, the instance may stop, and the next start marks that run failed (D-070).
- **Every finished demo report** is reachable by anyone for a day once opened. The sample site holds no private data.

## Deploying

Run these from the repo root, with `PROJECT` and `BUCKET` set:

```sh
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
gcloud storage buckets create gs://$BUCKET --location=us-central1
# one secret per value, read from a file or stdin, never typed on the command line
gcloud secrets create tenji-database-url --data-file=-   # likewise the other three
gcloud run deploy tenji --source . --region us-central1 --execution-environment gen2 \
  --cpu 1 --memory 2Gi --no-cpu-throttling --min-instances 0 --max-instances 1 --timeout 300 \
  --allow-unauthenticated \
  --add-volume name=blobs,type=cloud-storage,bucket=$BUCKET --add-volume-mount volume=blobs,mount-path=/data \
  --set-env-vars GITHUB_APP_CLIENT_ID=…,GITHUB_APP_SLUG=…,GITHUB_APP_ID=…,APP_BASE_URL=…,BEACON_DEMO_ORG_ID=…,BEACON_DEMO_SITE_ID=… \
  --set-secrets DATABASE_URL=tenji-database-url:latest,GITHUB_APP_CLIENT_SECRET=tenji-github-client-secret:latest,GITHUB_APP_PRIVATE_KEY=tenji-github-private-key:latest,ANTHROPIC_API_KEY=tenji-anthropic-key:latest
```

The service's account needs `roles/secretmanager.secretAccessor` on the secrets and `roles/storage.objectAdmin` on the bucket.
