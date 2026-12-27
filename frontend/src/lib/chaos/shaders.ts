/** The camera ray, the strikes and noise. */
const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
in vec2 vAt;
out vec4 colour;
uniform vec2 uSize;
uniform float uTime, uDist, uFocal;
uniform vec2 uShift;          // where the globe stands, in half screen heights from the middle
uniform mat3 uToEarth;
uniform vec3 uSun;            // earth space
uniform int uHits;
uniform vec4 uHit[28];        // where on the globe, and when
uniform vec4 uKind[28];       // radius of the water it shut, random seed, how shut that still is, size with a nuke as 1 and below 0 for no cloud
uniform vec3 uFire[28];       // how far each has burnt over land, how hard its edge still burns, its size
uniform vec4 uSpark;          // where the planet was lit, and how long ago; below 0 when it is not alight
uniform sampler2D uShape, uOil, uCoast; // the map; how thick oil lies; how black the shore is
uniform int uAreas;
uniform vec4 uArea[14];       // booms, storms, ash, blockades, mines and submarines: where, and radius
uniform vec4 uMark[14];       // which of those it is, how strong, which way it spins, seed
uniform sampler2D uWave;      // nautical miles from where a wave began
uniform float uFront;         // how far it has run; below 0 when there is none
uniform sampler3D uNoise;
const float PI = 3.14159265;
float n3(vec3 p) { return texture(uNoise, p * 0.0625).r; } // three lumps to a unit
float fbm(vec3 p) { return n3(p) * 0.52 + n3(p * 2.03 + 0.31) * 0.27 + n3(p * 4.1 + 0.77) * 0.14 + n3(p * 8.3) * 0.07; }
vec2 place(vec3 e) { return vec2(atan(e.x, e.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(e.y, -1.0, 1.0)) / PI); }
/** Distance over the surface, near enough for small angles. */
float gap(vec3 a, vec3 b) { return length(a - b); }
vec2 ball(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
vec3 heat(float t) { // black, red, orange, yellow, white
  return vec3(smoothstep(0.0, 0.42, t), smoothstep(0.2, 1.15, t) * 0.62, smoothstep(0.8, 1.6, t) * 0.42) * (0.25 + t * t * 3.4);
}
void eye(out vec3 o, out vec3 d) {
  vec2 p = (vAt * uSize - 0.5 * uSize) / (0.5 * uSize.y) - uShift;
  o = uToEarth * vec3(0.0, 0.0, uDist);
  d = uToEarth * normalize(vec3(p, -uFocal));
}
`;


/** Rolling fire and smoke, marched through. */
const MUSHROOM = `
uniform vec3 uSmoke;
float cloudShape(vec3 p, vec3 s, float age, float seed) {
  float y = dot(p, s) - 1.0, rad = length(p - s * dot(p, s));
  float H = 0.012 + 0.15 * (1.0 - exp(-age * 0.42)), R = 0.022 + 0.058 * (1.0 - exp(-age * 0.75));
  float cap = length(vec2(max(rad - R * 0.6, 0.0), (y - H) * 1.2)) - R * 0.62;
  float stem = max(rad - (0.011 + 0.022 * exp(-y * 42.0) + 0.012 * smoothstep(0.6, 1.0, y / H)), max(-y, y - H));
  float skirt = length(vec2(rad - 0.12 * (1.0 - exp(-age * 0.8)), y * 1.5)) - 0.017 * exp(-age * 0.12);
  float first = length(p - s) - 0.075 * sqrt(min(age, 0.7));
  float d = min(min(cap, stem), skirt);
  if (age < 0.9) d = mix(first, d, smoothstep(0.3, 0.9, age));
  vec3 q = p * 11.0 + seed * 9.0 - s * age * 0.22;
  q += (y > H * 0.6 ? 1.0 : 0.0) * s * sin(rad * 60.0 - age * 1.4) * 0.03; // the cap turns over on itself
  return d - (fbm(q) - 0.47) * (0.075 + 0.035 * smoothstep(0.0, 3.0, age));
}
/** Colour already weighted by cover, and cover. */
vec4 mushrooms(vec3 o, vec3 d, float stop, float dither) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uHits; i++) {
    float age = uTime - uHit[i].w, z = uKind[i].w;
    if (age < 0.0 || age > 17.0 || z <= 0.0) continue;
    vec3 s = uHit[i].xyz;
    vec2 t = ball(o - s * (1.0 + 0.085 * z), d, 0.19 * z);
    float a = max(t.x, 0.0), b = min(t.y, stop);
    if (b <= a) continue;
    float fade = smoothstep(17.0, 8.0, age), step_ = (b - a) / 30.0, at = a + step_ * dither;
    vec4 one = vec4(0.0);
    for (int k = 0; k < 30 && one.a < 0.97; k++, at += step_) {
      vec3 p = s + (o + d * at - s) / z; // shaped as a nuke, then scaled
      float f = cloudShape(p, s, age, uKind[i].y);
      if (f > 0.0) { at += min(f * 0.6, 0.02) * z; continue; }
      float dense = smoothstep(0.0, -0.022, f) * fade;
      float deep = clamp(-f * 30.0, 0.0, 1.0), crease = fbm(p * 30.0 - s * age * 0.5);
      float hot = deep * (0.45 + 1.1 * crease) * exp(-age * 0.24) * 1.35 + exp(-age * 3.2) * 1.1;
      float veil = smoothstep(-0.02, 0.022, cloudShape(p + uSun * 0.02, s, age, uKind[i].y));
      float lit = 0.07 + 0.93 * mix(0.16, 1.0, veil) * smoothstep(-0.25, 0.5, dot(normalize(p - s * dot(p, s) * 0.96), uSun)) * smoothstep(-0.12, 0.15, dot(s, uSun));
      vec3 c = uSmoke * lit * (0.75 + 0.5 * crease) + heat(hot) * 1.25 * smoothstep(0.12, 0.62, hot);
      float cover = 1.0 - exp(-dense * step_ / z * 190.0);
      one.rgb += (1.0 - one.a) * cover * c;
      one.a += (1.0 - one.a) * cover;
    }
    sum.rgb += (1.0 - sum.a) * one.rgb;
    sum.a += (1.0 - sum.a) * one.a;
  }
  return sum;
}
`;

/** A see-through globe of white lines that burns: fire creeps over land and stops at the sea. */
export const FIRE = `${COMMON}${MUSHROOM}
/** How burnt a place is (x), and how hard it is burning now (y). Fire creeps over land and stops at the sea. */
vec2 burning(vec3 e, int near_) { // only the hits whose bit is set
  vec2 b = vec2(0.0);
  float lump = (n3(e * 2.2) - 0.5) * 0.3 + (n3(e * 7.0) - 0.5) * 0.11;
  for (int i = 0; i < uHits; i++) {
    if ((near_ >> i & 1) == 0) continue;
    vec3 off = e - uHit[i].xyz;
    float R = uFire[i].x, z = uFire[i].z, far = R + 0.24 * z;
    if (dot(off, off) > far * far) continue;
    float g = length(off), in_ = R - g - lump * z * smoothstep(0.0, 0.35 * z, g);
    b.x = max(b.x, smoothstep(0.0, 0.035, in_));
    b.y = max(b.y, smoothstep(-0.01, 0.02, in_) * exp(-max(in_, 0.0) * 15.0) * uFire[i].y);
  }
  if (uSpark.w >= 0.0) { // the first fire runs once round the planet and burns itself out
    float in_ = uSpark.w * (0.5 + 0.55 * uSpark.w) - acos(clamp(dot(e, uSpark.xyz), -1.0, 1.0)) - lump * 0.7;
    b.x = max(b.x, smoothstep(0.0, 0.05, in_) * exp(-max(in_ - 0.6, 0.0) * 1.1));
    b.y = max(b.y, smoothstep(-0.01, 0.03, in_) * exp(-max(in_, 0.0) * 2.6));
  }
  return b;
}
float drawn(float v, float w) { return smoothstep(w, w * 0.35, abs(v)); }
/** Things that sit on the sea for a while, each drawn over what is there. */
vec3 area(vec3 c, vec3 e, int i, float land) {
  float R = uArea[i].w, g = gap(e, uArea[i].xyz);
  if (g > R * 1.25) return c;
  vec3 mid = uArea[i].xyz, x = normalize(cross(mid, vec3(0.0, 1.0, 0.001))), y = cross(x, mid);
  vec2 at = vec2(dot(e, x), dot(e, y)) / R;
  float kind = uMark[i].x, power = uMark[i].y, r = length(at), turn = atan(at.x, at.y);
  if (kind < 1.5) // a boom
    return c + vec3(1.5) * drawn(g - R, 0.0042) * smoothstep(0.3, 0.4, abs(fract(turn * 16.0 / PI + uTime * 0.08) - 0.5) * 2.0);
  if (kind < 2.5) { // a storm: arms wound round an open eye
    float spin = uMark[i].z, wound = turn * spin + 3.4 * log(r + 0.09) - uTime * 1.5;
    float arms = pow(0.5 + 0.5 * cos(wound * 2.0), 1.6), torn = fbm(e * 30.0 + mid * uTime * 0.15) * 1.5;
    float body = smoothstep(1.15, 0.3, r) * (0.3 + 0.9 * arms) * torn, wall = exp(-pow((r - 0.13) / 0.05, 2.0));
    float cover = clamp((body + wall * 0.9) * smoothstep(0.05, 0.1, r) * (0.35 + 0.65 * power), 0.0, 1.0);
    return mix(c, vec3(0.62, 0.66, 0.72) * (0.35 + 0.9 * arms * torn + wall), cover);
  }
  if (kind < 3.5) { // ash
    float ragged = fbm(e * 16.0 + vec3(uTime * 0.02, 0.0, 0.0)), cover = smoothstep(1.05, 0.35, r + (ragged - 0.5) * 1.3) * power;
    return mix(c, vec3(0.13, 0.115, 0.105) * (0.35 + 1.4 * fbm(e * 40.0)), cover * 0.93);
  }
  if (kind < 4.5) { // a blockade: a plain ring with ticks turned inwards
    float ring = drawn(g - R, 0.0035), ticks = step(0.86, abs(fract(turn * 12.0 / PI) - 0.5) * 2.0) * smoothstep(0.83, 0.85, r) * step(r, 1.0);
    return c + vec3(1.1) * max(ring, ticks) * power;
  }
  if (kind < 5.5) { // mines: a loose grid of them, brighter once found
    vec2 cell = at * 3.2, id = floor(cell), off = vec2(fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5), fract(sin(dot(id, vec2(39.3, 11.1))) * 24634.6)) - 0.5;
    float d = length(fract(cell) - 0.5 - off * 0.45), blink = 0.55 + 0.45 * sin(uTime * 3.0 + off.x * 20.0);
    return c + vec3(1.0) * step(r, 1.0) * (1.0 - land) * (smoothstep(0.17, 0.11, d) * (0.35 + power * 0.9 * blink)) + vec3(0.6) * drawn(g - R, 0.003) * power;
  }
  float ping = fract(uTime * 0.55); // a submarine, sounding
  return c + vec3(0.75) * (drawn(g - R * ping, 0.0035) * (1.0 - ping) + 0.4 * drawn(g - R, 0.0022) * power);
}
vec3 sheet(vec3 e, float strength, float facing) {
  vec2 uv = place(e), dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
  vec4 sh = textureGrad(uShape, uv, dx, dy);
  float px = (abs(dx.x) + abs(dy.x)) * 4096.0 * 0.5, py = (abs(dx.y) + abs(dy.y)) * 2048.0 * 0.5;
  float coast = drawn((sh.r * 255.0 - 128.0) / 5.0, clamp(0.62 * (px + py), 1.0, 7.0)) * smoothstep(90.0, 30.0, px);
  vec2 deg = vec2(uv.x * 24.0, uv.y * 12.0), dw = vec2(px / 4096.0 * 24.0, py / 2048.0 * 12.0);
  float grid = max(drawn(abs(fract(deg.x + 0.5) - 0.5), dw.x * 0.9) * step(abs(e.y), 0.985), drawn(abs(fract(deg.y + 0.5) - 0.5), dw.y * 0.9));
  float land = smoothstep(0.495, 0.51, sh.r), contour = 0.0;
  float level = (sh.g - 0.5) * 17.0;
  contour = land * drawn(abs(fract(level) - 0.5), fwidth(level) * 0.8) * step(1.0, level);
  vec2 b = burning(e, -1);
  float fuel = max(land, coast);
  float flick = 0.7 + 0.6 * n3(e * 9.0 + vec3(0.0, uTime * 0.21, uTime * 0.13));
  vec3 line = vec3(1.0) * (coast * 0.92 + grid * 0.15 + contour * 0.12);
  vec3 ember = heat(clamp(b.y * 0.85 * flick, 0.0, 1.1)) * (coast * 1.5 + contour * 1.1) + vec3(1.0, 0.27, 0.04) * flick * (coast * 0.75 + contour * 0.22);
  vec3 c = mix(line, ember, b.x * fuel) + (1.0 - fuel) * b.x * vec3(0.0);
  float crack = pow(1.0 - abs(fbm(e * 15.0) * 2.0 - 1.0), 11.0);
  c += land * b.x * (heat(b.y * 0.7 * flick) * (0.03 + crack * 1.1) + vec3(0.5, 0.07, 0.008) * crack * 0.35);
  for (int i = 0; i < uHits; i++) {
    float age = uTime - uHit[i].w, g = gap(e, uHit[i].xyz), z = sqrt(abs(uKind[i].w));
    if (age < 0.0 || g > 1.3 * z) continue;
    float reach = 0.95 * z * (1.0 - exp(-age * 0.6));
    c += vec3(1.0) * drawn(g - reach, 0.004 + 0.002 * age) * exp(-age * 0.8) * smoothstep(2.9, 1.7, age) * smoothstep(0.5, 0.95, z) * step(0.0, uKind[i].w) * 1.6 * z;
    c += (coast + grid * 0.5 + 0.02) * vec3(1.0, 0.6, 0.25) * exp(-g * 5.0 / z) * exp(-age * 2.0) * 3.0 * z;
    if (uKind[i].x > 0.0) { // shut water: hatched, as the live map marks a closure
      float size = uKind[i].x * (1.0 - exp(-age * 2.2)), on = uKind[i].z * (1.0 - land);
      vec2 s2 = gl_FragCoord.xy / uSize.y * 170.0;
      c = mix(c, vec3(0.62) * smoothstep(0.62, 0.78, fract(s2.x + s2.y)), step(g, size) * on * 0.85 * facing);
      c += heat(0.5 * flick) * smoothstep(0.007, 0.0, abs(g - size)) * on * 1.2;
    }
  }
  if (facing > 0.5) {
    float oil = textureLod(uOil, uv, 0.0).r, soot = textureLod(uCoast, uv, 0.0).r;
    if (oil + soot > 0.004) {
      float ragged = fbm(e * 34.0) - 0.5, swirl = fbm(e * 12.0 + vec3(0.0, uTime * 0.012, 0.0));
      float thick = oil + ragged * 0.3 * smoothstep(0.0, 0.12, oil), body = smoothstep(0.09, 0.12, thick) * (1.0 - land), rim = smoothstep(0.42, 0.1, thick);
      // crude: black where it is thick, the colours of a thin film where it runs out
      vec3 film = 0.5 + 0.5 * cos(2.0 * PI * (thick * 4.5 + swirl * 2.2 + vec3(0.0, 0.33, 0.67)));
      vec3 crude = vec3(0.004) + film * film * film * (vec3(0.05, 0.04, 0.09) + 1.5 * rim * rim) + vec3(0.2, 0.22, 0.3) * pow(1.0 - abs(swirl * 2.0 - 1.0), 26.0);
      c = mix(c, crude, body * 0.985);
      float off = (sh.r * 255.0 - 128.0) / 5.0; // from the shore, in cells of the map, inland above 0
      float tar = smoothstep(0.05, 0.3, soot + ragged * 0.4 * soot) * smoothstep(-8.0, -3.0, off) * smoothstep(17.0, 6.0, off + ragged * 26.0);
      c = mix(c, vec3(0.03, 0.018, 0.01) + vec3(0.2, 0.11, 0.045) * pow(1.0 - abs(fbm(e * 60.0) * 2.0 - 1.0), 6.0), tar * 0.97);
      c += vec3(0.42, 0.23, 0.09) * coast * tar;
    }
    for (int i = 0; i < uAreas; i++) c = area(c, e, i, land);
  }
  if (uFront >= 0.0) { // a crest, ripples behind it, and shores lit as it reaches them
    float gone = uFront - texture(uWave, uv).r, weak = exp(-uFront / 7000.0) * strength;
    float ripple = exp(-pow(gone / 70.0, 2.0)) + 0.5 * exp(-pow((gone - 260.0) / 80.0, 2.0)) + 0.25 * exp(-pow((gone - 520.0) / 90.0, 2.0));
    c += vec3(0.62, 0.82, 1.0) * (ripple * 1.15 * (1.0 - land) + step(0.0, gone) * exp(-max(gone, 0.0) / 1100.0) * coast * 2.2) * weak;
  }
  return c * strength;
}
void main() {
  vec3 o, d; eye(o, d);
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 hit = ball(o, d, 1.0);
  bool on = hit.x < 1e8;
  vec3 mid = o + d * max(0.0, -dot(o, d));
  vec3 a = normalize(on ? o + d * hit.x : mid), b = normalize(on ? o + d * hit.y : mid);
  vec3 front = sheet(a, 1.0, 1.0), back = sheet(b, 1.0, 0.0);
  vec3 c = vec3(0.0);
  if (on) {
    float ndv = dot(a, -d);
    c = front * smoothstep(0.0, 0.16, ndv) + back * 0.13 * smoothstep(0.0, 0.2, ndv);
    c += vec3(0.5) * smoothstep(0.1, 0.0, ndv) * 0.5;
  }
  // flames standing off the surface
  vec2 shell = ball(o, d, 1.1);
  if (shell.x < 1e8 && (uHits > 0 || uSpark.w >= 0.0)) {
    float end = on ? hit.x : shell.y, steps = uHits > 10 ? 13.0 : 22.0, step_ = (end - shell.x) / steps, t = shell.x + step_ * dither;
    vec3 fire = vec3(0.0); float cover = 0.0;
    int near_ = 0;
    for (int i = 0; i < uHits; i++) { // leave out fires this ray never comes close to, or whose front has long passed it
      vec3 v = uHit[i].xyz - o;
      if (length(d * clamp(dot(v, d), shell.x, end) - v) < uFire[i].x + 0.2 * uFire[i].z + 0.05) near_ |= 1 << i;
    }
    for (int i = 0; i < int(steps) && (near_ != 0 || uSpark.w >= 0.0); i++, t += step_) {
      vec3 p = o + d * t; float rad = length(p); vec3 e = p / rad;
      float y = (rad - 1.0) / 0.1;
      if (y < 0.0 || y > 1.0) continue;
      vec2 f = burning(e, near_);
      if (f.y < 0.02) continue;
      float land = smoothstep(0.485, 0.505, textureLod(uShape, place(e), 2.0).r);
      float tongue = fbm(e * 15.0 - e * (uTime * 0.9 - y * 1.6) + vec3(0.0, uTime * 0.25, 0.0));
      float dense = smoothstep(0.46 + y * 0.4, 0.66 + y * 0.34, tongue + 0.1) * smoothstep(0.1, 0.6, f.y) * land * (1.0 - y);
      float k = 1.0 - exp(-dense * step_ * 95.0);
      fire += (1.0 - cover) * k * heat(0.74 * (1.0 - y * 0.8) * (0.6 + 0.5 * f.y)) * 1.15;
      cover += (1.0 - cover) * k;
    }
    c = c * (1.0 - cover * 0.8) + fire;
  }
  vec4 m = mushrooms(o, d, on ? hit.x : 1e8, dither);
  colour = vec4(c * (1.0 - m.a) + m.rgb, 1.0 - m.a); // what is not smoke lets lanes and ships show
}`;

/** Missile trails, debris and ships: points in space, hidden when the planet is in the way. */
export const POINTS = {
  vertex: `#version 300 es
