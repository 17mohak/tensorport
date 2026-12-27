<a href="https://notfornavigation.mohak.codes"><img src="docs/readme/landing.webp" width="100%" alt="The opening screen. Beside the question If a chokepoint closes, what does it cost, a globe turns in a compass ring. Below are four gauges of real ship counts and a red covered switch labelled Please leave the cover down."></a>

<h1 align="center">Not for Navigation</h1>

<p align="center"><b>Close a shipping chokepoint. Watch the world's ships find another way. Get the bill.</b></p>

<p align="center">
<a href="https://notfornavigation.mohak.codes"><b>Open it</b></a> ·
<a href="https://notfornavigation.mohak.codes/?view=map&close=1&days=30">Close Suez for 30 days</a> ·
<a href="https://notfornavigation.mohak.codes/model/">How wrong is it?</a> ·
<a href="https://notfornavigation.mohak.codes/story/">How it was built</a>
</p>

<p align="center">
<a href="https://github.com/17mohak/tensorport/actions/workflows/test.yml"><img src="https://github.com/17mohak/tensorport/actions/workflows/test.yml/badge.svg?branch=main" alt="Test status"></a>
<a href="https://github.com/17mohak/tensorport/actions/workflows/publish.yml"><img src="https://github.com/17mohak/tensorport/actions/workflows/publish.yml/badge.svg?branch=main" alt="Weekly publish status"></a>
</p>

A simulation of the world's shipping, fitted to the ships the IMF counts at 28 chokepoints and tested against two real crises it was not fitted to. The repository keeps its first name, TensorPort.

<img src="docs/readme/unroll.webp" width="100%" alt="The globe unrolls into a flat map. The Suez Canal closes, and the ships stream round Africa instead.">

The globe does not cut to a map. It unrolls into one, ships and all. There is no 3D library.

## Suez, shut for 30 days

<a href="https://notfornavigation.mohak.codes/?view=map&close=1&days=30"><img src="docs/readme/suez.webp" width="100%" alt="The live map with the Suez Canal closed. Ships crowd the route round the Cape of Good Hope, and a panel adds up the cost."></a>

| | Estimate | Range |
|---|---:|---:|
| Extra fuel bill | **$303 million** | $199 to $389 million |
| Extra distance | **2.34 million nautical miles** | 2.34 to 2.57 million |
| Extra CO₂ | **1.22 million tonnes** | 0.97 to 1.46 million |
| Ships that took another way | **561** | |
| Ships that waited | **990** | |

<sub>From counts up to 20 December 2026. New counts arrive every week, so the live page will drift from this table.</sub>

Every ship is asked what a captain would be asked: wait, or go round? It takes whichever is sooner. Everything else is added up from what they did.

## How wrong is it?

The model was fitted to ordinary traffic. For each event it was then told one thing, how many ships stopped using the troubled strait, and had to say what happened everywhere else. Nothing was adjusted after seeing the answers.

<img src="docs/readme/red-sea.svg" width="100%" alt="Ships a day in the 2024 Red Sea crisis, real against model. Cape of Good Hope 87 against 74. Suez 40 against 36. Gibraltar 133 against 140. Sunda 32 against 45. Malacca 223 against 191. Bab el-Mandeb was given to the model.">

- **Where traffic really moved, it helps.** At the four chokepoints that moved 15% or more, it misses by 7.7 ships a day on average. Guessing "nothing changes" misses by 20.5.
- **Everywhere else, it does not.** Over all 26 scored chokepoints it is no better than that guess (5.7 against 5.8). It wrongly sends ships through Sunda and away from Malacca.
- **On Hormuz in 2026 it is worse than guessing** (6.9 against 5.8). It treats cargo that cannot leave the Gulf as gone. Really, ships found other work: Malacca fell from 237 to 220 a day, and the model said 186.

<details>
<summary><b>The other checks</b></summary>

- **Distances:** over 4,381 port pairs in NGA Pub. 151, the median error is 2.9%. Singapore to Rotterdam is 8,404 nm by Suez (published: 8,288) and 11,855 nm by the Cape (published: 11,755).
- **Fit to normal traffic:** 0.9% total error over 2,080 transits a day.
- **Hidden chokepoints:** leave one chokepoint out and predict it from the other 27, and the median error is about 40%. Suez comes out at 80 against 74, the Cape at 25 against 49.

</details>

## How it works

```mermaid
flowchart LR
  A["Ships counted<br/>at 28 chokepoints"] --> B["Work out<br/>the voyages"]
  N["31,686<br/>sea lanes"] --> B
  B --> C["Close a strait.<br/>Every ship decides"]
  C --> D["Repeat nine times<br/>for a range"]
  D --> E["Draw it on<br/>one bendable sheet"]
```

| Step | What happens | Where |
|---|---|---|
| Network | 16,159 points and 31,686 lanes, with a gate across each chokepoint | [`build_data.py`](tools/build_data.py), [`SeaNetwork`](backend/src/main/java/com/tensorport/engine/SeaNetwork.java) |
| Voyages | Counts say how many ships passed, not where they were going. The model picks the voyages closest to a simple trade pattern that still add up to the counts: a maximum-entropy fit, solved by Newton's method on 28 unknowns per ship type | [`Calibrator`](backend/src/main/java/com/tensorport/engine/Calibrator.java) |
| Simulation | Discrete events: departures, arrivals, canal queues. Each ship takes whichever is sooner, a detour or the wait. The same seed gives the same ships | [`Simulator`](backend/src/main/java/com/tensorport/engine/Simulator.java) |
| Range | Nine runs with other seeds and settings; the range is the middle of them | [`Study`](backend/src/main/java/com/tensorport/engine/Study.java), [`Ensemble`](backend/src/main/java/com/tensorport/engine/Ensemble.java) |
| Page | WebGL 2. Globe and map are one sheet whose curvature goes from 1 to 0. A ship is a few legs along a track, so the graphics card works out every position, and you can scrub freely | [`globe.ts`](frontend/src/lib/globe.ts), [`shaders.ts`](frontend/src/lib/shaders.ts) |
| Publishing | A weekly job fetches new counts, prepares 140 closures (every chokepoint, for five lengths), tests everything and publishes plain files. No server is left running | [`publish.yml`](.github/workflows/publish.yml), [DEPLOY.md](DEPLOY.md) |

