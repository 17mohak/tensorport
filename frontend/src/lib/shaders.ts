/** The unrolling sheet from project.ts, for the GPU. Angles are radians; xy comes back in radians, z is facing. */
const SHEET = `#version 300 es
precision highp float;
precision highp int;
uniform float uK;
uniform vec2 uCentre;
uniform vec2 uToClip;
uniform vec2 uShift;
uniform vec3 uAway; // the pointer, in the same units as the sheet, and how far it is felt; 0 is not at all
const float PI = 3.14159265;
float wrap(float a) { return a - 2.0 * PI * floor(a / (2.0 * PI) + 0.5); }
vec3 sheet(float lon, float midLon, float lat) {
  float l = uK * (wrap(midLon - uCentre.x) + lon - midLon), p = uK * lat, a = uK * uCentre.y;
  return vec3(cos(p) * sin(l) / uK,
    (sin(p) * cos(a) - cos(p) * cos(l) * sin(a)) / uK,
    sin(p) * sin(a) + cos(p) * cos(l) * cos(a));
}
vec4 clip(vec2 xy) { return vec4(xy * uToClip + uShift, 0.0, 1.0); }
/** Bends a place out from under the pointer, leaving a clear pool half as wide as the bend. */
vec2 dodge(vec2 p) {
  vec2 d = p - uAway.xy;
  float r = length(d), t = max(0.0, 1.0 - r / max(uAway.z, 1e-6));
  return p + (r > 1e-6 ? d / r : vec2(0.0, 1.0)) * uAway.z * 0.5 * t * t;
}
uniform float uDawn; // how far the opening's wave has spread from Suez, in radians
/** The world draws itself outwards from Suez: 0 ahead of the wave, brightest on its edge, 1 behind it. */
float dawn(vec2 at) {
  const vec3 suez = vec3(0.7299, 0.4604, 0.5055);
  float gone = uDawn - acos(clamp(dot(vec3(cos(at.y) * cos(at.x), cos(at.y) * sin(at.x), sin(at.y)), suez), -1.0, 1.0));
  return smoothstep(0.0, 0.1, gone) * (1.0 + 4.0 * exp(-7.0 * max(gone, 0.0)));
}
float near(float facing) { return smoothstep(-0.03, 0.1, facing); }
`;

const FRAGMENT = `#version 300 es
precision highp float;
`;

/** Hairlines: coastline and graticule. */
export const LINE = {
  vertex: `${SHEET}
in vec3 aPlace; // lon, lat, and the longitude of the middle of the segment, so no segment is torn at the seam
uniform float uBack;
out float vLight;
void main() {
  vec3 p = sheet(aPlace.x, aPlace.z, aPlace.y);
  vLight = mix(uBack, 1.0, near(p.z)) * dawn(aPlace.xy);
  gl_Position = clip(p.xy);
}`,
  fragment: `${FRAGMENT}
in float vLight;
uniform float uAlpha;
out vec4 colour;
void main() { colour = vec4(1.0, 1.0, 1.0, uAlpha * vLight); }`,
};

/** The edge of the globe, which opens out and fades as the sheet unrolls. */
export const RIM = {
  vertex: `${SHEET}
in float aTurn;
void main() { gl_Position = clip(vec2(cos(aTurn), sin(aTurn)) / uK); }`,
  fragment: `${FRAGMENT}
uniform float uAlpha;
out vec4 colour;
void main() { colour = vec4(1.0, 1.0, 1.0, uAlpha); }`,
};

/**
 * Lanes, as thin rectangles. Unchanged traffic is grey, lost traffic a dim dashed line, new traffic bright and solid.
 */
