package com.tensorport.engine;

import java.util.concurrent.ForkJoinPool;
import java.util.function.IntConsumer;
import java.util.stream.IntStream;

/** Runs a loop on a pool of a fixed size, so a simulation never takes the whole machine. */
public final class Parallel {

    private Parallel() {}

    public static void run(int threads, IntStream items, IntConsumer body) {
        ForkJoinPool pool = new ForkJoinPool(Math.max(1, threads));
        try {
            pool.submit(() -> items.parallel().forEach(body)).join();
        } finally {
            pool.shutdown();
        }
    }
}