Two details worth knowing:

- **Tracks are tidied for drawing only** ([`tidy.ts`](frontend/src/lib/tidy.ts)): shortcuts into port where no land is in the way, and rounded corners. No figure moves.
- **The gauges read real counts, and the pointer acts on them as a magnet** ([`needles.ts`](frontend/src/lib/needles.ts)). Only the needles are fooled; the printed numbers never move. It is off for anyone who asks their system for less motion.

## Run it

You need Java 21 and Node 24.

```sh
cd backend && ./mvnw spring-boot:run      # the engine, on port 8082
cd frontend && npm install && npm run dev # the page, on http://localhost:3000
```

Or, with Docker: `docker compose up --build`, then open http://localhost:3000.

The page also works with no engine. Eight closures, both replays and the live data's last copy are saved as files, and it only offers what it has. The engine is needed only to close several at once, partly, or with faster ships.

<details>
<summary><b>Tests, API and fresh data</b></summary>

```sh
cd backend && ./mvnw test
cd frontend && npm test && npm run lint && npm run typecheck
```

The API: `GET /api/run?close=1,4&days=30&share=100&speed=0&seed=7`, `/api/range` with the same parameters, `/api/today`, `/api/now`, `/api/live`, `/api/health`.

The engine reads the counts every hour. When new ones appear it fits the voyages again, and an open page stops using its prepared files and asks for the new traffic.

For newer counts alone, run `python tools/refresh.py` (standard library only). To rebuild all the data, use `python tools/fetch_data.py raw`, `pdftotext raw/pub151.pdf raw/pub151.txt`, `python tools/build_data.py raw` (needs numpy and scipy), then `BuildSite` as described in [DEPLOY.md](DEPLOY.md).

</details>

## The red switch

<img src="docs/readme/switch.webp" width="100%" alt="A pointer lifts a red cover, turns a key and holds the button down. The words read: Please leave the cover down. Put it back. Keep holding.">

Please leave the cover down.

<details>
<summary><b>I lifted the cover</b></summary>

<br>

Put it back.

It is a game. There are twelve made-up weapons, from missiles and an asteroid to submarines, hurricanes and a tsunami, and their strengths are rules in [`weapons.ts`](frontend/src/lib/chaos/weapons.ts). Some shut water for a set time. Others move, and ships treat those as closures with no known end ([`forces.ts`](frontend/src/lib/chaos/forces.ts)). Warships can blockade a strait, hunt submarines and clear mines.

**The ships are not made up.** What they do about it is worked out in the browser by a second, smaller engine ([`fleet.ts`](frontend/src/lib/chaos/fleet.ts)) that follows the same rules as the Java one. For six 30-day closures its extra miles, fuel and number of ships turned are within 25% of the Java engine's, which a test checks. It follows one ship in nine and leaves out ordinary canal queues.

**Tankers that sink spill oil** ([`oil.ts`](frontend/src/lib/chaos/oil.ts)). It drifts on average currents measured by NOAA's drifting buoys, blackens the coasts it reaches, and shuts the lanes it lies thick on. Crews you send from the nearest port ring it with a boom and skim it off. The currents are real yearly averages; how much each ship spills, how fast oil fades and how quickly a crew works are rules of the game. No buoy has covered the Red Sea, the Persian Gulf, the Malacca Strait or the English Channel, so oil only spreads there. [`build_earth.py`](tools/build_earth.py) and [`build_currents.py`](tools/build_currents.py) rebuild the maps.

**There are eight challenges**, each a limited set of weapons and something to measure. They are plain data in [`challenges.ts`](frontend/src/lib/chaos/challenges.ts), and a test plays every one to check that it can be won and that doing nothing does not win it. Stars are kept in your browser only.

Sounds are short public-domain recordings, layered by [`build_sounds.py`](tools/build_sounds.py) and played only when something happens. There is a mute button, and the live map is silent.

</details>

## Limits

- Ships on screen are simulated. There is no free worldwide feed of live ship positions, and this does not pretend to be one.
- Many sets of voyages fit the same counts. This is one of them.
- The ranges cover uncertain settings, not a wrong model. In 2024 the range for the Cape was 71 to 76, and the truth was 87.
- Money is an estimate. Fuel uses one dated price. The worth of a delay rests on a published study, a 2020 average for the goods in a container, and my own guess at how full ships are, so its range is wide. Both are worked through on the page, and the figures live in [`money.ts`](frontend/src/lib/money.ts).
- One typical size stands for each ship type. Ship size limits, port congestion and the weather's effect on speed are left out.
- Ships know when a closure you set will end.
- Voyages that pass none of the 28 chokepoints are missing.
- The live map is fitted to the last four weeks counted, which end about a week before today. Ships already keeping out of the Red Sea stay out when something else closes. The backtests were run without that rule and do not vouch for it.
- Not for navigation.

## Credits

Made by [Mohak Mandwani](https://mohak.codes).

Data: IMF PortWatch, Eurostat SeaRoute and Oak Ridge National Laboratory, NGA, IMO, Natural Earth, Open-Meteo, GDACS. The look follows a template by jshguo. Terms, changes and links are in [NOTICE.md](NOTICE.md); please read it before reusing the data.
