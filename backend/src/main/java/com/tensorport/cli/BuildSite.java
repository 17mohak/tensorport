package com.tensorport.cli;

import com.tensorport.engine.*;
import com.tensorport.web.Engine;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes the files the page needs to work with no server: lanes, history, backtests and the common scenarios.
 *
 * <pre>java -cp ... com.tensorport.cli.BuildSite ../frontend/public/data [fast | all]</pre>
 *
 * "fast" leaves out the backtests and prepared closures, which take about a minute. "all" prepares every chokepoint for
 * every length the page offers, 140 closures and about 75 MB, so the public page needs no engine. That takes a while, and
 * is meant for the weekly build and not for the repository.
 */
public final class BuildSite {

    private static final int THREADS = 5;
    /** Chokepoints prepared ahead, each closed for 30 days. The page opens on the first. */
    private static final int[] READY = {1, 2, 4, 5, 7, 8, 11};
    /** Lengths the page offers, in days. Must match DURATIONS in data.ts. */
    private static final int[] DURATIONS = {6, 14, 30, 60, 90};

    public static void main(String[] args) throws IOException {
        Path out = Path.of(args[0]);
        Files.createDirectories(out.resolve("runs"));
        Model model = new Model(World.load(), THREADS);
        lanes(model.world.net, out.resolve("lanes.bin"));
        json(out.resolve("world.json"), world(model.world));
        Files.write(out.resolve("live.json"), World.class.getResourceAsStream("/data/live.json").readAllBytes());
        save(out, "normal", RunFile.write(model.world, Study.run(model, model.now(), Study.CALM, THREADS), null));
        json(out.resolve("now.json"), NowFacts.of(model));
        if (args.length > 1 && args[1].equals("fast")) return;
        Map<String, Object> tests = new LinkedHashMap<>();
        tests.put("redSea", Backtest.run(model, Backtest.RED_SEA, false, THREADS));
        tests.put("redSeaTotal", Backtest.run(model, Backtest.RED_SEA, true, THREADS));
        tests.put("hormuz", Backtest.run(model, Backtest.HORMUZ, false, THREADS));
        json(out.resolve("backtest.json"), tests);

        List<String> ready = new ArrayList<>();
        Model.Era now = model.now();
        boolean all = args.length > 1 && args[1].equals("all");
        for (int gate : all ? IntStream.rangeClosed(1, SeaNetwork.GATES).toArray() : READY) {
            for (int days : all ? DURATIONS : gate == 1 ? new int[] {6, 30} : new int[] {30}) {
                Scenario s = Study.closing(List.of(gate), days, 1, 0, 7);
                String key = RunKey.of(List.of(gate), days, 100, 0, 7);
                save(out, key, RunFile.write(model.world, Study.run(model, now, s, THREADS), Study.range(model, now, s, THREADS)));
                ready.add(key);
            }
        }
        save(out, "replay-red-sea", RunFile.write(model.world,
                Study.replay(model, Backtest.RED_SEA, LocalDate.of(2023, 12, 16), THREADS), null));
        save(out, "replay-hormuz", RunFile.write(model.world,
                Study.replay(model, Backtest.HORMUZ, LocalDate.of(2026, 3, 1), THREADS), null));
        json(out.resolve("runs/index.json"), ready);
    }

    private static void save(Path out, String key, byte[] file) throws IOException {
        byte[] z = Engine.gzip(file); // zipped here because hosts do not compress unknown types
        Files.write(out.resolve("runs/" + key + ".bin"), z);
        System.out.println(key + " " + z.length / 1024 + " KB");
    }

    private static void json(Path to, Object value) throws IOException {
        Files.writeString(to, JsonMapper.shared().writeValueAsString(value));
    }

    /** Node positions in hundredths of a degree, then lanes as node pairs, then the gate each lane passes. */
    private static void lanes(SeaNetwork net, Path to) throws IOException {
        int n = net.nodes(), e = net.from.length;
        ByteBuffer b = ByteBuffer.allocate(8 + 4 * n + 4 * e + e).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(n).putInt(e);
        for (int i = 0; i < n; i++) b.putShort((short) Math.round(net.lon[i] * 100)).putShort((short) Math.round(net.lat[i] * 100));
        for (int i = 0; i < e; i++) b.putShort((short) net.from[i]).putShort((short) net.to[i]);
        for (int g : net.gate) b.put((byte) g);
        Files.write(to, b.array());
    }

    static Map<String, Object> world(World w) {
        World.Transits t = w.transits;
        double[][] usual = t.mean(LocalDate.of(2023, 1, 1), LocalDate.of(2023, 10, 31));
        double[][] week = t.mean(t.end().minusDays(6), t.end());
        List<Map<String, Object>> cps = new ArrayList<>();
        for (World.Chokepoint c : w.chokepoints) {
            List<Double> weeks = new ArrayList<>();
            for (int d = 0; d + 7 <= t.days(); d += 7) {
                double s = 0;
                for (int k = 0; k < 7; k++) s += t.total(d + k, c.id());
                weeks.add(Math.round(s / 0.7) / 10.0);
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.id());
            m.put("name", c.name());
            m.put("lon", c.lon());
            m.put("lat", c.lat());
            m.put("gate", c.gate());
            m.put("usual", sum(usual[c.id() - 1]));
            m.put("latest", sum(week[c.id() - 1]));
            m.put("weeks", weeks);
            cps.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("historyFrom", t.start.toString());
        out.put("historyTo", t.end().toString());
        out.put("chokepoints", cps);
        out.put("zones", w.zones.stream().map(z -> z.name()).toList());
        out.put("types", java.util.Arrays.stream(ShipType.values()).map(x -> x.key).toList());
        return out;
    }

    private static double sum(double[] v) {
        return Math.round(java.util.Arrays.stream(v).sum() * 10) / 10.0;
    }
}
