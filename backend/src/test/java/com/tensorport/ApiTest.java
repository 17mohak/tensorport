package com.tensorport;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.io.ByteArrayInputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.zip.GZIPInputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = {"tensorport.live.enabled=false", "tensorport.live.file=target/no-such-file.json"})
@AutoConfigureMockMvc
class ApiTest {

    @Autowired
    MockMvc mvc;

    /** The old server answered 500 to a missing target or an impossible place. */
    @ParameterizedTest
    @ValueSource(strings = {"", "?close=", "?close=0", "?close=29", "?close=abc", "?close=1,2,3,4,5", "?close=1&days=7",
            "?close=1&share=0", "?close=1&share=101", "?close=1&speed=-1", "?close=1&speed=50", "?close=1&seed=x", "?close=1&seed=-1"})
    void badInputGetsA400AndAReason(String query) throws Exception {
        for (String path : new String[] {"/api/run", "/api/range"})
            mvc.perform(get(path + query)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").isNotEmpty());
    }

    @Test
    void sameScenarioSameBytes() throws Exception {
        byte[] a = mvc.perform(get("/api/run?close=1,2&days=6")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        byte[] b = mvc.perform(get("/api/run?close=2,1,1&days=6")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertArrayEquals(a, b);
        ByteBuffer raw = ByteBuffer.wrap(new GZIPInputStream(new ByteArrayInputStream(a)).readAllBytes()).order(ByteOrder.LITTLE_ENDIAN);
        byte[] json = new byte[raw.getInt()];
        raw.get(json);
        JsonNode h = JsonMapper.shared().readTree(json);
        assertEquals(39, h.get("days").asInt());
        assertEquals("[1,2]", h.get("closed").toString());
        int base = (4 + json.length + 3) / 4 * 4, end = 0;
        for (JsonNode c : h.get("columns")) {
            assertEquals(end, c.get("at").asInt(), "columns follow each other");
            int size = switch (c.get("type").asString()) { case "u8" -> 1; case "u16", "i16" -> 2; default -> 4; };
            end += (c.get("length").asInt() * size + 3) / 4 * 4;
        }
        assertEquals(raw.capacity(), base + end);
    }

    @Test
    void saysWhichWeeksItIsFittedTo() throws Exception {
        mvc.perform(get("/api/now")).andExpect(status().isOk()).andExpect(jsonPath("$.to").value("2026-12-20"))
                .andExpect(jsonPath("$.from").value("2026-11-23")).andExpect(jsonPath("$.burn.fuel").isNumber());
    }

    @Test
    void worksWithEveryServiceOffline() throws Exception {
        mvc.perform(get("/api/live")).andExpect(status().isOk())
                .andExpect(jsonPath("$.traffic.length()").value(28)).andExpect(jsonPath("$.trafficTo").value("2026-12-20"));
    }
}
