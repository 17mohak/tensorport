package com.tensorport.engine;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.json.JsonMapper;

/**
 * Packs one study into a single small file the page can draw from.
 *
 * <p>Layout, little-endian: a 4-byte header length, a JSON header, padding to 4 bytes, then the columns the header
 * lists, each padded to 4 bytes. A ship is not a stream of positions but a few legs along shared tracks, so the page
 * works out where every ship is at any moment and can scrub freely.
 */
public final class RunFile {

    /** Marks to draw at most; above this only every n-th ship is sent, and the page says so. */
    private static final int MAX_TRACKS = 5000;

    private final List<Map<String, Object>> columns = new ArrayList<>();
    private final List<byte[]> data = new ArrayList<>();
    private int offset;

    private RunFile() {}

    public static byte[] write(World w, Study.Outcome o, Study.Range range) {
        return new RunFile().pack(w, o, range);
    }

    private byte[] pack(World w, Study.Outcome o, Study.Range range) {
        Simulator.Result r = o.closed();
        int every = 1;
        List<Simulator.Leg> legs;
        Map<Track, Integer> tracks;
        Map<Integer, Integer> ships;
        do { // count tracks for the current thinning; thin further until they fit
            legs = new ArrayList<>();
            tracks = new IdentityHashMap<>();
            ships = new LinkedHashMap<>();
            for (Simulator.Leg l : r.legs) {
                if (l.voyage() % every != 0 || l.t1() <= 0 || l.t0() >= o.scenario().days()) continue;
                legs.add(l);
                tracks.putIfAbsent(l.track(), tracks.size());
                ships.putIfAbsent(l.voyage(), ships.size());
            }
            if (tracks.size() <= MAX_TRACKS) break;
            every++;
        } while (true);

        Track[] list = new Track[tracks.size()];
        tracks.forEach((t, i) -> list[i] = t);
        int points = 0;
        for (Track t : list) points += t.node.length;
        ByteBuffer start = buffer(4 * (list.length + 1)), node = buffer(2 * points), ends = buffer(8 * list.length);
        int p = 0;
        for (Track t : list) {
            start.putInt(p);
            p += t.node.length;
            for (int n : t.node) node.putShort((short) (n < 0 ? 0xffff : n));
            int last = t.lon.length - 1;
            ends.putShort(t.lon[0]).putShort(t.lat[0]).putShort(t.lon[last]).putShort(t.lat[last]);
        }
        start.putInt(p);
        add("trackStart", "u32", start);
        add("trackNode", "u16", node);
        add("trackEnds", "i16", ends);

        int n = legs.size();
        ByteBuffer t0 = buffer(4 * n), t1 = buffer(4 * n), a = buffer(4 * n), b = buffer(4 * n), track = buffer(2 * n),
                ship = buffer(2 * n), state = buffer(n);
        for (Simulator.Leg l : legs) {
            t0.putFloat(l.t0());
            t1.putFloat(l.t1());
            a.putFloat(l.a());
            b.putFloat(l.b());
            track.putShort(tracks.get(l.track()).shortValue());
            ship.putShort(ships.get(l.voyage()).shortValue());
            state.put(l.state());
        }
        add("legT0", "f32", t0);
        add("legT1", "f32", t1);
        add("legA", "f32", a);
        add("legB", "f32", b);
        add("legTrack", "u16", track);
        add("legShip", "u16", ship);
        add("legState", "u8", state);

        Demand demand = o.demand();
        int m = ships.size();
        ByteBuffer kind = buffer(m), from = buffer(m), to = buffer(m), away = buffer(m), extraNm = buffer(4 * m), extraDays = buffer(4 * m), extraFuel = buffer(4 * m);
        for (int v : ships.keySet()) {
            Demand.Order order = r.orders[v];
            kind.put((byte) demand.flows.get(order.flow()).type());
            from.put((byte) demand.origin(order).id());
            to.put((byte) demand.destination(order).id());
            away.put((byte) (demand.staysOut(order) ? 1 : 0));
            extraNm.putFloat((float) (r.nm[v] - o.normal().nm[v]));
            extraDays.putFloat((float) (r.arrives[v] - o.normal().arrives[v]));
            extraFuel.putFloat((float) (r.fuel[v] - o.normal().fuel[v]));
        }
        add("shipType", "u8", kind);
        add("shipFrom", "u8", from);
        add("shipTo", "u8", to);
        add("shipStaysOut", "u8", away);
        add("shipExtraNm", "f32", extraNm);
        add("shipExtraDays", "f32", extraDays);
        add("shipExtraFuel", "f32", extraFuel);

        double open = o.scenario().closures().isEmpty() ? 0 : o.scenario().closures().getFirst().start();
        double shut = o.scenario().closures().isEmpty() ? o.scenario().days() : Math.min(o.scenario().days(), o.scenario().closures().getFirst().end());
        add("laneNormal", "f32", floats(Study.laneFlow(w.net, o.normal(), open, shut)));
        add("laneClosed", "f32", floats(Study.laneFlow(w.net, r, open, shut)));

        Map<String, Object> h = new LinkedHashMap<>();
        h.put("version", 2);
        h.put("days", o.scenario().days());
        h.put("seed", o.scenario().seed());
        h.put("speedUp", o.scenario().speedUp());
        h.put("closed", Study.gates(o.scenario()));
        h.put("from", open);
        h.put("to", shut);
        h.put("era", o.era().name());
        h.put("fittedFrom", o.era().from().toString());
        h.put("fittedTo", o.era().to().toString());
        h.put("day0", o.day0() == null ? null : o.day0().toString());
        h.put("oneMarkIs", every);
        Study.Cost c = o.cost();
        h.put("cost", ordered("nm", c.nm(), "shipDays", c.shipDays(), "fuel", c.fuel(), "co2", c.co2(),
                "containerDays", c.daysByType()[ShipType.CONTAINER.ordinal()], "diverted", c.diverted(), "waited", c.waited(), "cancelled", c.cancelled()));
        h.put("range", range);
        h.put("normal", daily(o.normal()));
        h.put("model", daily(r));
        h.put("waiting", r.waiting);
        h.put("observed", o.observed());
        h.put("columns", columns);
        byte[] json = JsonMapper.shared().writeValueAsString(h).getBytes(StandardCharsets.UTF_8);
        int head = (4 + json.length + 3) / 4 * 4;
        ByteBuffer out = buffer(head + offset);
        out.putInt(json.length).put(json).position(head);
        for (byte[] d : data) out.put(d);
        return out.array();
    }

