package com.tensorport.web;

import com.tensorport.engine.World;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * This week's real traffic, today's sea state and any active tropical cyclones.
 *
 * <p>Each source is fetched on its own. If one fails, its last good answer stays, with its own date, and the copy
 * shipped with the app covers a cold start with everything offline.
 */
@Component
public class Live {

    public record Traffic(int gate, double perDay) {}

    public record Sea(int gate, Double waves) {}

    public record Storm(String name, double lon, double lat, String level, double windKmh, String report) {}

    public record Snapshot(String trafficTo, List<Traffic> traffic, String seaAt, List<Sea> sea, String stormsAt, List<Storm> storms) {}

    private static final Logger log = LoggerFactory.getLogger(Live.class);
    private static final String PORTWATCH = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query";
    private static final String GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC";
    private static final String MARINE = "https://marine-api.open-meteo.com/v1/marine";

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NORMAL).build();
    private final JsonMapper mapper = JsonMapper.shared();
    private final Path saved;
    private final boolean enabled;
    private volatile Snapshot now;

    public Live(@Value("${tensorport.live.enabled}") boolean enabled, @Value("${tensorport.live.file}") String file) throws IOException {
        this.enabled = enabled;
        saved = Path.of(file);
        if (Files.exists(saved)) {
            now = mapper.readValue(Files.readString(saved), Snapshot.class);
        } else {
            try (var in = new ClassPathResource("data/live.json").getInputStream()) {
                now = mapper.readValue(in, Snapshot.class);
            }
        }
    }

    public Snapshot now() {
        return now;
    }

    @Scheduled(initialDelayString = "PT5S", fixedDelayString = "PT1H")
    void refresh() {
        if (!enabled) return;
        Snapshot s = now;
        try {
            s = traffic(s);
        } catch (Exception e) {
            failed("PortWatch", e);
        }
        try {
            s = sea(s);
        } catch (Exception e) {
            failed("Open-Meteo", e);
        }
        try {
            s = storms(s);
        } catch (Exception e) {
            failed("GDACS", e);
        }
        now = s;
        try {
            if (saved.getParent() != null) Files.createDirectories(saved.getParent());
            Files.writeString(saved, mapper.writeValueAsString(s));
        } catch (IOException e) {
            log.warn("Could not save the live snapshot: {}", e.toString());
        }
    }

    private static void failed(String source, Exception e) {
        if (e instanceof InterruptedException) Thread.currentThread().interrupt();
        log.warn("{} did not answer, keeping the last copy: {}", source, e.toString());
    }

    private Snapshot traffic(Snapshot s) throws Exception {
        String last = get(PORTWATCH + "?f=json&where=1%3D1&outFields=date&orderByFields=" + enc("date DESC") + "&resultRecordCount=1")
                .at("/features/0/attributes/date").asString();
        String from = java.time.LocalDate.parse(last).minusDays(6).toString();
        JsonNode rows = get(PORTWATCH + "?f=json&where=" + enc("date>=DATE '" + from + "'")
                + "&groupByFieldsForStatistics=portid&outStatistics="
                + enc("[{\"statisticType\":\"avg\",\"onStatisticField\":\"n_total\",\"outStatisticFieldName\":\"n\"}]")).get("features");
        List<Traffic> out = new ArrayList<>();
        for (JsonNode f : rows) {
            JsonNode a = f.get("attributes");
            out.add(new Traffic(Integer.parseInt(a.get("portid").asString().substring("chokepoint".length())), round(a.get("n").asDouble())));
        }
        if (out.size() != 28) throw new IOException("expected 28 chokepoints, got " + out.size());
        out.sort(java.util.Comparator.comparingInt(Traffic::gate));
        return new Snapshot(last, out, s.seaAt(), s.sea(), s.stormsAt(), s.storms());
    }

    private Snapshot sea(Snapshot s) throws Exception {
        StringBuilder lat = new StringBuilder(), lon = new StringBuilder();
        List<World.Chokepoint> at = World.chokepoints();
        for (World.Chokepoint p : at) {
            lat.append(lat.isEmpty() ? "" : ",").append(p.lat());
            lon.append(lon.isEmpty() ? "" : ",").append(p.lon());
        }
        JsonNode places = get(MARINE + "?latitude=" + lat + "&longitude=" + lon + "&current=wave_height");
        if (places.size() != at.size()) throw new IOException("expected " + at.size() + " places");
        List<Sea> out = new ArrayList<>();
        for (int i = 0; i < at.size(); i++) {
            JsonNode h = places.get(i).at("/current/wave_height");
            out.add(new Sea(i + 1, h.isNumber() ? h.asDouble() : null));
        }
        return new Snapshot(s.trafficTo(), s.traffic(), places.at("/0/current/time").asString() + "Z", out, s.stormsAt(), s.storms());
    }

    private Snapshot storms(Snapshot s) throws Exception {
        List<Storm> out = new ArrayList<>();
        for (JsonNode f : get(GDACS).get("features")) {
            JsonNode p = f.get("properties"), c = f.at("/geometry/coordinates");
            if (!"true".equalsIgnoreCase(p.get("iscurrent").asString())) continue;
            out.add(new Storm(p.get("name").asString().replace("Tropical Cyclone ", ""), c.get(0).asDouble(), c.get(1).asDouble(),
                    p.get("alertlevel").asString(), round(p.at("/severitydata/severity").asDouble()), p.at("/url/report").asString()));
        }
        return new Snapshot(s.trafficTo(), s.traffic(), s.seaAt(), s.sea(), Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MINUTES).toString(), out);
    }

    private JsonNode get(String url) throws IOException, InterruptedException {
        HttpRequest q = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30)).header("User-Agent", "tensorport").build();
        HttpResponse<String> r = http.send(q, HttpResponse.BodyHandlers.ofString());
        if (r.statusCode() != 200) throw new IOException("HTTP " + r.statusCode());
        JsonNode n = mapper.readTree(r.body());
        if (n.has("error")) throw new IOException(n.get("error").toString().toLowerCase(Locale.ROOT));
        return n;
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static double round(double v) {
        return Math.round(v * 10) / 10.0;
    }
}
