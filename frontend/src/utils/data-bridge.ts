/**
 * TensorPort Data Bridge — strict-typed SSE → WebGL pipeline.
 * Aggressively guards against NaN to prevent WebGL crashes.
 */

// ── Strict TypeScript Interfaces ─────────────────────────────────

export interface SystemStatus {
  threatLevel: string;
  threatLabel: string;
  activeDisruptions: string[];
  activeDisruptionCount: number;
  globalActiveVessels: number;
  arrivedVessels: number;
  totalRoutesComputed: number;
  avgRouteTimeMs: number;
}

export interface VesselTelemetry {
  vesselId: string;
  vesselName: string;
  lat: number;
  lon: number;
  bearing: number;
  effectiveSpeed: number;
  baseSpeed: number;
  weatherModifier: number;
  weatherCondition: string;
  congestionSlowdown: number;
  currentLeg: number;
  legProgress: number;
  distanceTravelledNM: number;
  distanceRemainingNM: number;
  etaSeconds: number;
  arrived: boolean;
  currentNodeId: string;
  destinationNodeId: string;
  routePath: string[];
  vesselClass: string;
  cargoType: string;
  cargoValueUSD: number;
  fuelTonsPerDay: number;
}

export interface GlobalTelemetry {
  systemStatus: SystemStatus;
  fleet: Record<string, VesselTelemetry>;
  tick: number;
  timestamp: string;
}

// ── Safe Number Parsing ──────────────────────────────────────────

function safeNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function safeStr(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return fallback;
  return String(v);
}

function safeBool(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v;
  return fallback;
}

function safeArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(x => safeStr(x));
  return [];
}

// ── Parse Functions ──────────────────────────────────────────────

export function parseSystemStatus(raw: any): SystemStatus {
  if (!raw || typeof raw !== 'object') {
    return {
      threatLevel: 'DEFCON_5', threatLabel: 'All Clear',
      activeDisruptions: [], activeDisruptionCount: 0,
      globalActiveVessels: 0, arrivedVessels: 0,
      totalRoutesComputed: 0, avgRouteTimeMs: 0,
    };
  }
  return {
    threatLevel: safeStr(raw.threatLevel, 'DEFCON_5'),
    threatLabel: safeStr(raw.threatLabel, 'All Clear'),
    activeDisruptions: safeArr(raw.activeDisruptions),
    activeDisruptionCount: safeNum(raw.activeDisruptionCount),
    globalActiveVessels: safeNum(raw.globalActiveVessels),
    arrivedVessels: safeNum(raw.arrivedVessels),
    totalRoutesComputed: safeNum(raw.totalRoutesComputed),
    avgRouteTimeMs: safeNum(raw.avgRouteTimeMs),
  };
}

export function parseVesselTelemetry(raw: any): VesselTelemetry {
  return {
    vesselId: safeStr(raw?.vesselId, 'UNKNOWN'),
    vesselName: safeStr(raw?.vesselName, 'Unknown Vessel'),
    lat: safeNum(raw?.lat),
    lon: safeNum(raw?.lon),
    bearing: safeNum(raw?.bearing),
    effectiveSpeed: safeNum(raw?.effectiveSpeed),
    baseSpeed: safeNum(raw?.baseSpeed),
    weatherModifier: safeNum(raw?.weatherModifier, 1),
    weatherCondition: safeStr(raw?.weatherCondition, 'Clear'),
    congestionSlowdown: safeNum(raw?.congestionSlowdown),
    currentLeg: safeNum(raw?.currentLeg),
    legProgress: safeNum(raw?.legProgress),
    distanceTravelledNM: safeNum(raw?.distanceTravelledNM),
    distanceRemainingNM: safeNum(raw?.distanceRemainingNM),
    etaSeconds: safeNum(raw?.etaSeconds),
    arrived: safeBool(raw?.arrived),
    currentNodeId: safeStr(raw?.currentNodeId),
    destinationNodeId: safeStr(raw?.destinationNodeId),
    routePath: safeArr(raw?.routePath),
    vesselClass: safeStr(raw?.vesselClass, 'ULCV'),
    cargoType: safeStr(raw?.cargoType, ''),
    cargoValueUSD: safeNum(raw?.cargoValueUSD),
    fuelTonsPerDay: safeNum(raw?.fuelTonsPerDay),
  };
}

export function parseGlobalTelemetry(raw: any): GlobalTelemetry | null {
  if (!raw || typeof raw !== 'object') return null;

  const fleet: Record<string, VesselTelemetry> = {};
  if (raw.fleet && typeof raw.fleet === 'object') {
    for (const [id, v] of Object.entries(raw.fleet)) {
      const parsed = parseVesselTelemetry(v);
      // Final NaN guard — if coords are still bad, default to 0,0
      if (!Number.isFinite(parsed.lat)) parsed.lat = 0;
      if (!Number.isFinite(parsed.lon)) parsed.lon = 0;
      if (!Number.isFinite(parsed.bearing)) parsed.bearing = 0;
      fleet[id] = parsed;
    }
  }

  return {
    systemStatus: parseSystemStatus(raw.systemStatus),
    fleet,
    tick: safeNum(raw.tick),
    timestamp: safeStr(raw.timestamp),
  };
}

// ── Globe Coordinate Conversion ──────────────────────────────────

const DEG2RAD = Math.PI / 180;

export function latLngToGlobe(lat: number, lon: number, radius = 10): [number, number, number] {
  const la = safeNum(lat) * DEG2RAD;
  const lo = safeNum(lon) * DEG2RAD;
  const x = radius * Math.cos(la) * Math.sin(lo);
  const y = radius * Math.sin(la);
  const z = radius * Math.cos(la) * Math.cos(lo);
  // Final NaN gate
  return [
    Number.isFinite(x) ? x : 0,
    Number.isFinite(y) ? y : 0,
    Number.isFinite(z) ? z : 0,
  ];
}

// ── Threat Level Color Mapping ───────────────────────────────────

export function threatColor(level: string): string {
  switch (level) {
    case 'DEFCON_1': return '#ff0040';
    case 'DEFCON_2': return '#ff6600';
    case 'DEFCON_3': return '#ffcc00';
    case 'DEFCON_4': return '#00ccff';
    case 'DEFCON_5': return '#00ff88';
    default: return '#00ff88';
  }
}

export function threatPulseClass(level: string): string {
  switch (level) {
    case 'DEFCON_1': return 'bg-red-500';
    case 'DEFCON_2': return 'bg-orange-500';
    case 'DEFCON_3': return 'bg-yellow-500';
    case 'DEFCON_4': return 'bg-cyan-400';
    case 'DEFCON_5': return 'bg-emerald-400';
    default: return 'bg-emerald-400';
  }
}
