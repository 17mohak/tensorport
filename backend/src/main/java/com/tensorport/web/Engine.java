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
import org.springframework.beans.factory.annotation.Value;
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

    private static final Model.Era ERA = Model.Era.BEFORE_RED_SEA;

    private final int threads;
    private final CompletableFuture<Model> model;
    private final Semaphore turn = new Semaphore(1, true);
    private final Map<String, byte[]> runs = remember(24);
    private final Map<String, Study.Range> ranges = remember(200);

    public Engine(@Value("${tensorport.threads}") int threads) {
        this.threads = threads;
        // fitted in the background so the server answers health checks straight away
        model = CompletableFuture.supplyAsync(() -> {
            Model m = new Model(World.load(), threads);
            m.simulator(ERA);
            return m;
        });
    }

    public boolean ready() {
        return model.isDone() && !model.isCompletedExceptionally();
    }

    public byte[] run(Ask ask) {
        return once(runs, ask.key(), () -> {
            Study.Outcome o = Study.run(model.join(), ERA, ask.scenario(), threads);
            return gzip(RunFile.write(model.join().world, o, null));
        });
    }

    public Study.Range range(Ask ask) {
        return once(ranges, ask.key(), () -> Study.range(model.join(), ERA, ask.scenario(), threads));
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