    private static int[][] daily(Simulator.Result r) {
        int[][] out = new int[SeaNetwork.GATES][];
        for (int g = 0; g < out.length; g++) {
            double[] d = r.daily(g + 1);
            out[g] = new int[d.length];
            for (int i = 0; i < d.length; i++) out[g][i] = (int) d[i];
        }
        return out;
    }

    private void add(String name, String type, ByteBuffer b) {
        byte[] padded = new byte[(b.capacity() + 3) / 4 * 4];
        System.arraycopy(b.array(), 0, padded, 0, b.capacity());
        int size = switch (type) {
            case "u8" -> 1;
            case "u16", "i16" -> 2;
            default -> 4;
        };
        columns.add(ordered("name", name, "type", type, "at", offset, "length", b.capacity() / size));
        data.add(padded);
        offset += padded.length;
    }

    /** Like Map.of, whose order changes from one Java process to the next and would change the bytes. */
    private static Map<String, Object> ordered(Object... pairs) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) m.put((String) pairs[i], pairs[i + 1]);
        return m;
    }

    private static ByteBuffer floats(float[] v) {
        ByteBuffer b = buffer(4 * v.length);
        for (float f : v) b.putFloat(f);
        return b;
    }

    private static ByteBuffer buffer(int bytes) {
        return ByteBuffer.allocate(bytes).order(ByteOrder.LITTLE_ENDIAN);
    }
}