precision highp float;
in vec4 aPlace; // earth space, and size in pixels at the globe's distance
in vec4 aInk;
uniform mat3 uToWorld;
uniform vec2 uSize, uShift;
uniform float uDist, uFocal, uPx;
out vec4 vInk;
flat out float vHull; // which way a warship points, or below 0 for anything round
void main() {
  vec3 w = uToWorld * aPlace.xyz, o = vec3(0.0, 0.0, uDist), d = w - o;
  float b = dot(o, d), a = dot(d, d), c = dot(o, o) - 0.9985, h = b * b - a * c;
  bool hidden = h > 0.0 && (-b - sqrt(h)) / a < 0.999;
  vInk = vec4(aInk.rgb, min(aInk.a, 1.0));
  vHull = aInk.a >= 2.0 ? (aInk.a - 2.0) * 6.2831853 : -1.0;
  if (length(aPlace.xyz) < 1.02) vInk.a *= smoothstep(0.04, 0.22, dot(normalize(w), -normalize(d))); // ships fade at the rim
  float z = -d.z;
  gl_Position = hidden || z < 0.05 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((w.xy * uFocal / z + uShift) * vec2(uSize.y / uSize.x, 1.0), 0.0, 1.0);
  gl_PointSize = clamp(aPlace.w * uPx * (uDist - 1.0) / z, 1.0, 220.0);
}`,
  fragment: `#version 300 es
