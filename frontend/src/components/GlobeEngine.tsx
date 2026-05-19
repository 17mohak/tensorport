"use client";

import React from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { Vessels, VesselData } from './Vessels';
import { Graph } from './Graph';

export function GlobeEngine({ onSelectVessel }: { onSelectVessel: (data: VesselData | null) => void }) {
  return (
    <div className="absolute inset-0 bg-black">
      <Canvas camera={{ position: [0, 0, 25], fov: 45 }}>
        <ambientLight intensity={0.5} />
        <directionalLight position={[10, 10, 10]} intensity={1} />
        
        <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
        
        {/* The Earth Sphere */}
        <mesh>
          <sphereGeometry args={[9.95, 64, 64]} />
          <meshStandardMaterial 
            color="#0a192f" 
            transparent
            opacity={0.9}
            wireframe
          />
        </mesh>

        <Graph />
        <Vessels onSelectVessel={onSelectVessel} />

        <OrbitControls 
          enablePan={false} 
          minDistance={12} 
          maxDistance={40} 
        />
      </Canvas>
    </div>
  );
}
