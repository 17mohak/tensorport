"use client";

import React, { useEffect, useState, useMemo } from 'react';
import * as THREE from 'three';
import { latLngToGlobe } from '@/utils/data-bridge';

const GLOBE_RADIUS = 10;

interface Node {
  id: string;
  lat?: number;
  lng?: number;
  latitude?: number;
  longitude?: number;
  lon?: number;
}

interface Edge {
  source: string;
  target: string;
}

export function Graph() {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch('/api/graph');
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.nodes)) setNodes(data.nodes);
          if (data && Array.isArray(data.edges)) setEdges(data.edges);
        }
      } catch (err) {
        console.warn('Network error fetching graph data (API may be offline):', err);
      }
    }
    fetchData();
  }, []);

  const lineGeometry = useMemo(() => {
    const positions: number[] = [];

    edges.forEach((e) => {
      const srcNode = nodes.find((n) => n.id === e.source);
      const tgtNode = nodes.find((n) => n.id === e.target);
      if (!srcNode || !tgtNode) return;

      const srcLat = srcNode.lat ?? srcNode.latitude;
      const srcLon = srcNode.lon ?? srcNode.longitude ?? srcNode.lng;
      const tgtLat = tgtNode.lat ?? tgtNode.latitude;
      const tgtLon = tgtNode.lon ?? tgtNode.longitude ?? tgtNode.lng;

      if (srcLat == null || srcLon == null || tgtLat == null || tgtLon == null) return;

      const [sx, sy, sz] = latLngToGlobe(srcLat as number, srcLon as number, GLOBE_RADIUS);
      const [tx, ty, tz] = latLngToGlobe(tgtLat as number, tgtLon as number, GLOBE_RADIUS);

      if (!Number.isFinite(sx) || !Number.isFinite(tx)) return;

      positions.push(sx, sy, sz, tx, ty, tz);
    });

    const geom = new THREE.BufferGeometry();
    const arr = new Float32Array(positions);
    geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return geom;
  }, [nodes, edges]);

  return (
    <lineSegments geometry={lineGeometry}>
      <lineBasicMaterial color="#00ffff" transparent opacity={0.3} />
    </lineSegments>
  );
}
