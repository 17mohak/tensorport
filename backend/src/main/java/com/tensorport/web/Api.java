package com.tensorport.web;

import com.tensorport.engine.NowFacts;
import com.tensorport.engine.SeaNetwork;
import com.tensorport.engine.Study;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class Api {

    static final Set<Integer> DURATIONS = Set.of(6, 14, 30, 60, 90);

    private final Engine engine;
    private final Live live;

    public Api(Engine engine, Live live) {
        this.engine = engine;
        this.live = live;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Map.of("ready", engine.ready());
    }

    /** One simulated closure as a gzipped run file. Until new counts arrive, the same address gives the same bytes. */
    @GetMapping("/run")
    public ResponseEntity<byte[]> run(@RequestParam List<Integer> close, @RequestParam(defaultValue = "30") int days,
                                      @RequestParam(defaultValue = "100") int share, @RequestParam(defaultValue = "0") int speed,
                                      @RequestParam(defaultValue = "7") long seed) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic())
                .body(engine.run(check(close, days, share, speed, seed)));
    }

    /** The same closure run several times with other settings, for the range beside each figure. */
    @GetMapping("/range")
    public Study.Range range(@RequestParam List<Integer> close, @RequestParam(defaultValue = "30") int days,
                             @RequestParam(defaultValue = "100") int share, @RequestParam(defaultValue = "0") int speed,
                             @RequestParam(defaultValue = "7") long seed) {
        return engine.range(check(close, days, share, speed, seed));
    }

    /** Today's traffic with nothing closed, as a run file. */
    @GetMapping("/today")
    public ResponseEntity<byte[]> today() {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic()).body(engine.today());
    }

    /** What the voyages are fitted to, and what today's detours round the Red Sea cost. */
    @GetMapping("/now")
    public NowFacts now() {
        return engine.facts();
    }

    @GetMapping("/live")
    public Live.Snapshot live() {
        return live.now();
    }

    static Engine.Ask check(List<Integer> close, int days, int share, int speed, long seed) {
        List<Integer> gates = close.stream().distinct().sorted().toList();
        if (gates.isEmpty() || gates.size() > 4) throw bad("Close between 1 and 4 chokepoints.");
        for (Integer g : gates)
            if (g == null || g < 1 || g > SeaNetwork.GATES) throw bad("There is no chokepoint " + g + ". Use 1 to 28.");
        if (!DURATIONS.contains(days)) throw bad("days must be one of 6, 14, 30, 60 or 90.");
        if (share < 10 || share > 100) throw bad("share must be between 10 and 100 percent.");
        if (speed < 0 || speed > 20) throw bad("speed must be between 0 and 20 percent.");
        if (seed < 0 || seed > 9999) throw bad("seed must be between 0 and 9999.");
        return new Engine.Ask(gates, days, share, speed, seed);
    }

    private static ResponseStatusException bad(String why) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, why);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> refused(ResponseStatusException e) {
        return ResponseEntity.status(e.getStatusCode()).body(Map.of("error", String.valueOf(e.getReason())));
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    ResponseEntity<Map<String, String>> missing(MissingServletRequestParameterException e) {
        return ResponseEntity.badRequest().body(Map.of("error", "Say which chokepoints to close, for example close=1."));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<Map<String, String>> unreadable(MethodArgumentTypeMismatchException e) {
        return ResponseEntity.badRequest().body(Map.of("error", "Could not read '" + e.getName() + "'."));
    }
}
