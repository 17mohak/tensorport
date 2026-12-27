"use client";

import React, { useState, useCallback } from 'react';
import { GlobeEngine, CHOKEPOINTS, Chokepoint } from '../components/GlobeEngine';
import { MicroInspector } from '../components/MicroInspector';
import { VesselData, useTelemetryStream } from '../components/Vessels';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldAlert, Ship, Activity, Zap, Radio, Target,
  AlertTriangle, ChevronDown, ChevronUp, Send, MapPin, Circle,
  Crosshair, Flame,
} from 'lucide-react';
import { threatColor, threatPulseClass } from '@/utils/data-bridge';

export default function Home() {
  const [selectedVessel, setSelectedVessel] = useState<VesselData | null>(null);
  const { telemetry, status } = useTelemetryStream();
  const [panelOpen, setPanelOpen] = useState(true);

  // ── Blockade form state ──
  const [blockadeTarget, setBlockadeTarget] = useState('');
  const [blockadeType, setBlockadeType] = useState('NODE_OR_EDGE');
  const [blockadeLoading, setBlockadeLoading] = useState(false);
  const [blockadeResult, setBlockadeResult] = useState<string | null>(null);

  // ── Spatial form state ──
  const [spatialLat, setSpatialLat] = useState('0');
  const [spatialLon, setSpatialLon] = useState('0');
  const [spatialRadius, setSpatialRadius] = useState('500');
  const [spatialSeverity, setSpatialSeverity] = useState('5');
  const [spatialLoading, setSpatialLoading] = useState(false);
  const [spatialResult, setSpatialResult] = useState<string | null>(null);

  // ── Quick Deploy state ──
  const [quickDeployResult, setQuickDeployResult] = useState<string | null>(null);
  const [quickDeployLoading, setQuickDeployLoading] = useState<string | null>(null);

  // ── Handlers ──

  const handleBlockade = useCallback(async () => {
    if (!blockadeTarget.trim()) return;
    setBlockadeLoading(true);
    setBlockadeResult(null);
    try {
      const res = await fetch('/api/disruptions/blockade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: blockadeTarget.trim(), type: blockadeType }),
      });
      const data = await res.json();
      setBlockadeResult(data.status === 'success'
        ? `✓ Blocked ${data.blockedEdges?.length ?? 0} edges, ${data.blockedNodes?.length ?? 0} nodes. Rerouted in ${data.rerouteTimeMs}ms.`
        : `✗ ${data.message || 'Failed'}`);
    } catch (e: any) {
      setBlockadeResult(`✗ Network error: ${e.message}`);
    }
    setBlockadeLoading(false);
  }, [blockadeTarget, blockadeType]);

  const handleSpatial = useCallback(async () => {
    setSpatialLoading(true);
    setSpatialResult(null);
    try {
      const res = await fetch('/api/disruptions/spatial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: parseFloat(spatialLat) || 0,
          lon: parseFloat(spatialLon) || 0,
          radiusKm: parseFloat(spatialRadius) || 500,
          severityMultiplier: parseFloat(spatialSeverity) || 5,
        }),
      });
      const data = await res.json();
      setSpatialResult(data.status === 'success'
        ? `✓ Hit ${data.affectedEdges?.length ?? 0} edges, ${data.affectedNodes?.length ?? 0} nodes. ${data.blocking ? 'BLOCKING' : 'Congestion only'}. Rerouted in ${data.rerouteTimeMs}ms.`
        : data.status === 'no_targets'
        ? `⊘ ${data.message}`
        : `✗ ${data.message || 'Failed'}`);
    } catch (e: any) {
      setSpatialResult(`✗ Network error: ${e.message}`);
    }
    setSpatialLoading(false);
  }, [spatialLat, spatialLon, spatialRadius, spatialSeverity]);

  // Fires spatial disruption at a chokepoint (from 3D label or HUD button)
  const handleChokepointStrike = useCallback(async (cp: Chokepoint) => {
    setQuickDeployLoading(cp.id);
    setQuickDeployResult(null);
    try {
      const res = await fetch('/api/disruptions/spatial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: cp.lat,
          lon: cp.lon,
          radiusKm: cp.radiusKm,
          severityMultiplier: 8.0,
        }),
      });
      const data = await res.json();
      setQuickDeployResult(data.status === 'success'
        ? `✓ ${cp.label}: ${data.affectedEdges?.length ?? 0} edges hit, ${data.blocking ? 'BLOCKED' : 'penalized'}. Rerouted in ${data.rerouteTimeMs}ms.`
        : `✗ ${data.message || 'No targets'}`);
    } catch (e: any) {
      setQuickDeployResult(`✗ ${e.message}`);
    }
    setQuickDeployLoading(null);
  }, []);

  const tColor = threatColor(status.threatLevel);
  const tPulse = threatPulseClass(status.threatLevel);

  return (
    <main className="relative w-full h-screen overflow-hidden bg-black text-white">
      <GlobeEngine
        onSelectVessel={setSelectedVessel}
        telemetry={telemetry}
        onChokepointTrigger={handleChokepointStrike}
      />

      {/* ── TOP LEFT: System Status HUD ── */}
      <motion.div
        initial={{ x: -100, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        className="absolute top-0 left-0 bg-black/50 backdrop-blur-xl border-b border-r border-cyan-500/20 p-5 z-10 min-w-[320px]"
      >
        <div className="flex items-center gap-4 mb-3">
          <h1 className="text-cyan-400 font-mono text-2xl font-bold tracking-[0.2em] drop-shadow-[0_0_10px_rgba(0,255,255,0.4)]">
            TensorPort
          </h1>
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${tPulse} opacity-75`} />
              <span className={`relative inline-flex rounded-full h-2 w-2 ${tPulse}`} />
            </span>
            <span className="text-[10px] font-mono tracking-widest" style={{ color: tColor }}>
              UPLINK ACTIVE
            </span>
          </div>
        </div>

        <p className="text-slate-500 text-[10px] font-mono tracking-[0.25em] uppercase mb-4">
          GLOBAL CARGO NETWORK DIGITAL TWIN
        </p>

        {/* Threat Level */}
        <div className="flex items-center gap-2 border px-3 py-2 rounded-sm mb-3" style={{ borderColor: tColor + '44', background: tColor + '11' }}>
          <ShieldAlert className="w-4 h-4" style={{ color: tColor }} />
          <span className="text-[10px] font-mono tracking-widest" style={{ color: tColor }}>
            GLOBAL THREAT: <span className="font-bold">{status.threatLabel.toUpperCase()}</span>
          </span>
        </div>

        {/* Live Metrics */}
        <div className="grid grid-cols-3 gap-2 mb-3">
          <MetricBox label="FLEET" value={String(status.globalActiveVessels)} icon={<Ship className="w-3 h-3" />} />
          <MetricBox label="ARRIVED" value={String(status.arrivedVessels)} icon={<Target className="w-3 h-3" />} />
          <MetricBox label="TICK" value={String(telemetry?.tick ?? 0)} icon={<Activity className="w-3 h-3" />} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <MetricBox label="ROUTES" value={String(status.totalRoutesComputed)} icon={<Radio className="w-3 h-3" />} />
          <MetricBox label="AVG RT" value={`${status.avgRouteTimeMs.toFixed(1)}ms`} icon={<Zap className="w-3 h-3" />} />
        </div>

        {/* Active Disruptions */}
        {status.activeDisruptions.length > 0 && (
          <div className="mt-3 border-t border-cyan-500/20 pt-3">
            <span className="text-[10px] font-mono text-red-400 tracking-widest flex items-center gap-1 mb-2">
              <AlertTriangle className="w-3 h-3" /> ACTIVE DISRUPTIONS ({status.activeDisruptionCount})
            </span>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {status.activeDisruptions.map((d, i) => (
                <div key={i} className="text-[9px] text-red-300/80 font-mono bg-red-950/30 border border-red-500/20 px-2 py-1 rounded-sm truncate">
                  {d}
                </div>
              ))}
            </div>
          </div>
        )}
      </motion.div>

      {/* ── TOP RIGHT: Quick Deploy ── */}
      <motion.div
        initial={{ x: 100, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.8, delay: 0.2, ease: 'easeOut' }}
        className="absolute top-0 right-0 bg-black/50 backdrop-blur-xl border-b border-l border-red-500/20 p-4 z-10 w-[240px]"
      >
        <h3 className="text-[10px] font-mono text-red-400 tracking-[0.2em] mb-3 flex items-center gap-2">
          <Flame className="w-3.5 h-3.5" /> QUICK DEPLOY — CHOKEPOINTS
        </h3>
        <div className="space-y-1.5">
          {CHOKEPOINTS.map(cp => (
            <motion.button
              key={cp.id}
              whileTap={{ scale: 0.95 }}
              onClick={() => handleChokepointStrike(cp)}
              disabled={quickDeployLoading === cp.id}
              className="w-full flex items-center gap-2 bg-red-950/20 border border-red-500/20 hover:border-red-500/50 hover:bg-red-950/40 text-red-300 font-mono text-[10px] tracking-widest px-3 py-1.5 rounded-sm transition-all disabled:opacity-40"
            >
              <Crosshair className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{cp.label}</span>
              {quickDeployLoading === cp.id && (
                <span className="ml-auto text-red-500 animate-pulse">●</span>
              )}
            </motion.button>
          ))}
        </div>
        {quickDeployResult && (
          <div className={`mt-2 text-[9px] font-mono px-2 py-1 rounded-sm ${
            quickDeployResult.startsWith('✓')
              ? 'text-emerald-400 bg-emerald-950/30 border border-emerald-500/20'
              : 'text-red-400 bg-red-950/30 border border-red-500/20'
          }`}>
            {quickDeployResult}
          </div>
        )}
      </motion.div>

      {/* ── Vessel Inspector ── */}
      <MicroInspector vessel={selectedVessel} onClose={() => setSelectedVessel(null)} />

      {/* ── BOTTOM: Command HUD ── */}
      <motion.div
        initial={{ y: 100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.3 }}
        className="fixed bottom-0 w-full bg-black/60 backdrop-blur-2xl border-t border-cyan-500/20 z-20"
      >
        {/* Toggle bar */}
        <button
          onClick={() => setPanelOpen(!panelOpen)}
          className="w-full flex items-center justify-center gap-2 py-1.5 text-cyan-500/60 hover:text-cyan-400 transition-colors"
        >
          <span className="text-[10px] font-mono tracking-[0.3em]">
            {panelOpen ? 'COLLAPSE' : 'COMMAND PANEL'}
          </span>
          {panelOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>

        <AnimatePresence>
          {panelOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="overflow-hidden"
            >
              <div className="flex gap-6 px-8 pb-5 pt-2">

                {/* ── Blockade Panel ── */}
                <div className="flex-1 border border-red-500/20 bg-red-950/10 rounded-sm p-4">
                  <h3 className="text-[10px] font-mono text-red-400 tracking-[0.2em] mb-3 flex items-center gap-2">
                    <Target className="w-3.5 h-3.5" /> BLOCKADE — NODE / EDGE
                  </h3>
                  <div className="flex gap-2 mb-2">
                    <input
                      type="text"
                      placeholder="Target ID (e.g. SH, SUZ-fwd)"
                      value={blockadeTarget}
                      onChange={e => setBlockadeTarget(e.target.value)}
                      className="flex-1 bg-black/60 border border-red-500/30 text-cyan-100 font-mono text-xs px-3 py-2 rounded-sm placeholder:text-slate-600 focus:outline-none focus:border-red-400"
                    />
                    <select
                      value={blockadeType}
                      onChange={e => setBlockadeType(e.target.value)}
                      className="bg-black/60 border border-red-500/30 text-cyan-100 font-mono text-xs px-2 py-2 rounded-sm focus:outline-none"
                    >
                      <option value="NODE_OR_EDGE">AUTO</option>
                      <option value="NODE">NODE</option>
                      <option value="EDGE">EDGE</option>
                    </select>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={handleBlockade}
                    disabled={blockadeLoading || !blockadeTarget.trim()}
                    className="w-full bg-red-900/40 border border-red-500/60 text-red-400 font-mono text-[11px] tracking-widest py-2 hover:bg-red-900/70 transition-all rounded-sm disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    <Send className="w-3 h-3" />
                    {blockadeLoading ? 'EXECUTING...' : 'DEPLOY BLOCKADE'}
                  </motion.button>
                  {blockadeResult && (
                    <div className={`mt-2 text-[10px] font-mono px-2 py-1 rounded-sm ${
                      blockadeResult.startsWith('✓') ? 'text-emerald-400 bg-emerald-950/30 border border-emerald-500/20' : 'text-red-400 bg-red-950/30 border border-red-500/20'
                    }`}>{blockadeResult}</div>
                  )}
                </div>

                {/* ── Spatial Disruption Panel ── */}
                <div className="flex-1 border border-amber-500/20 bg-amber-950/10 rounded-sm p-4">
                  <h3 className="text-[10px] font-mono text-amber-400 tracking-[0.2em] mb-3 flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5" /> SPATIAL DISRUPTION — LAT / LON / RADIUS
                  </h3>
                  <div className="grid grid-cols-4 gap-2 mb-2">
                    <div>
                      <label className="text-[8px] text-slate-500 font-mono">LAT</label>
                      <input type="number" step="0.1" value={spatialLat} onChange={e => setSpatialLat(e.target.value)}
                        className="w-full bg-black/60 border border-amber-500/30 text-cyan-100 font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-amber-400" />
                    </div>
                    <div>
                      <label className="text-[8px] text-slate-500 font-mono">LON</label>
                      <input type="number" step="0.1" value={spatialLon} onChange={e => setSpatialLon(e.target.value)}
                        className="w-full bg-black/60 border border-amber-500/30 text-cyan-100 font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-amber-400" />
                    </div>
                    <div>
                      <label className="text-[8px] text-slate-500 font-mono">RADIUS KM</label>
                      <input type="number" step="50" value={spatialRadius} onChange={e => setSpatialRadius(e.target.value)}
                        className="w-full bg-black/60 border border-amber-500/30 text-cyan-100 font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-amber-400" />
                    </div>
                    <div>
                      <label className="text-[8px] text-slate-500 font-mono">SEVERITY</label>
                      <input type="number" step="0.5" min="1" max="20" value={spatialSeverity} onChange={e => setSpatialSeverity(e.target.value)}
                        className="w-full bg-black/60 border border-amber-500/30 text-cyan-100 font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-amber-400" />
                    </div>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={handleSpatial}
                    disabled={spatialLoading}
                    className="w-full bg-amber-900/40 border border-amber-500/60 text-amber-400 font-mono text-[11px] tracking-widest py-2 hover:bg-amber-900/70 transition-all rounded-sm disabled:opacity-30 flex items-center justify-center gap-2"
                  >
                    <Circle className="w-3 h-3" />
                    {spatialLoading ? 'DEPLOYING...' : 'DEPLOY SPATIAL EVENT'}
                  </motion.button>
                  {spatialResult && (
                    <div className={`mt-2 text-[10px] font-mono px-2 py-1 rounded-sm ${
                      spatialResult.startsWith('✓') ? 'text-emerald-400 bg-emerald-950/30 border border-emerald-500/20'
                      : spatialResult.startsWith('⊘') ? 'text-amber-400 bg-amber-950/30 border border-amber-500/20'
                      : 'text-red-400 bg-red-950/30 border border-red-500/20'
                    }`}>{spatialResult}</div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </main>
  );
}

function MetricBox({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-cyan-950/30 border border-cyan-500/15 px-2.5 py-1.5 rounded-sm">
      <span className="block text-[8px] tracking-[0.2em] text-cyan-600/70 flex items-center gap-1">
        {icon} {label}
      </span>
      <span className="text-cyan-100 font-mono text-sm font-semibold">{value}</span>
    </div>
  );
}
