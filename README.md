# Not for Navigation

The repository keeps its first name, TensorPort.

**If a shipping chokepoint closes, what does it cost?**

Open the live map and the globe swings to the middle and unrolls flat. Close Suez, and ships turn round Africa or wait while the extra miles, days, fuel and CO2 add up beside it.

It is a simulation of real traffic, fitted to the ships the IMF counts at 28 chokepoints, and tested against two real events it was not fitted to.

## How wrong is it?

The model was fitted to ordinary traffic. For each event it was then told one thing, how many ships stopped using the troubled strait, and had to say what happened at the other chokepoints. Nothing was adjusted after seeing the answers.

**Red Sea, 2024** (ships a day)

| | Before | Real | Model |
|---|---|---|---|
| Cape of Good Hope | 49 | **87** | **74** |
| Suez Canal | 74 | **40** | **36** |
| Malacca Strait | 219 | **223** | **191** |
| Sunda Strait | 30 | **32** | **45** |

- At the four chokepoints that moved 15% or more, it misses by 7.7 ships a day on average. Guessing "nothing changes" misses by 20.5.
- It finds about 65% of the Cape's real rise.
- Over all 26 scored chokepoints it is no better than guessing nothing changes (5.7 against 5.8). It wrongly sends ships through Sunda and away from Malacca.

**Strait of Hormuz, 2026:** worse than guessing nothing changes (6.9 against 5.8). It treats cargo that cannot leave the Gulf as gone. Really, ships found other work: Malacca fell from 237 to 220 a day, and the model said 186.

Other checks:

- **Distances:** over 4,381 port pairs in NGA Pub. 151, the median error is 2.9%. Singapore to Rotterdam is 8,404 nm by Suez (published: 8,288) and 11,855 nm by the Cape (published: 11,755).
- **Fit to normal traffic:** 0.9% total error over 2,080 transits a day.
- **Hidden chokepoints:** leave one chokepoint out and predict it from the other 27, and the median error is about 40%. Suez comes out at 80 against 74, the Cape at 25 against 49.

The page `/model` shows the misses in full, and `/story` tells how it was built.

## Run it

You need Java 21 and Node 24.

```sh
cd backend && ./mvnw spring-boot:run     # the engine, on port 8082
cd frontend && npm install && npm run dev # the page, on http://localhost:3000
```

Or, with Docker: `docker compose up --build`, then open http://localhost:3000.

The page also works with no engine. Eight closures, both replays and the live data's last copy are saved as files, and it only offers what it has. The public build prepares all 140: every chokepoint, for each of five lengths. A weekly job makes it with the newest counts (`.github/workflows/publish.yml`, explained in [DEPLOY.md](DEPLOY.md)). The engine is needed only to close several at once, partly, or with faster ships.

Tests:

```sh
cd backend && ./mvnw test
cd frontend && npm test && npm run lint && npm run typecheck
```

## How it works

| Step | What happens | Where |
|---|---|---|
| Network | 16,159 points and 31,686 lanes, with a gate across each chokepoint | `tools/build_data.py`, `SeaNetwork` |
| Voyages | Counts say how many ships passed, not where they were going. The model picks the voyages closest to a simple trade pattern that still add up to the counts: a maximum-entropy fit, solved by Newton's method on 28 unknowns per ship type | `Calibrator` |
| Simulation | Discrete events: departures, arrivals, canal queues. Each ship takes whichever is sooner, a detour or the wait. The same seed gives the same ships | `Simulator` |
| Range | Nine runs with other seeds and settings; the range is the middle of them | `Study`, `Ensemble` |
| Page | WebGL 2, no libraries. Globe and map are one sheet whose curvature goes from 1 to 0. The ring round the globe unrolls with it into a ruler of longitudes. A ship is a few legs along a track, so the graphics card works out every position, and the trail behind it, and you can scrub freely. Tracks are tidied for drawing only (`tidy.ts`): shortcuts into port where no land is in the way, and rounded corners | `frontend/src/lib` |

