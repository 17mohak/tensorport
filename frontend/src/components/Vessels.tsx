"use client";

import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import * as THREE from 'three';
import { useFrame, ThreeEvent } from '@react-three/fiber';
import {
  GlobalTelemetry, VesselTelemetry, SystemStatus,
  parseGlobalTelemetry, latLngToGlobe, parseSystemStatus
} from '@/utils/data-bridge';

const GLOBE_RADIUS = 10;
const MAX_PER_CLASS = 512;
const LERP_FACTOR = 0.08;
const LOD_DISTANCE_SQ = 18 * 18;

export interface VesselData {
  id: string;
  lat: number;
  lng: number;
  bearing: number;
  effectiveSpeed: number;
  baseSpeed: number;
  weatherModifier: number;
  weatherCondition: string;
  congestionSlowdown: number;
  etaSeconds: number;
  distanceRemainingNM: number;
  arrived: boolean;
  name: string;
  destinationNodeId: string;
  currentNodeId: string;
  routePath: string[];
  vesselClass: string;
  cargoType: string;
  cargoValueUSD: number;
  fuelTonsPerDay: number;
}

interface VesselInternal {
  serverLat: number;
  serverLon: number;
  serverBearing: number;
  serverSpeed: number;
  currentLat: number;
  currentLon: number;
  currentBearing: number;
  prevBearing: number;
  bankAngle: number;
  data: VesselData;
  lastUpdateTime: number;
  classKey: string;
  classIdx: number;
}

type ClassKey = 'ULCV' | 'VLCC' | 'DRY_BULK' | 'FEEDER';

const CLASS_COLORS: Record<ClassKey, { hull: string; emissive: string }> = {
  ULCV:     { hull: '#7799bb', emissive: '#334466' },
  VLCC:     { hull: '#887766', emissive: '#443322' },
  DRY_BULK: { hull: '#668877', emissive: '#223344' },
  FEEDER:   { hull: '#aa9988', emissive: '#554433' },
};

function createClassGeometry(classKey: ClassKey): THREE.BufferGeometry {
  let hull: THREE.BufferGeometry;
  let bridge: THREE.BufferGeometry;
  let bow: THREE.BufferGeometry;

  switch (classKey) {
    case 'ULCV':
      hull = new THREE.BoxGeometry(0.06, 0.025, 0.28);
      bridge = new THREE.BoxGeometry(0.05, 0.035, 0.06);
      bridge.translate(0, 0.03, -0.09);
      bow = new THREE.ConeGeometry(0.03, 0.08, 4);
      bow.rotateX(-Math.PI / 2);
      bow.translate(0, 0.008, 0.18);
      break;
    case 'VLCC':
      hull = new THREE.BoxGeometry(0.09, 0.03, 0.24);
      bridge = new THREE.BoxGeometry(0.04, 0.04, 0.05);
      bridge.translate(0, 0.035, -0.08);
      bow = new THREE.ConeGeometry(0.045, 0.07, 4);
      bow.rotateX(-Math.PI / 2);
      bow.translate(0, 0.01, 0.155);
      break;
    case 'DRY_BULK':
      hull = new THREE.BoxGeometry(0.07, 0.022, 0.22);
      bridge = new THREE.BoxGeometry(0.04, 0.03, 0.045);
      bridge.translate(0, 0.026, -0.075);
      bow = new THREE.ConeGeometry(0.035, 0.065, 4);
      bow.rotateX(-Math.PI / 2);
      bow.translate(0, 0.006, 0.1425);
      break;
    default: // FEEDER
      hull = new THREE.BoxGeometry(0.045, 0.018, 0.15);
      bridge = new THREE.BoxGeometry(0.03, 0.025, 0.035);
      bridge.translate(0, 0.02, -0.05);
      bow = new THREE.ConeGeometry(0.022, 0.05, 4);
      bow.rotateX(-Math.PI / 2);
      bow.translate(0, 0.005, 0.10);
      break;
  }

  const parts = [hull, bridge, bow];
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.getAttribute('position').count;
    totalIdx += p.getIndex()!.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array(totalIdx);
  let vOff = 0, pOff = 0, iOff = 0;

  for (const p of parts) {
    const pos = p.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      positions[pOff++] = pos.getX(i);
      positions[pOff++] = pos.getY(i);
      positions[pOff++] = pos.getZ(i);
    }
    const idx = p.getIndex()!;
    for (let i = 0; i < idx.count; i++) {
      indices[iOff++] = idx.getX(i) + vOff;
    }
    vOff += pos.count;
    p.dispose();
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

// ── SSE Telemetry Hook ───────────────────────────────────────────

export function useTelemetryStream() {
  const [telemetry, setTelemetry] = useState<GlobalTelemetry | null>(null);
  const [status, setStatus] = useState<SystemStatus>(parseSystemStatus(null));

  useEffect(() => {
    const es = new EventSource('/api/vessels/stream');

    const onTelemetry = (event: MessageEvent) => {
      try {
        const raw = JSON.parse(event.data);
        const parsed = parseGlobalTelemetry(raw);
        if (parsed) {
          setTelemetry(parsed);
          setStatus(parsed.systemStatus);
        }
      } catch (err) {
        console.error('[DataBridge] Parse error:', err);
      }
    };

    es.addEventListener('telemetry', onTelemetry);
    es.onmessage = (event: MessageEvent) => {
      try {
        const raw = JSON.parse(event.data);
        const parsed = parseGlobalTelemetry(raw);
        if (parsed) {
          setTelemetry(parsed);
          setStatus(parsed.systemStatus);
        }
      } catch { /* ignore unparseable */ }
    };

    es.onerror = () => {
      console.warn('[DataBridge] SSE connection error — will auto-reconnect');
    };

    return () => es.close();
  }, []);

  return { telemetry, status };
}

// ── LOD Far-field Points ─────────────────────────────────────────

function FarFieldPoints({ positions }: { positions: Float32Array }) {
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return g;
  }, [positions]);

  return (
    <points geometry={geom}>
      <pointsMaterial color="#66ddff" size={2.5} sizeAttenuation={false} transparent opacity={0.8} />
    </points>
  );
}

