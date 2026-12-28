# Deploying

The page is plain files and can go live alone. An engine is optional: it adds closing several chokepoints at once, partial closures and extra speed.

## 1. The page, on Cloudflare

`.github/workflows/publish.yml` does everything: every Wednesday and on each push to `main` it fetches the latest counts, tests the engine, prepares all 140 single-chokepoint closures, checks and builds the page, and publishes it. If anything fails, the last version stays up and GitHub emails you.

It publishes only once two secrets exist in the repository's settings, under Secrets and variables, Actions:

| Secret | What it is |
|---|---|
| `CLOUDFLARE_API_TOKEN` | A token made from Cloudflare's "Edit Cloudflare Workers" template, for this account and the domain's zone |
| `CLOUDFLARE_ACCOUNT_ID` | Shown on the account's Workers page |

The address, nfn.mohak.codes (and the longer notfornavigation.mohak.codes, which still works), is set in `frontend/wrangler.jsonc` and in `frontend/src/lib/name.ts`, which links and preview images use. The domain must be in the same Cloudflare account; the first deploy creates the DNS record. Cloudflare serves static files free and without a traffic limit; the free plan allows 20,000 files of up to 25 MiB, and this uses about 220 files, the largest under 1 MiB.

GitHub switches off scheduled jobs in a public repository after 60 days without a commit. If the page's counts go stale, look there first.

**Any other host:** run `npm ci && npm run build` in `frontend` and upload `out`. Set `NEXT_PUBLIC_API_URL` when building if you run an engine. Without one, the page only offers what is prepared.

## 2. The engine (any host that runs a container)

Optional. Build from `backend/Dockerfile`. It needs about 1 GB of memory. More processor makes answers faster: on two laptop threads a 30-day closure takes about 4 seconds and its range 8 more; the longest, four chokepoints for 90 days, 9 and 15.

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | Port to listen on | 8082 |
| `TENSORPORT_ORIGINS` | Page addresses allowed to call it, separated by commas | http://localhost:3000 |
| `TENSORPORT_THREADS` | Threads per simulation | 2 in the container |
| `TENSORPORT_LIVE` | Fetch traffic, waves and storms every hour | true |
| `TENSORPORT_LIVE_FILE` | Where to keep the last answers | live-cache/live.json |

Health check: `/api/health` says `"ready":true` about 10 seconds after starting. It runs one simulation at a time and remembers recent ones. There is no rate limit, so put one in front if the address becomes popular.

## Rebuilding the prepared files

The repository holds a small set of closures, enough to run and test the page. `python tools/refresh.py` brings the counts up to date (standard library only); then run this. Update the fuel price and its date in `frontend/src/lib/money.ts` by hand from time to time.

Also run it after changing the engine. It takes about a minute and a half:

```sh
cd backend
./mvnw package -DskipTests
java -Xmx1800m -Dloader.main=com.tensorport.cli.BuildSite -cp target/tensorport-0.0.1-SNAPSHOT.jar \
  org.springframework.boot.loader.launch.PropertiesLauncher ../frontend/public/data
```

Add `all` at the end for every closure: about 75 MB, half an hour on a small machine, and `-Xmx3g` to be safe. Do not commit that.

## Before it goes public

- The lane network's licence is an open question, and it is used with credit: see [NOTICE.md](NOTICE.md). The IMF's terms allow reuse with credit, not commercial use.
- Open-Meteo's free service is for non-commercial use.