The API: `GET /api/run?close=1,4&days=30&share=100&speed=0&seed=7`, `/api/range` with the same parameters, `/api/today`, `/api/now`, `/api/live`, `/api/health`.

The engine reads the counts every hour. When new ones appear it fits the voyages again, and an open page stops using its prepared files and asks for the new traffic.

For newer counts alone, run `python tools/refresh.py` (standard library only). To rebuild all the data, use `python tools/fetch_data.py raw`, `pdftotext raw/pub151.pdf raw/pub151.txt`, `python tools/build_data.py raw` (needs numpy and scipy), then `BuildSite` as described in [DEPLOY.md](DEPLOY.md).

### The front page

The gauges read real counts, and the pointer acts on them as a magnet (`frontend/src/lib/needles.ts`). Only the needles are fooled; the printed numbers never move. On the globe, ships go round the pointer as they would round a closed strait. All of it is off for anyone who asks their system for less motion.

### Chaos mode

Lift the red cover on the landing page, turn the key and hold the button. It is a game: there are twelve made-up weapons, from missiles and an asteroid to submarines, hurricanes and a tsunami, and their strengths are rules in `frontend/src/lib/chaos/weapons.ts`. Some shut water for a set time. Others move, and ships treat those as closures with no known end (`forces.ts`). Warships can blockade a strait, hunt submarines and clear mines. What ships do about it is worked out in the browser by a second, smaller engine (`frontend/src/lib/chaos/fleet.ts`) that follows the same rules as the Java one. For six 30-day closures its extra miles, fuel and number of ships turned are within 25% of the Java engine's, which a test checks. It follows one ship in nine and leaves out ordinary canal queues.

Tankers that sink spill oil (`frontend/src/lib/chaos/oil.ts`). It drifts on average currents measured by NOAA's drifting buoys, blackens the coasts it reaches, and shuts the lanes it lies thick on. Crews you send from the nearest port ring it with a boom and skim it off. The currents are real yearly averages; how much each ship spills, how fast oil fades and how quickly a crew works are rules of the game. No buoy has covered the Red Sea, the Persian Gulf, the Malacca Strait or the English Channel, so oil only spreads there. `tools/build_earth.py` and `tools/build_currents.py` rebuild the maps.

There are eight challenges, each a limited set of weapons and something to measure. They are plain data in `frontend/src/lib/chaos/challenges.ts`, and a test plays every one to check that it can be won and that doing nothing does not win it. Stars are kept in your browser only. Sounds are short public-domain recordings, layered by `tools/build_sounds.py` and played by `sound.ts` only when something happens. There is a mute button, and the live map is silent.

## Limits

- Ships on screen are simulated. There is no free worldwide feed of live ship positions, and this does not pretend to be one.
- Many sets of voyages fit the same counts. This is one of them.
- The ranges cover uncertain settings, not a wrong model. In 2024 the range for the Cape was 71 to 76, and the truth was 87.
- One typical size stands for each ship type. Ship size limits, port congestion and the weather's effect on speed are left out.
- Money is an estimate. Fuel uses one dated price. The worth of a delay rests on a published study, a 2020 average for the goods in a container, and my own guess at how full ships are, so its range is wide. Both are worked through on the page, and the figures live in `frontend/src/lib/money.ts`.
- Ships know when a closure you set will end.
- Voyages that pass none of the 28 chokepoints are missing.
- The live map is fitted to the last four weeks counted, which end about a week before today. Ships already keeping out of the Red Sea stay out when something else closes. The backtests were run without that rule and do not vouch for it.
- Not for navigation.

## Credits

Data: IMF PortWatch, Eurostat SeaRoute and Oak Ridge National Laboratory, NGA, IMO, Natural Earth, Open-Meteo, GDACS. The look follows a template by jshguo. Terms, changes and links are in [NOTICE.md](NOTICE.md); please read it before reusing the data.