export const LANE = {
  vertex: `${SHEET}
in vec2 aCorner; // x: 0 at the start, 1 at the end; y: -1 or 1 across
in vec4 aEnds;
in vec2 aFlow;   // ships a day: normally, and while closed
in vec2 aWhere;  // miles along the lane, and distance from the closed chokepoint
uniform vec2 uPixels;
uniform float uReach;
uniform float uShut;
out float vAcross;
out float vMiles;
out vec2 vStyle; // brightness, and 1 when dashed
void main() {
  float mid = aEnds.x + wrap(aEnds.z - aEnds.x) * 0.5;
  vec3 a = sheet(mid + wrap(aEnds.x - mid), mid, aEnds.y), b = sheet(mid + wrap(aEnds.z - mid), mid, aEnds.w);
  a.xy = dodge(a.xy);
  b.xy = dodge(b.xy);
  float on = uShut * smoothstep(0.0, 0.12, uReach - aWhere.y);
  float normal = aFlow.x, closed = aFlow.y, flow = mix(normal, closed, on);
  float weight = log2(1.0 + flow) / 8.0;
  float light = flow < 0.04 ? 0.0 : 0.05 + 0.42 * weight;
  float width = 0.9 + 1.7 * weight;
  float gain = closed - normal, lost = normal - closed;
  float dashed = 0.0;
  if (on > 0.5 && lost > 0.4 && lost > 0.4 * normal) {
    light = 0.16 + 0.3 * log2(1.0 + lost) / 8.0;
    width = 1.2;
    dashed = 1.0;
  } else if (gain > 0.35 && gain > 0.3 * normal) {
    light = mix(light, 0.28 + 0.24 * smoothstep(0.35, 8.0, gain), on);
    width = mix(width, 1.3 + 1.7 * smoothstep(0.35, 20.0, gain), on);
  } else {
    light *= mix(1.0, 0.6, on);
  }
  vec2 pa = a.xy * uToClip * uPixels * 0.5, pb = b.xy * uToClip * uPixels * 0.5;
  vec2 along = pb - pa;
  along = length(along) > 1e-4 ? normalize(along) : vec2(1.0, 0.0);
  float half_ = width * 0.5 + 0.75;
  vec2 at = mix(pa, pb, aCorner.x) + vec2(-along.y, along.x) * aCorner.y * half_;
  vAcross = aCorner.y * half_;
  vMiles = aWhere.x + aCorner.x * distance(a.xy, b.xy) * 3440.0;
  vStyle = vec2(light * mix(0.13, 1.0, near(min(a.z, b.z))) * dawn(vec2(mid, (aEnds.y + aEnds.w) * 0.5)), dashed);
  gl_Position = light <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(at / uPixels * 2.0 + uShift, 0.0, 1.0);
}`,
  fragment: `${FRAGMENT}
in float vAcross;
in float vMiles;
in vec2 vStyle;
out vec4 colour;
void main() {
  float edge = 1.0 - smoothstep(0.3, 1.5, abs(vAcross));
  float gap = vStyle.y > 0.5 ? step(fract(vMiles / 110.0), 0.5) : 1.0;
  colour = vec4(1.0, 1.0, 1.0, vStyle.x * edge * gap);
}`,
};

