/** The unrolling sheet from project.ts, for the GPU. Angles are radians; xy comes back in radians, z is facing. */
const SHEET = `#version 300 es
precision highp float;
precision highp int;
uniform float uK;
uniform vec2 uCentre;
uniform vec2 uToClip;
uniform vec2 uShift;
const float PI = 3.14159265;
float wrap(float a) { return a - 2.0 * PI * floor(a / (2.0 * PI) + 0.5); }
vec3 sheet(float lon, float midLon, float lat) {
  float l = uK * (wrap(midLon - uCentre.x) + lon - midLon), p = uK * lat, a = uK * uCentre.y;
  return vec3(cos(p) * sin(l) / uK,
    (sin(p) * cos(a) - cos(p) * cos(l) * sin(a)) / uK,
    sin(p) * sin(a) + cos(p) * cos(l) * cos(a));
}
vec4 clip(vec2 xy) { return vec4(xy * uToClip + uShift, 0.0, 1.0); }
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
  vLight = mix(uBack, 1.0, near(p.z));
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
    light = mix(light, 0.55 + 0.45 * smoothstep(0.35, 8.0, gain), on);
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
  vStyle = vec2(light * mix(0.13, 1.0, near(min(a.z, b.z))), dashed);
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
out float vAcross;
out float vHalf;
vec2 ring(float d, float rho) {
  float r = 1.0 + (rho - 1.0) * uCurl;
  float bend = uCurl > 0.002 ? r * (1.0 - cos(uK * d)) / uK : uCurl * d * d * 0.5;
  float flat_ = min(PI / 2.0 + uCentre.y + 0.03, uFloor / uScale) + rho - 1.035;
  float x = r * sin(uK * d) / uK, y = mix(flat_, rho, uCurl) - bend;
  return vec2(x * uTurn.x - y * uTurn.y, -(x * uTurn.y + y * uTurn.x)) * uScale;
}
void main() {
  float mid = (aEnds.x + aEnds.z) * 0.5, turned = wrap(mid - uCentre.x);
  vec2 a = ring(turned + aEnds.x - mid, aEnds.y), b = ring(turned + aEnds.z - mid, aEnds.w);
  vec2 along = normalize(b - a);
  vHalf = aWidth * 0.5 + 0.75;
  vAcross = aCorner.y * vHalf;
  vec2 at = mix(a, b, aCorner.x) + vec2(-along.y, along.x) * vAcross;
  gl_Position = vec4(at / uPixels * 2.0 + uShift, 0.0, 1.0);
}`,
  fragment: `${FRAGMENT}
in float vAcross;
in float vHalf;
uniform float uAlpha;
out vec4 colour;
void main() { colour = vec4(1.0, 1.0, 1.0, uAlpha * (1.0 - smoothstep(vHalf - 1.2, vHalf, abs(vAcross)))); }`,
};

/** Ships. Each leg is one point; the shader finds where along its track it is at this moment. */
export const SHIP = {
  vertex: `${SHEET}
in vec4 aLeg;   // t0, t1, miles at t0, miles at t1
in uvec2 aSpan; // first and last point of the track
in float aState;
uniform sampler2D uTrack;
uniform float uTime;
uniform float uDot;
uniform float uBack;
out float vLight;
flat out float vState;
flat out float vSize;
vec4 pointAt(uint i) { return texelFetch(uTrack, ivec2(int(i & 2047u), int(i >> 11u)), 0); }
vec3 ball(vec2 d) { d = radians(d); return vec3(cos(d.y) * cos(d.x), cos(d.y) * sin(d.x), sin(d.y)); }
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 1.0;
  vLight = 0.0; vState = aState; vSize = 1.0;
  if (uTime < aLeg.x || uTime >= aLeg.y) return;
  float miles = mix(aLeg.z, aLeg.w, (uTime - aLeg.x) / max(1e-6, aLeg.y - aLeg.x));
  uint lo = aSpan.x, hi = aSpan.y;
  for (int i = 0; i < 12 && hi - lo > 1u; i++) {
    uint mid = (lo + hi) / 2u;
    if (pointAt(mid).z <= miles) lo = mid; else hi = mid;
  }
  vec4 a = pointAt(lo), b = pointAt(hi);
  vec3 v = mix(ball(a.xy), ball(b.xy), clamp((miles - a.z) / max(1e-3, b.z - a.z), 0.0, 1.0));
  float lon = atan(v.y, v.x), lat = atan(v.z, length(v.xy));
  vec3 p = sheet(lon, lon, lat);
  vLight = mix(uBack, 1.0, near(p.z));
  gl_Position = clip(p.xy);
  vSize = uDot * (aState < 0.5 ? 2.7 : aState < 1.5 ? 4.2 : 6.5);
  gl_PointSize = vSize;
}`,
  fragment: `${FRAGMENT}
in float vLight;
flat in float vState;
flat in float vSize;
out vec4 colour;
void main() {
  float r = length(gl_PointCoord - 0.5) * vSize, edge = vSize * 0.5;
  float fill = 1.0 - smoothstep(edge - 1.0, edge, r);
  if (vState > 1.5) fill *= smoothstep(edge - 2.4, edge - 1.4, r); // waiting ships are rings
  float light = vState < 0.5 ? 0.85 : 1.0;
  colour = vec4(1.0, 1.0, 1.0, fill * light * vLight);
}`,
};
