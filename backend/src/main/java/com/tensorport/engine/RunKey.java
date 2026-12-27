package com.tensorport.engine;

import java.util.List;
import java.util.stream.Collectors;

/** The name of a scenario: used in links, for prepared files and as a cache key. The page builds the same string. */
public final class RunKey {

    private RunKey() {}

    public static String of(List<Integer> gates, int days, int sharePercent, int speedPercent, long seed) {
        return "c" + gates.stream().distinct().sorted().map(String::valueOf).collect(Collectors.joining("."))
                + "-d" + days + "-a" + sharePercent + "-v" + speedPercent + "-s" + seed;
    }
}