precision highp float;
in vec4 vInk;
flat in float vHull;
uniform float uHard;
out vec4 colour;
void main() {
  if (vHull >= 0.0) { // a long hull with a sharp bow, edged in black so it stands clear of the lanes
    vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
    p = vec2(p.x * cos(vHull) - p.y * sin(vHull), p.x * sin(vHull) + p.y * cos(vHull)); // bow along +y
    float half_ = 0.3 * smoothstep(0.95, 0.1, p.y), d = max(abs(p.x) - half_, max(-p.y - 0.8, p.y - 0.95));
    if (d > 0.13) discard;
    colour = vec4(vInk.rgb * smoothstep(0.03, -0.04, d), vInk.a);
    return;
  }
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float f = mix(exp(-r * r * 5.0) - 0.007, 1.0 - smoothstep(0.75, 0.95, r), uHard);
  if (f <= 0.0) discard;
  colour = vec4(vInk.rgb, vInk.a * f);
}`,
};

/** Sea lanes: how many ships are on each now, dim for the usual ways and bright for ships that turned aside. */
export const LANES = {
  vertex: `#version 300 es
precision highp float;
in vec2 aCorner; // along, across
in vec3 aFrom, aTo;
in vec2 aFlow;
uniform mat3 uToWorld;
uniform vec2 uSize, uShift;
uniform float uDist, uFocal, uPx;
out float vAcross;
out vec3 vInk;
vec3 place(vec3 e) { // pixels, and how squarely it faces the camera
  vec3 w = uToWorld * e * 1.0015, d = vec3(0.0, 0.0, uDist) - w;
  return vec3((w.xy * uFocal / d.z + uShift) * 0.5 * uSize.y, dot(w, normalize(d)));
}
void main() {
  vec3 a = place(aFrom), b = place(aTo), p = mix(a, b, aCorner.x);
  float usual = log2(1.0 + aFlow.x), aside = log2(1.0 + aFlow.y), wide = (0.9 + 0.12 * usual + 0.36 * aside) * uPx + 0.8;
  vec2 along = b.xy - a.xy, n = length(along) > 1e-4 ? normalize(vec2(-along.y, along.x)) : vec2(0.0);
  vAcross = aCorner.y * wide;
  vInk = (vec3(0.011) * usual + vec3(1.0, 0.94, 0.84) * 0.3 * aside) * smoothstep(0.02, 0.3, p.z);
  bool seen = aFlow.x + aFlow.y > 0.02 && min(a.z, b.z) > 0.0;
  gl_Position = seen ? vec4((p.xy + n * vAcross) / (0.5 * uSize), 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  vAcross /= wide;
}`,
  fragment: `#version 300 es
precision highp float;
in float vAcross;
in vec3 vInk;
out vec4 colour;
void main() { colour = vec4(vInk * (1.0 - vAcross * vAcross), 1.0); }`,
};

export const QUAD = `#version 300 es
out vec2 vAt;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vAt = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

export const SHRINK = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 colour; uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uFirst;
vec3 s(vec2 o) { return min(texture(uFrom, vAt + o * uTexel).rgb, vec3(30.0)); }
void main() {
  vec3 c = s(vec2(0.0)) * 0.25 + (s(vec2(1.0, 1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, -1.0))) * 0.125
    + (s(vec2(2.0, 0.0)) + s(vec2(-2.0, 0.0)) + s(vec2(0.0, 2.0)) + s(vec2(0.0, -2.0))) * 0.0625;
  if (uFirst > 0.0) c *= smoothstep(uFirst, uFirst + 0.8, max(c.r, max(c.g, c.b)));
  colour = vec4(c, 1.0);
}`;

export const GROW = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 colour; uniform sampler2D uFrom; uniform vec2 uTexel;
vec3 s(vec2 o) { return texture(uFrom, vAt + o * uTexel).rgb; }
void main() {
  colour = vec4((s(vec2(0.0)) * 4.0 + (s(vec2(1.0, 0.0)) + s(vec2(-1.0, 0.0)) + s(vec2(0.0, 1.0)) + s(vec2(0.0, -1.0))) * 2.0
    + s(vec2(1.0)) + s(vec2(-1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0))) / 16.0, 1.0);
}`;

export const FINISH = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 colour; uniform sampler2D uScene, uGlow; uniform float uBloom, uTime, uGrain;
uniform vec4 uBlast[4]; // screen place, radius and strength of a pressure wave
uniform float uAspect;
void main() {
  vec2 at = vAt;
  for (int i = 0; i < 4; i++) { // air bends light as the wave passes
    vec2 v = (vAt - uBlast[i].xy) * vec2(uAspect, 1.0);
    float r = length(v), x = (r - uBlast[i].z) / 0.028;
    at -= v / max(r, 1e-3) * exp(-x * x) * uBlast[i].w * 0.018;
  }
  vec3 s = texture(uScene, at).rgb;
  vec3 c = s + texture(uGlow, at).rgb * uBloom;
  vec3 f = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  c = pow(f, vec3(1.0 / 2.2));
  c += (fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrain;
  colour = vec4(c, 1.0);
}`;
