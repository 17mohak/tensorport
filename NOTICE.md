# Data and credits

| What | From | Terms |
|---|---|---|
| Daily ships at 28 chokepoints, port calls, port positions | [IMF PortWatch](https://portwatch.imf.org), © IMF | IMF data terms: reuse with credit; ask copyright@imf.org before commercial use. PortWatch has no terms page of its own that I could find |
| Shipping lanes (`backend/src/main/resources/data/network.json`, `frontend/public/data/lanes.bin`) | [Eurostat SeaRoute](https://github.com/eurostat/searoute), from the Oak Ridge National Laboratory Global Shipping Lane Network (2000) | The repository is EUPL-1.2. Whether that covers the network files is [an open question](https://github.com/eurostat/searoute/issues/83). Changed here: Arctic passages removed, chokepoint gates added |
| Port-to-port distances used as a test (`backend/src/test/resources/pub151.csv`) | NGA Pub. 151, *Distances Between Ports*, 11th edition, 2001 | US government work; the book states no copyright is claimed |
| Ship speed and fuel | [Fourth IMO GHG Study 2020](https://www.imo.org/en/ourwork/environment/pages/fourth-imo-greenhouse-gas-study-2020.aspx), Table 35 | Figures cited |
| Chaos mode: heights and depths (`frontend/public/chaos/shape.webp`) | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/), by Mapzen from SRTM, GMTED, ETOPO1 and others | Open data; [credit the sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Chaos mode: ocean currents (`frontend/public/chaos/sea.bin`) | [NOAA Global Drifter Program, annual means](https://erddap.aoml.noaa.gov/gdp/erddap/info/drifter_annualmeans/index.html), NOAA/AOML and University of Miami; Laurindo, Mariano and Lumpkin, [Deep-Sea Research I, 2017](https://doi.org/10.1016/j.dsr.2017.04.009) | CC BY 4.0. Changed here: averaged to half a degree, rounded to 2 cm a second, and carried up to 1.5 degrees into unmeasured water |
| Fuel price | [bunkerfuelprices.com](https://bunkerfuelprices.com/), indicative prices read on 27 December 2026 | Figures cited |
| Worth of a day in transit | Hummels and Schaur, [Time as a Trade Barrier](https://econpapers.repec.org/RePEc:aea:aecrev:v:103:y:2013:i:7:p:2935-59), American Economic Review, 2013 | Figure cited |
| Value of the goods in a container | [Port Economics, Management and Policy](https://porteconomicsmanagement.org/pemp/contents/part1/maritime-shipping-and-international-trade/value-containerized-trade/), from UNCTAD, 2020 | Figure cited |
| Coastline, also in the chaos mode maps | [Natural Earth](https://www.naturalearthdata.com), 1:50m | Public domain |
| Waves | [Open-Meteo](https://open-meteo.com) | CC BY 4.0; the free service is for non-commercial use |
| B612 typeface (`frontend/src/fonts`) | [Polarsys B612](https://github.com/polarsys/b612), drawn for Airbus cockpit displays | SIL Open Font License 1.1 |
| Special Gothic Expanded One typeface (`frontend/src/fonts`) | [Google Fonts](https://fonts.google.com/specimen/Special+Gothic+Expanded+One) | SIL Open Font License 1.1 |
| Chaos mode: sound effects (`frontend/public/chaos/sounds.bin`) | Layered and cut by `tools/build_sounds.py` from sets on OpenGameArt: [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx), [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2), [metal and wood](https://opengameart.org/content/100-cc0-metal-and-wood-sfx), [bangs](https://opengameart.org/content/25-cc0-bang-firework-sfx), [water](https://opengameart.org/content/40-cc0-water-splash-slime-sfx), [sci-fi](https://opengameart.org/content/50-cc0-sci-fi-sfx), Kenney's [interface](https://opengameart.org/content/interface-sounds) and [sci-fi sounds](https://opengameart.org/content/sci-fi-sounds), [naval battle](https://opengameart.org/content/tiny-naval-battle-sounds-set), [chunky explosion](https://opengameart.org/content/chunky-explosion), [sonar ping](https://opengameart.org/content/sonar-ping) | CC0, no credit required |
| Tropical cyclones | [GDACS](https://www.gdacs.org) | Indicative only, credit GDACS |

The look follows [Globe To Map Transform](https://v0.app/templates/globe-to-map-transform-99MAOQptgL3) by jshguo. None of its code was used.
The idea of unrolling a globe by interpolating a projection goes back to
[Mike Bostock's D3 example](https://gist.github.com/mbostock/5731632).