/** The ring round the globe and its ticks: ringPoint from project.ts, for the GPU. */
export const BEZEL = {
  vertex: `${SHEET}
in vec2 aCorner;
in vec4 aEnds;   // longitude and radius at each end
in float aWidth; // pixels
uniform vec2 uPixels;
uniform float uScale;
uniform float uFloor;
uniform float uCurl; // the curvature again, but able to reach zero
uniform vec2 uTurn; // cosine and sine
uniform float uSweep; // in the opening, how far round from the index the ring has lit, in radians
out float vLit;
out float vAcross;
out float vHalf;
vec2 ring(float d, float rho) {
  float r = 1.0 + (rho - 1.0) * uCurl;
  float bend = uCurl > 0.002 ? r * (1.0 - cos(uK * d)) / uK : uCurl * d * d * 0.5;
  float flat_ = min(PI / 2.0 + uCentre.y + 0.03, uFloor / uScale) + (rho - 1.035) * min(1.0, 170.0 / uScale);
  float x = r * sin(uK * d) / uK, y = mix(flat_, rho, uCurl) - bend;
  return vec2(x * uTurn.x - y * uTurn.y, -(x * uTurn.y + y * uTurn.x)) * uScale;
}
void main() {
  float mid = (aEnds.x + aEnds.z) * 0.5, turned = wrap(mid - uCentre.x);
  float lit = uSweep - abs(turned);
  vLit = smoothstep(0.0, 0.05, lit) * (1.0 + 2.0 * exp(-6.0 * max(lit, 0.0)));
  vec2 a = ring(turned + aEnds.x - mid, aEnds.y), b = ring(turned + aEnds.z - mid, aEnds.w);
  vec2 along = normalize(b - a);
  vHalf = aWidth * 0.5 + 0.75;
  vAcross = aCorner.y * vHalf;
  vec2 at = mix(a, b, aCorner.x) + vec2(-along.y, along.x) * vAcross;
  gl_Position = vec4(at / uPixels * 2.0 + uShift, 0.0, 1.0);
}`,
  fragment: `${FRAGMENT}
in float vLit;
in float vAcross;
in float vHalf;
uniform float uAlpha;
out vec4 colour;
void main() { colour = vec4(1.0, 1.0, 1.0, uAlpha * vLit * (1.0 - smoothstep(vHalf - 1.2, vHalf, abs(vAcross)))); }`,
};

/** Where a ship was at a moment, found along its track. Shared by the trail and the light at its head. */
const SAIL = `${SHEET}
in vec4 aLeg;  // t0, t1, miles at t0, miles at t1
in vec4 aShip; // first and last point of the track, state, type
in vec2 aLife; // when the ship sails, and when it arrives
uniform sampler2D uTrack;
uniform vec3 uColours[5];
uniform int uLit;   // one bit for each ship type drawn in its colour
uniform float uInk; // 0 white, 1 coloured
uniform float uTime;
uniform float uDpr;
uniform float uBack;
vec4 pointAt(int i) { return texelFetch(uTrack, ivec2(i & 2047, i >> 11), 0); }
vec3 ball(vec2 d) { d = radians(d); return vec3(cos(d.y) * cos(d.x), cos(d.y) * sin(d.x), sin(d.y)); }
/** Longitude and latitude at a time within the leg, and which way the ship was heading, all in radians. */
vec4 sailed(float t) {
  float miles = mix(aLeg.z, aLeg.w, clamp((t - aLeg.x) / max(1e-6, aLeg.y - aLeg.x), 0.0, 1.0));
  int lo = int(aShip.x), hi = int(aShip.y);
  for (int i = 0; i < 13 && hi - lo > 1; i++) {
    int mid = (lo + hi) / 2;
    if (pointAt(mid).z <= miles) lo = mid; else hi = mid;
  }
  vec4 a = pointAt(lo), b = pointAt(hi);
  vec3 p = ball(a.xy), q = ball(b.xy), v = mix(p, q, clamp((miles - a.z) / max(1e-3, b.z - a.z), 0.0, 1.0)), w = v + (q - p) * 0.02;
  float lon = atan(v.y, v.x), lat = atan(v.z, length(v.xy));
  return vec4(lon, lat, wrap(atan(w.y, w.x) - lon), atan(w.z, length(w.xy)) - lat);
}
/** Its colour, premultiplied: white, or by type. When only some types are lit the others step back. */
vec3 ink() {
  int type = int(aShip.w);
  bool lit = (uLit >> type & 1) == 1;
  float back = uLit != 0 && !lit ? 0.3 : 1.0;
  return mix(vec3(1.0), uColours[type], lit ? uInk : 0.0) * mix(1.0, back, uInk);
}
/** Ships fade in as they leave port and out as they arrive. */
float life(float t) { return smoothstep(0.0, 0.35, t - aLife.x) * smoothstep(0.0, 0.35, aLife.y - t); }
`;

