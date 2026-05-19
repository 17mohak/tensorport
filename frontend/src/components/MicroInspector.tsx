"use client";

import React from 'react';
import { VesselData } from './Vessels';
import { X, Navigation, TrendingUp, Clock } from 'lucide-react';

interface MicroInspectorProps {
  vessel: VesselData | null;
  onClose: () => void;
}

export function MicroInspector({ vessel, onClose }: MicroInspectorProps) {
  if (!vessel) return null;

  return (
    <div className="absolute top-4 right-4 w-80 bg-slate-900/90 backdrop-blur-md border border-slate-700 text-slate-100 rounded-lg shadow-2xl p-4 font-mono text-sm z-50">
      <div className="flex justify-between items-center mb-4 border-b border-slate-700 pb-2">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Navigation className="w-5 h-5 text-teal-400" />
          {vessel.name || `Vessel ${vessel.id.substring(0, 8)}`}
        </h2>
        <button onClick={onClose} className="hover:text-red-400 transition-colors">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-slate-800 p-2 rounded">
            <span className="block text-xs text-slate-400">LATITUDE</span>
            <span className="font-semibold">{vessel.lat.toFixed(4)}°</span>
          </div>
          <div className="bg-slate-800 p-2 rounded">
            <span className="block text-xs text-slate-400">LONGITUDE</span>
            <span className="font-semibold">{vessel.lng.toFixed(4)}°</span>
          </div>
        </div>

        <div className="bg-slate-800 p-3 rounded flex items-center gap-3">
          <TrendingUp className="w-8 h-8 text-green-400" />
          <div>
            <span className="block text-xs text-slate-400">EFFICIENCY METRIC</span>
            <span className="text-xl font-bold text-green-400">
              {vessel.efficiency ? (vessel.efficiency * 100).toFixed(1) : '92.4'}%
            </span>
          </div>
        </div>

        <div>
          <h3 className="text-xs text-slate-400 mb-2 flex items-center gap-1">
            <Clock className="w-3 h-3" /> ROUTE HISTORY
          </h3>
          <div className="h-32 overflow-y-auto bg-slate-800 rounded p-2 text-xs space-y-1">
            {vessel.routeHistory && vessel.routeHistory.length > 0 ? (
              vessel.routeHistory.map((pt, i) => (
                <div key={i} className="flex justify-between border-b border-slate-700/50 pb-1">
                  <span>{new Date(pt.timestamp || Date.now()).toLocaleTimeString()}</span>
                  <span className="text-slate-400">{pt.lat.toFixed(2)}, {pt.lng.toFixed(2)}</span>
                </div>
              ))
            ) : (
              <div className="text-slate-500 italic text-center mt-10">No recent history</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
