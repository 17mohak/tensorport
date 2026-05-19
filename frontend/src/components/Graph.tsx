"use client";

import React, { useEffect, useState, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';

const GLOBE_RADIUS = 10;

function latLngToVector3(lat: number, lng: number, radius = GLOBE_RADIUS) {
  const latRad = lat * (Math.PI / 180);
  const lonRad = lng * (Math.PI / 180);
  const x = radius * Math.cos(latRad) * Math.sin(lonRad);
  const y = radius * Math.sin(latRad);
  const z = radius * Math.cos(latRad) * Math.cos(lonRad);
  return new THREE.Vector3(x, y, z);
}

interface Node {
  id: string;
  lat: number;
  lng: number;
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
        const res = await fetch('http://localhost:8080/api/graph');
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.nodes)) {
            setNodes(data.nodes);
          }
          if (data && Array.isArray(data.edges)) {
            setEdges(data.edges);
          }
        }
      } catch (err) {
        console.error('Error fetching graph data', err);
      }
    }
    fetchData();
  }, []);

  const lines = useMemo(() => {
    const nodeMap = new Map<string, THREE.Vector3>();
    nodes.forEach(n => {
      nodeMap.set(n.id, latLngToVector3(n.lat, n.lng));
    });

    const segments: THREE.Vector3[][] = [];
    edges.forEach(e => {
      const src = nodeMap.get(e.source);
      const tgt = nodeMap.get(e.target);
      if (src && tgt) {
        // Simple straight lines between ports, curved lines could be done via splines but straight is faster for many
        segments.push([src, tgt]);
      }
    });
    return segments;
  }, [nodes, edges]);

  return (
    <group>
      {nodes.map(n => {
        const pos = latLngToVector3(n.lat, n.lng);
        return (
          <mesh key={n.id} position={pos}>
            <sphereGeometry args={[0.08, 8, 8]} />
            <meshBasicMaterial color="#ff0055" />
          </mesh>
        );
      })}
      
      {lines.map((points, i) => (
        <Line 
          key={i} 
          points={points} 
          color="#ffffff" 
          opacity={0.15} 
          transparent 
          lineWidth={0.5} 
        />
      ))}
    </group>
  );
}
