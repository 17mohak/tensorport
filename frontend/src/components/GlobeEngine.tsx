"use client";

import React, { Suspense, useCallback, useState, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Stars, Html } from '@react-three/drei';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { Vessels, VesselData } from './Vessels';
import { Graph } from './Graph';
import { GlobalTelemetry, latLngToGlobe } from '@/utils/data-bridge';

function Earth() {
  return (
    <group>
      <mesh rotation-y={-Math.PI / 2}>
        <sphereGeometry args={[10, 64, 64]} />
        <meshStandardMaterial color="#020205" roughness={0.8} metalness={0.1} />
      </mesh>

      <mesh scale={[1.1, 1.1, 1.1]}>
        <sphereGeometry args={[10, 64, 64]} />
        <meshBasicMaterial
          color="#0055ff"
          transparent
          opacity={0.15}
          blending={THREE.AdditiveBlending}
          side={THREE.BackSide}
        />
      </mesh>
    </group>
  );
}

// ── Chokepoint 3D Labels ─────────────────────────────────────────

interface Chokepoint {
  id: string;
  label: string;
  lat: number;
  lon: number;
  radiusKm: number;
}

const CHOKEPOINTS: Chokepoint[] = [
  { id: 'SUZ', label: 'SUEZ CANAL', lat: 30.46, lon: 32.35, radiusKm: 200 },
  { id: 'PAN', label: 'PANAMA CANAL', lat: 9.08, lon: -79.68, radiusKm: 200 },
  { id: 'HMZ', label: 'STRAIT OF HORMUZ', lat: 26.57, lon: 56.25, radiusKm: 300 },
  { id: 'MAL', label: 'MALACCA STRAIT', lat: 2.50, lon: 101.80, radiusKm: 300 },
  { id: 'BAB', label: 'BAB EL-MANDEB', lat: 12.58, lon: 43.33, radiusKm: 250 },
];

function PulsingRing({ position }: { position: [number, number, number] }) {
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (ringRef.current) {
      const mat = ringRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.25 + Math.sin(performance.now() * 0.004) * 0.2;
      ringRef.current.rotation.z += delta * 0.3;
    }
  });

  return (
    <mesh ref={ringRef} position={position} rotation-x={Math.PI / 2}>
      <ringGeometry args={[0.08, 0.14, 24]} />
      <meshBasicMaterial color="#ff3366" transparent opacity={0.4} side={THREE.DoubleSide} />
    </mesh>
  );
}

function ChokepointLabel({
  cp,
  onTrigger
}: {
  cp: Chokepoint;
  onTrigger: (cp: Chokepoint) => void;
}) {
  const [x, y, z] = latLngToGlobe(cp.lat, cp.lon, 10.3);
  const [hover, setHover] = useState(false);

  return (
    <group position={[x, y, z]}>
      <mesh>
        <sphereGeometry args={[0.06, 12, 12]} />
        <meshBasicMaterial color="#ff3366" transparent opacity={0.9} />
      </mesh>
      <PulsingRing position={[0, 0, 0]} />

      <Html
        center
        distanceFactor={15}
        style={{ pointerEvents: 'auto', userSelect: 'none' }}
      >
        <button
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onClick={(e) => {
            e.stopPropagation();
            onTrigger(cp);
          }}
          style={{
            background: hover ? 'rgba(255,51,102,0.25)' : 'rgba(0,0,0,0.6)',
            border: `1px solid ${hover ? '#ff3366' : 'rgba(255,51,102,0.4)'}`,
            color: hover ? '#ff6699' : '#ff3366',
            fontFamily: 'monospace',
            fontSize: '9px',
            letterSpacing: '0.15em',
            padding: '3px 8px',
            borderRadius: '2px',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            backdropFilter: 'blur(8px)',
            boxShadow: hover ? '0 0 12px rgba(255,51,102,0.4)' : '0 0 6px rgba(255,51,102,0.15)',
            transition: 'all 0.2s ease',
            transform: 'translateY(-18px)',
          }}
        >
          {cp.label}
        </button>
      </Html>
    </group>
  );
}

export function GlobeEngine({
  onSelectVessel,
  telemetry,
  onChokepointTrigger,
}: {
  onSelectVessel: (data: VesselData | null) => void;
  telemetry: GlobalTelemetry | null;
  onChokepointTrigger?: (cp: Chokepoint) => void;
}) {
  const handleTrigger = useCallback((cp: Chokepoint) => {
    onChokepointTrigger?.(cp);
  }, [onChokepointTrigger]);

  return (
    <div className="absolute inset-0" style={{ background: '#020204' }}>
      <Canvas
        camera={{ position: [0, 0, 25], fov: 45 }}
        gl={{ antialias: true, toneMapping: THREE.NoToneMapping }}
      >
        <ambientLight intensity={0.15} />
        <directionalLight position={[15, 8, 10]} intensity={0.6} color="#8899bb" />
        <directionalLight position={[-20, -5, -15]} intensity={0.3} color="#334466" />

        <Stars radius={200} depth={80} count={8000} factor={5} saturation={0} fade speed={0.5} />

        <Suspense fallback={null}>
          <Earth />
        </Suspense>

        <Graph />
        <Vessels onSelectVessel={onSelectVessel} telemetry={telemetry} />

        {CHOKEPOINTS.map(cp => (
          <ChokepointLabel key={cp.id} cp={cp} onTrigger={handleTrigger} />
        ))}

        <EffectComposer>
          <Bloom
            luminanceThreshold={0.5}
            luminanceSmoothing={0.4}
            mipmapBlur
            intensity={1.5}
          />
          <Vignette eskil={false} offset={0.2} darkness={0.8} />
        </EffectComposer>

        <OrbitControls
          enablePan={false}
          minDistance={12}
          maxDistance={50}
          enableDamping
          dampingFactor={0.05}
          rotateSpeed={0.5}
        />
      </Canvas>
    </div>
  );
}

export { CHOKEPOINTS };
export type { Chokepoint };
