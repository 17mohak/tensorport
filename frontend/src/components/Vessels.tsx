"use client";

import React, { useRef, useEffect, useState, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, ThreeEvent } from '@react-three/fiber';

const GLOBE_RADIUS = 10;
const MAX_VESSELS = 20000;

function latLngToVector3(lat: number, lng: number, radius = GLOBE_RADIUS) {
  const latRad = lat * (Math.PI / 180);
  const lonRad = lng * (Math.PI / 180);
  const x = radius * Math.cos(latRad) * Math.sin(lonRad);
  const y = radius * Math.sin(latRad);
  const z = radius * Math.cos(latRad) * Math.cos(lonRad);
  return new THREE.Vector3(x, y, z);
}

export interface VesselData {
  id: string;
  lat: number;
  lng: number;
  routeHistory?: any[];
  efficiency?: number;
  name?: string;
}

export function Vessels({ onSelectVessel }: { onSelectVessel: (data: VesselData | null) => void }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  
  // A map to store active vessels and their matrix indices
  const vesselMap = useRef(new Map<string, number>());
  const vesselDataList = useRef<(VesselData | null)[]>(new Array(MAX_VESSELS).fill(null));
  const nextIndex = useRef(0);
  
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    // Hide all instances initially
    if (meshRef.current) {
      const emptyMatrix = new THREE.Matrix4().scale(new THREE.Vector3(0, 0, 0));
      for (let i = 0; i < MAX_VESSELS; i++) {
        meshRef.current.setMatrixAt(i, emptyMatrix);
      }
      meshRef.current.instanceMatrix.needsUpdate = true;
    }

    const eventSource = new EventSource('http://localhost:8080/api/vessels/stream');

    eventSource.onmessage = (event) => {
      try {
        if (!event.data) return;
        const data = JSON.parse(event.data);
        if (!data) return;
        
        const vessels: VesselData[] = Array.isArray(data) ? data : (data.vessels || [data]);
        
        let needsUpdate = false;
        
        vessels.forEach((v) => {
          let idx = vesselMap.current.get(v.id);
          if (idx === undefined) {
            idx = nextIndex.current;
            vesselMap.current.set(v.id, idx);
            nextIndex.current = (nextIndex.current + 1) % MAX_VESSELS;
          }
          
          vesselDataList.current[idx] = { ...vesselDataList.current[idx], ...v };
          
          const pos = latLngToVector3(v.lat, v.lng);
          dummy.position.copy(pos);
          dummy.lookAt(new THREE.Vector3(0, 0, 0)); // Orient to center
          dummy.updateMatrix();
          
          if (meshRef.current) {
            meshRef.current.setMatrixAt(idx, dummy.matrix);
            needsUpdate = true;
          }
        });
        
        if (needsUpdate && meshRef.current) {
          meshRef.current.instanceMatrix.needsUpdate = true;
        }
      } catch (err) {
        console.error('Error parsing SSE data', err);
      }
    };

    return () => {
      eventSource.close();
    };
  }, [dummy]);

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined) {
      const data = vesselDataList.current[e.instanceId];
      if (data) {
        onSelectVessel(data);
      }
    }
  };

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, MAX_VESSELS]}
      onPointerDown={handlePointerDown}
    >
      <coneGeometry args={[0.05, 0.15, 4]} />
      <meshBasicMaterial color="#00ffcc" />
    </instancedMesh>
  );
}
