package com.example.demo.engine.disruption;

import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.model.Disruption;
import com.example.demo.engine.model.VesselEdge;
import com.example.demo.engine.model.VesselNode;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Consumer;

/**
 * Manages disruption lifecycle and projects effects onto graph nodes/edges.
 * Write-locks serialise disruption mutations; pathfinding reads are lock-free
 * via volatile fields on nodes/edges.
 */
public final class DisruptionEngine {

    private final MaritimeGraph graph;
    private final ConcurrentHashMap<String, Disruption> active;
    private final ReentrantReadWriteLock lock;
    private volatile Consumer<DisruptionEvent> listener;

    public DisruptionEngine(MaritimeGraph graph) {
        this.graph = Objects.requireNonNull(graph);
        this.active = new ConcurrentHashMap<>();
        this.lock = new ReentrantReadWriteLock();
    }

    public void register(Disruption d) {
        Objects.requireNonNull(d);
        lock.writeLock().lock();
        try {
            if (active.putIfAbsent(d.id(), d) != null)
                throw new IllegalArgumentException("Already registered: " + d.id());
            recompute();
        } finally { lock.writeLock().unlock(); }
        fire(DisruptionEvent.Type.REGISTERED, d);
    }

    public Disruption revoke(String id) {
        lock.writeLock().lock();
        try {
            Disruption r = active.remove(id);
            if (r != null) recompute();
            return r;
        } finally { lock.writeLock().unlock(); }
    }

    public void registerAll(Collection<Disruption> ds) {
        lock.writeLock().lock();
        try {
            ds.forEach(d -> active.putIfAbsent(d.id(), d));
            recompute();
        } finally { lock.writeLock().unlock(); }
    }

    public int expireStale(Instant now) {
        lock.writeLock().lock();
        try {
            int before = active.size();
            active.values().removeIf(d -> !d.isActive(now));
            int removed = before - active.size();
            if (removed > 0) recompute();
            return removed;
        } finally { lock.writeLock().unlock(); }
    }

    /** Reset-then-apply: clears all state, then composites active disruptions. */
    private void recompute() {
        Instant now = Instant.now();
        // Reset all
        for (VesselNode n : graph.allNodes()) { n.setCongestionFactor(1.0); n.setBlocked(false); }
        for (VesselEdge e : graph.allEdges()) { e.setCongestionCoefficient(1.0); e.setBlocked(false); }
        // Apply active
        for (Disruption d : active.values()) {
            if (!d.isActive(now)) continue;
            for (String nid : d.affectedNodeIds()) {
                VesselNode n = graph.node(nid);
                if (n == null) continue;
                if (d.blocksTraversal()) n.setBlocked(true);
                n.setCongestionFactor(n.congestionFactor() * d.congestionMultiplier());
            }
            for (String eid : d.affectedEdgeIds()) {
                VesselEdge e = graph.edge(eid);
                if (e == null) continue;
                if (d.blocksTraversal()) e.setBlocked(true);
                e.setCongestionCoefficient(e.congestionCoefficient() * d.congestionMultiplier());
            }
        }
    }

    public Collection<Disruption> activeDisruptions() {
        return Collections.unmodifiableCollection(active.values());
    }

    public int activeCount() { return active.size(); }

    public Optional<Disruption> find(String id) {
        return Optional.ofNullable(active.get(id));
    }

    public List<Disruption> forNode(String nodeId) {
        return active.values().stream().filter(d -> d.affectsNode(nodeId)).toList();
    }

    public List<Disruption> forEdge(String edgeId) {
        return active.values().stream().filter(d -> d.affectsEdge(edgeId)).toList();
    }

    public void setListener(Consumer<DisruptionEvent> l) { this.listener = l; }

    private void fire(DisruptionEvent.Type t, Disruption d) {
        Consumer<DisruptionEvent> l = listener;
        if (l != null) l.accept(new DisruptionEvent(t, d, Instant.now()));
    }

    public record DisruptionEvent(Type type, Disruption disruption, Instant ts) {
        public enum Type { REGISTERED, REVOKED, EXPIRED }
    }
}