// ── Single Class Mesh ────────────────────────────────────────────

function ClassMesh({
  classKey,
  meshRef,
}: {
  classKey: ClassKey;
  meshRef: React.RefObject<THREE.InstancedMesh | null>;
}) {
  const geom = useMemo(() => createClassGeometry(classKey), [classKey]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({
    color: CLASS_COLORS[classKey].hull,
    emissive: CLASS_COLORS[classKey].emissive,
    emissiveIntensity: 0.4,
    metalness: 0.7,
    roughness: 0.35,
  }), [classKey]);

  useEffect(() => {
    if (meshRef.current) {
      meshRef.current.name = classKey;
      const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < MAX_PER_CLASS; i++) {
        meshRef.current.setMatrixAt(i, zeroMat);
      }
      meshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [meshRef, classKey]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[geom, mat, MAX_PER_CLASS]}
      count={MAX_PER_CLASS}
      name={classKey}
    />
  );
}

// ── Vessels Component ────────────────────────────────────────────

export function Vessels({
  onSelectVessel,
  telemetry,
}: {
  onSelectVessel: (data: VesselData | null) => void;
  telemetry: GlobalTelemetry | null;
}) {
  const ulcvRef = useRef<THREE.InstancedMesh>(null);
  const vlccRef = useRef<THREE.InstancedMesh>(null);
  const bulkRef = useRef<THREE.InstancedMesh>(null);
  const feederRef = useRef<THREE.InstancedMesh>(null);

  const meshRefs: Record<ClassKey, React.RefObject<THREE.InstancedMesh | null>> = useMemo(() => ({
    ULCV: ulcvRef,
    VLCC: vlccRef,
    DRY_BULK: bulkRef,
    FEEDER: feederRef,
  }), []);

  const vesselMap = useRef(new Map<string, VesselInternal>());
  const classCounters = useRef<Record<ClassKey, number>>({ ULCV: 0, VLCC: 0, DRY_BULK: 0, FEEDER: 0 });
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const farFieldRef = useRef<Float32Array>(new Float32Array(0));
  const [farFieldPositions, setFarFieldPositions] = useState<Float32Array>(new Float32Array(0));

  useEffect(() => {
    if (!telemetry) return;
    const now = performance.now();

    for (const [id, vt] of Object.entries(telemetry.fleet)) {
      const existing = vesselMap.current.get(id);

      const vesselData: VesselData = {
        id: vt.vesselId,
        lat: vt.lat,
        lng: vt.lon,
        bearing: vt.bearing,
        effectiveSpeed: vt.effectiveSpeed,
        baseSpeed: vt.baseSpeed,
        weatherModifier: vt.weatherModifier,
        weatherCondition: vt.weatherCondition,
        congestionSlowdown: vt.congestionSlowdown,
        etaSeconds: vt.etaSeconds,
        distanceRemainingNM: vt.distanceRemainingNM,
        arrived: vt.arrived,
        name: vt.vesselName,
        destinationNodeId: vt.destinationNodeId,
        currentNodeId: vt.currentNodeId,
        routePath: vt.routePath,
        vesselClass: vt.vesselClass ?? 'ULCV',
        cargoType: vt.cargoType ?? '',
        cargoValueUSD: vt.cargoValueUSD ?? 0,
        fuelTonsPerDay: vt.fuelTonsPerDay ?? 0,
      };

      const classKey = (vt.vesselClass ?? 'ULCV') as ClassKey;

      if (existing) {
        existing.serverLat = vt.lat;
        existing.serverLon = vt.lon;
        existing.prevBearing = existing.serverBearing;
        existing.serverBearing = vt.bearing;
        existing.serverSpeed = vt.effectiveSpeed;
        existing.data = vesselData;
        existing.lastUpdateTime = now;
      } else {
        let classIdx = classCounters.current[classKey];
        if (classIdx >= MAX_PER_CLASS) continue;
        classCounters.current[classKey]++;

        vesselMap.current.set(id, {
          serverLat: vt.lat,
          serverLon: vt.lon,
          serverBearing: vt.bearing,
          serverSpeed: vt.effectiveSpeed,
          currentLat: vt.lat,
          currentLon: vt.lon,
          currentBearing: vt.bearing,
          prevBearing: vt.bearing,
          bankAngle: 0,
          data: vesselData,
          lastUpdateTime: now,
          classKey,
          classIdx,
        });
      }
    }
  }, [telemetry]);

  useFrame(({ camera }, delta) => {
    const clamped = Math.min(delta, 0.05);
    const alpha = 1 - Math.pow(1 - LERP_FACTOR, clamped * 60);
    const now = performance.now();
    const camPos = camera.position;

    const classUpdates: Record<ClassKey, boolean> = { ULCV: false, VLCC: false, DRY_BULK: false, FEEDER: false };
    const farPoints: number[] = [];

    vesselMap.current.forEach((vi) => {
      const dt = Math.min((now - vi.lastUpdateTime) / 1000, 2.0);
      const speedDegPerSec = (vi.serverSpeed / 3600) * (1 / 60);
      const bearingRad = vi.serverBearing * (Math.PI / 180);
      const targetLat = vi.serverLat + Math.cos(bearingRad) * speedDegPerSec * dt;
      const targetLon = vi.serverLon + Math.sin(bearingRad) * speedDegPerSec * dt;

      vi.currentLat += (targetLat - vi.currentLat) * alpha;
      vi.currentLon += (targetLon - vi.currentLon) * alpha;

      let bearingDiff = vi.serverBearing - vi.currentBearing;
      if (bearingDiff > 180) bearingDiff -= 360;
      if (bearingDiff < -180) bearingDiff += 360;
      vi.currentBearing += bearingDiff * alpha;

      const bearingDelta = vi.serverBearing - vi.prevBearing;
      const targetBank = Math.max(-0.35, Math.min(0.35, bearingDelta * 0.08));
      vi.bankAngle += (targetBank - vi.bankAngle) * alpha * 0.5;

      const [x, y, z] = latLngToGlobe(vi.currentLat, vi.currentLon, GLOBE_RADIUS + 0.05);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

      const dx = x - camPos.x, dy = y - camPos.y, dz = z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq > LOD_DISTANCE_SQ) {
        farPoints.push(x, y, z);
        const meshRef = meshRefs[vi.classKey as ClassKey];
        if (meshRef.current) {
          dummy.position.set(0, 0, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          meshRef.current.setMatrixAt(vi.classIdx, dummy.matrix);
          classUpdates[vi.classKey as ClassKey] = true;
        }
        return;
      }

      dummy.position.set(x, y, z);
      dummy.lookAt(0, 0, 0);
      dummy.rotateX(-Math.PI / 2);
      dummy.rotateZ(-vi.currentBearing * (Math.PI / 180));
      dummy.rotateX(vi.bankAngle);

      const scale = vi.data.arrived ? 3.0 : 6.0;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();

      const meshRef = meshRefs[vi.classKey as ClassKey];
      if (meshRef.current) {
        meshRef.current.setMatrixAt(vi.classIdx, dummy.matrix);
        classUpdates[vi.classKey as ClassKey] = true;
      }
    });

    for (const key of Object.keys(classUpdates) as ClassKey[]) {
      if (classUpdates[key]) {
        const mesh = meshRefs[key].current;
        if (mesh) mesh.instanceMatrix.needsUpdate = true;
      }
    }

    const newFar = new Float32Array(farPoints);
    if (newFar.length !== farFieldRef.current.length || newFar.some((v, i) => Math.abs(v - farFieldRef.current[i]) > 0.01)) {
      farFieldRef.current = newFar;
      setFarFieldPositions(newFar);
    }
  });

  const handleClick = useCallback((e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined) {
      const classKey = (e.object as THREE.InstancedMesh).name as ClassKey;
      for (const vi of vesselMap.current.values()) {
        if (vi.classKey === classKey && vi.classIdx === e.instanceId) {
          onSelectVessel(vi.data);
          return;
        }
      }
    }
  }, [onSelectVessel]);

  return (
    <group>
      <group onPointerDown={handleClick}>
        <ClassMesh classKey="ULCV" meshRef={ulcvRef} />
        <ClassMesh classKey="VLCC" meshRef={vlccRef} />
        <ClassMesh classKey="DRY_BULK" meshRef={bulkRef} />
        <ClassMesh classKey="FEEDER" meshRef={feederRef} />
      </group>
      {farFieldPositions.length > 0 && <FarFieldPoints positions={farFieldPositions} />}
    </group>
  );
}
