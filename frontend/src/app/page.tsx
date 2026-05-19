"use client";

import React, { useState } from 'react';
import { GlobeEngine } from '../components/GlobeEngine';
import { MicroInspector } from '../components/MicroInspector';
import { VesselData } from '../components/Vessels';

export default function Home() {
  const [selectedVessel, setSelectedVessel] = useState<VesselData | null>(null);

  return (
    <main className="relative w-full h-screen overflow-hidden bg-black text-white">
      {/* 3D Canvas Background */}
      <GlobeEngine onSelectVessel={setSelectedVessel} />

      {/* Header Overlay */}
      <div className="absolute top-0 left-0 p-6 pointer-events-none z-10">
        <h1 className="text-3xl font-black tracking-tighter bg-clip-text text-transparent bg-gradient-to-r from-teal-400 to-blue-500">
          TensorPort
        </h1>
        <p className="text-slate-400 font-mono text-sm mt-1">Global Cargo Network Overlay</p>
      </div>

      {/* Interactive UI Layers */}
      <MicroInspector 
        vessel={selectedVessel} 
        onClose={() => setSelectedVessel(null)} 
      />
    </main>
  );
}
