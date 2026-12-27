"use client";

import React from 'react';
import { VesselData } from './Vessels';
import { X, Navigation, Compass, Activity, Wind, Anchor, Gauge, Package, Fuel } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface MicroInspectorProps {
  vessel: VesselData | null;
  onClose: () => void;
}

function StatBox({ label, value, icon, color = 'cyan' }: { label: string; value: string; icon: React.ReactNode; color?: string }) {
  const borderColor = color === 'red' ? 'border-red-500/30' : color === 'emerald' ? 'border-emerald-500/30' : 'border-cyan-500/20';
  const bgColor = color === 'red' ? 'bg-red-950/40' : color === 'emerald' ? 'bg-emerald-950/40' : 'bg-cyan-950/40';
  const labelColor = color === 'red' ? 'text-red-500/80' : color === 'emerald' ? 'text-emerald-500/80' : 'text-cyan-600/80';
  const valueColor = color === 'red' ? 'text-red-300' : color === 'emerald' ? 'text-emerald-300' : 'text-cyan-100';

  return (
    <div className={`${bgColor} border ${borderColor} p-2 rounded-sm`}>
      <span className={`block text-[10px] tracking-wider ${labelColor} flex items-center gap-1`}>
        {icon} {label}
      </span>
      <span className={`font-bold ${valueColor} text-sm`}>{value}</span>
    </div>
  );
}

export function MicroInspector({ vessel, onClose }: MicroInspectorProps) {
  return (
    <AnimatePresence>
      {vessel && (
        <motion.div
          key={vessel.id}
          initial={{ x: 100, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 100, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          className="absolute top-4 right-4 w-80 bg-black/60 backdrop-blur-xl border border-cyan-500/30 text-cyan-50 rounded-sm shadow-[0_0_20px_rgba(0,255,255,0.15)] p-4 font-mono text-sm z-50"
        >
          <div className="flex justify-between items-center mb-4 border-b border-cyan-500/30 pb-2">
            <h2 className="text-lg font-bold flex items-center gap-2 text-cyan-400 drop-shadow-[0_0_5px_rgba(0,255,255,0.5)]">
              <Navigation className="w-5 h-5" />
              {vessel.name || `ID: ${vessel.id.substring(0, 8).toUpperCase()}`}
            </h2>
            <button onClick={onClose} className="hover:text-cyan-300 transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-3">
            {/* Vessel Class Badge */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono tracking-widest px-2 py-1 rounded-sm border border-cyan-500/30 bg-cyan-950/30 text-cyan-300">
                {vessel.vesselClass || 'ULCV'}
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {vessel.cargoType || 'General'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <StatBox label="CARGO VALUE" value={formatUSD(vessel.cargoValueUSD)} icon={<Package className="w-3 h-3" />} />
              <StatBox label="FUEL BURN" value={`${vessel.fuelTonsPerDay?.toFixed(0) ?? '—'} T/DAY`} icon={<Fuel className="w-3 h-3" />} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <StatBox label="LATITUDE" value={`${vessel.lat.toFixed(4)}°`} icon={<Compass className="w-3 h-3" />} />
              <StatBox label="LONGITUDE" value={`${vessel.lng.toFixed(4)}°`} icon={<Compass className="w-3 h-3" />} />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <StatBox label="SPEED" value={`${vessel.effectiveSpeed.toFixed(1)} KTS`} icon={<Gauge className="w-3 h-3" />} />
              <StatBox label="BEARING" value={`${vessel.bearing.toFixed(0)}°`} icon={<Compass className="w-3 h-3" />} />
              <StatBox
                label="WEATHER"
                value={`${((vessel.weatherModifier - 1) * 100).toFixed(0)}%`}
                icon={<Wind className="w-3 h-3" />}
                color={vessel.weatherModifier < 0.95 ? 'red' : 'emerald'}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <StatBox
                label="CONGESTION"
                value={`${(vessel.congestionSlowdown * 100).toFixed(0)}%`}
                icon={<Activity className="w-3 h-3" />}
                color={vessel.congestionSlowdown > 0.3 ? 'red' : 'emerald'}
              />
              <StatBox label="ETA" value={formatEta(vessel.etaSeconds)} icon={<Anchor className="w-3 h-3" />} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <StatBox label="DEST" value={vessel.destinationNodeId || 'N/A'} icon={<Navigation className="w-3 h-3" />} />
              <StatBox label="REMAIN" value={`${vessel.distanceRemainingNM.toFixed(0)} NM`} icon={<Activity className="w-3 h-3" />} />
            </div>

            <div className={`text-xs px-3 py-2 rounded-sm border ${
              vessel.arrived
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-400'
                : vessel.congestionSlowdown > 0.4
                ? 'bg-red-950/40 border-red-500/30 text-red-400'
                : 'bg-cyan-950/40 border-cyan-500/30 text-cyan-400'
            }`}>
              <span className="font-bold tracking-widest">
                {vessel.arrived ? '✓ ARRIVED' : vessel.weatherCondition}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${m}m`;
}

function formatUSD(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '—';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(0)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}