/**
 * Trails: where each ship has been in the last day or so. A leg draws only its own stretch and goes on drawing it
 * until the tail has passed, so a trail runs unbroken from one leg into the next and drains away at the port.
 */
export const TRAIL = {
  steps: 12,
  vertex: `${SAIL}
uniform vec2 uPixels;
uniform float uTail; // days
uniform float uGlow; // stronger where ships are far apart on screen
out float vAcross;
out float vHalf;
out vec3 vInk;
void main() {
  float past = float(gl_VertexID >> 1) / 12.0, t = clamp(uTime - uTail * past * past, aLeg.x, aLeg.y), age = (uTime - t) / uTail;
  float middle = sailed(min(uTime, aLeg.y)).x;
  vec4 at = sailed(t);
  vec3 p = sheet(middle + wrap(at.x - middle), middle, at.y), q = sheet(middle + wrap(at.x + at.z - middle), middle, at.y + at.w);
  p.xy = dodge(p.xy);
  q.xy = dodge(q.xy);
  vec2 along = q.xy - p.xy;
  along = length(along) > 0.0 ? normalize(along) : vec2(1.0, 0.0);
  float keen = aShip.z > 0.5 ? 1.0 : 0.0, fade = max(0.0, 1.0 - age);
  vHalf = uDpr * (mix(0.45, 1.0, fade) * mix(1.0, 1.45, keen) + 0.6);
  vAcross = (float(gl_VertexID & 1) * 2.0 - 1.0) * vHalf;
  vInk = ink() * mix(uGlow, 0.85, keen) * fade * sqrt(fade) * life(t) * mix(uBack, 1.0, near(p.z)) * min(1.0, dawn(at.xy));
  gl_Position = clip(p.xy) + vec4(vec2(-along.y, along.x) * vAcross / uPixels * 2.0, 0.0, 0.0);
}`,
  fragment: `${FRAGMENT}
in float vAcross;
in float vHalf;
in vec3 vInk;
out vec4 colour;
void main() { colour = vec4(vInk * (1.0 - smoothstep(vHalf - 1.4, vHalf, abs(vAcross))), 1.0); }`,
};

/** The light at the head of each trail. A ship held at a chokepoint is a ring. */
export const HEAD = {
  vertex: `${SAIL}
uniform float uDot;
out vec3 vInk;
flat out float vSize;
flat out float vHeld;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 1.0;
  vInk = vec3(0.0); vSize = 1.0; vHeld = 0.0;
  if (uTime < aLeg.x || uTime >= aLeg.y) return;
  vec4 at = sailed(uTime);
  vec3 p = sheet(at.x, at.x, at.y);
  p.xy = dodge(p.xy);
  float keen = aShip.z > 0.5 ? 1.0 : 0.0;
  vHeld = aShip.z > 1.5 ? 1.0 : 0.0;
  vInk = ink() * life(uTime) * mix(0.8, 1.0, keen) * mix(uBack, 1.0, near(p.z)) * min(1.0, dawn(at.xy));
  vSize = uDot * uDpr * mix(1.0, 1.4, keen);
  gl_Position = clip(p.xy);
  gl_PointSize = vSize;
}`,
  fragment: `${FRAGMENT}
in vec3 vInk;
flat in float vSize;
flat in float vHeld;
out vec4 colour;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0, soft = 2.0 / vSize;
  float core = 1.0 - smoothstep(0.34 - soft, 0.34 + soft, r), halo = 0.22 * pow(max(0.0, 1.0 - r), 2.0);
  float ring = 1.0 - smoothstep(soft * 0.6, soft * 1.6, abs(r - 0.52));
  float light = vHeld > 0.5 ? ring : max(core, halo);
  colour = vec4(vInk * light, 1.0);
}`,
};
