package com.tensorport.web;

import com.tensorport.engine.*;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.zip.GZIPOutputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Holds the fitted model, runs one scenario at a time and remembers recent answers. */
@Service
public class Engine {

    /** A checked request. */
    public record Ask(List<Integer> close, int days, int share, int speed, long seed) {
        String key() {
            return RunKey.of(close, days, share, speed, seed);
        }

        Scenario scenario() {
            return Study.closing(close, days, share / 100.0, speed / 100.0, seed);
        }
    }

    private static final Logger log = LoggerFactory.getLogger(Engine.class);

    private final int threads;
    /** Voyages fitted to the last four weeks counted, and what that fit says about today. */
    record Now(Model model, NowFacts facts) {}

    private final CompletableFuture<Now> first;
    private volatile Now newer;
    private final Semaphore turn = new Semaphore(1, true);
    private final Map<String, byte[]> runs = remember(24);
    private final Map<String, Study.Range> ranges = remember(200);

    public Engine(@Value("${tensorport.threads}") int threads) {
        this.threads = threads;
        // fitted in the background so the server answers health checks straight away
        first = CompletableFuture.supplyAsync(() -> prepare(new Model(World.load(), threads)));
    }

    public boolean ready() {
        return first.isDone() && !first.isCompletedExceptionally();
    }

    private static Now prepare(Model m) {
        m.simulator(m.now());
        return new Now(m, NowFacts.of(m));
    }

    private Now now() {
        return newer != null ? newer : first.join();
    }

    public NowFacts facts() {
        return now().facts();
    }

    /** New counts have come in: fit again, then forget answers based on the old fit. */
    @EventListener
    void refit(Live.FreshCounts fresh) {
        World.Transits old = now().model().world.transits, t = old.with(fresh.from(), fresh.counts());
        if (t.sameAs(old)) return;
        Now next = prepare(now().model().with(t));
        turn.acquireUninterruptibly(); // let a running simulation finish on the counts it started with
        try {
            newer = next;
            runs.clear();
            ranges.clear();
        } finally {
            turn.release();
        }
        log.info("Refitted to counts up to {}", t.end());
    }

    public byte[] run(Ask ask) {
        return once(runs, ask.key(), () -> {
            Model m = now().model();
            return gzip(RunFile.write(m.world, Study.run(m, m.now(), ask.scenario(), threads), null));
        });
    }

    /** Sixty days of today's traffic with nothing closed. */
    public byte[] today() {
        return once(runs, "today", () -> {
            Model m = now().model();
            return gzip(RunFile.write(m.world, Study.run(m, m.now(), Study.CALM, threads), null));
        });
    }

    public Study.Range range(Ask ask) {
        return once(ranges, ask.key(), () -> {
            Model m = now().model();
            return Study.range(m, m.now(), ask.scenario(), threads);
        });
    }

    private <T> T once(Map<String, T> memory, String key, Supplier<T> work) {
        T known = memory.get(key);
        if (known != null) return known;
        try {
            if (!turn.tryAcquire(45, TimeUnit.SECONDS))
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "The engine is busy. Try again in a minute.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Interrupted");
        }
        try {
            known = memory.get(key); // someone else may have asked for the same thing meanwhile
            if (known == null) memory.put(key, known = work.get());
            return known;
        } finally {
            turn.release();
        }
    }

    public static byte[] gzip(byte[] in) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(in.length / 3);
        try (GZIPOutputStream z = new GZIPOutputStream(out)) {
            z.write(in);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    private static <T> Map<String, T> remember(int most) {
        return java.util.Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, T> e) {
                return size() > most;
            }
        });
    }
}
