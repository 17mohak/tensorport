# Deploying

Two parts. The page is plain files and can go live alone; the engine adds closures that were not prepared.

## 1. The page (any static host)

```sh
cd frontend
npm ci
NEXT_PUBLIC_API_URL=https://your-engine.example npm run build   # leave the variable out to go without the engine
```

Upload `frontend/out`. On Vercel: set the root directory to `frontend` and add `NEXT_PUBLIC_API_URL` as an environment variable. The build reads it, so changing it means building again.

## 2. The engine (any host that runs a container)

Build from `backend/Dockerfile`. It needs about 1 GB of memory. More processor makes answers faster: on two laptop threads a 30-day closure takes about 4 seconds and its range 8 more; the longest, four chokepoints for 90 days, 9 and 15.

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | Port to listen on | 8082 |
| `TENSORPORT_ORIGINS` | Page addresses allowed to call it, separated by commas | http://localhost:3000 |
| `TENSORPORT_THREADS` | Threads per simulation | 2 in the container |
| `TENSORPORT_LIVE` | Fetch traffic, waves and storms every hour | true |
| `TENSORPORT_LIVE_FILE` | Where to keep the last answers | live-cache/live.json |

Health check: `/api/health` says `"ready":true` about 10 seconds after starting. It runs one simulation at a time and remembers recent ones. There is no rate limit, so put one in front if the address becomes popular.

## Rebuilding the prepared files

With no engine running, the live map is only as fresh as these files, and it says which weeks they cover. PortWatch adds counts once a week, so to stay current refetch the data (see the README) and run this weekly. Update the fuel price and its date in `frontend/src/lib/money.ts` at the same time.

Also run it after changing the engine. It takes about a minute and a half:

```sh
cd backend
./mvnw package -DskipTests
java -Xmx1800m -Dloader.main=com.tensorport.cli.BuildSite -cp target/tensorport-0.0.1-SNAPSHOT.jar \
  org.springframework.boot.loader.launch.PropertiesLauncher ../frontend/public/data
```

## Before it goes public

- Settle the lane network's licence and the IMF's terms: see [NOTICE.md](NOTICE.md).
- Open-Meteo's free service is for non-commercial use.
