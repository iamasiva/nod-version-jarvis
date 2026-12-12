export type OrbMode = 'standby' | 'listening' | 'thinking' | 'speaking';

export interface JarvisOrb {
  setMode(mode: OrbMode): void;
  dispose(): void;
}

interface Ring {
  radius: number;
  width: number;
  tilt: [number, number];
  spin: number;
  dashes: number;
  duty: number;
  ticks: number;
  sweep: boolean;
  alpha: number;
}

const tones: Record<OrbMode, [number, number, number]> = {
  standby: [0x7c / 255, 0x93 / 255, 0xa3 / 255],
  listening: [0, 0x98 / 255, 0xc7 / 255],
  thinking: [0xe0 / 255, 0x8a / 255, 0],
  speaking: [0, 0x98 / 255, 0xc7 / 255],
};
const spins: Record<OrbMode, number> = {
  standby: 0.12,
  listening: 0.32,
  thinking: 1.7,
  speaking: 0.5,
};
const rings: Ring[] = [
  {
    radius: 1.08,
    width: 0.06,
    tilt: [0, 0],
    spin: 0.04,
    dashes: 0,
    duty: 1,
    ticks: 120,
    sweep: true,
    alpha: 0.7,
  },
  {
    radius: 0.97,
    width: 0.024,
    tilt: [0.42, 0.1],
    spin: -0.3,
    dashes: 7,
    duty: 0.6,
    ticks: 0,
    sweep: false,
    alpha: 0.85,
  },
  {
    radius: 0.86,
    width: 0.012,
    tilt: [-0.2, 0.62],
    spin: 0.45,
    dashes: 96,
    duty: 0.38,
    ticks: 0,
    sweep: false,
    alpha: 0.6,
  },
  {
    radius: 0.76,
    width: 0.04,
    tilt: [-0.7, 0.32],
    spin: 0.8,
    dashes: 2,
    duty: 0.3,
    ticks: 0,
    sweep: false,
    alpha: 0.9,
  },
  {
    radius: 0.6,
    width: 0.009,
    tilt: [0.25, 1.15],
    spin: -0.55,
    dashes: 0,
    duty: 1,
    ticks: 0,
    sweep: false,
    alpha: 0.55,
  },
];
const particleCount = 900;
const segments = 256;
const cameraDistance = 3.4;
const frameMs: Record<OrbMode, number> = {
  standby: 1000 / 31,
  listening: 1000 / 61,
  thinking: 1000 / 61,
  speaking: 1000 / 61,
};

const header = '#version 300 es\nprecision highp float;\n';
const project = `
uniform mat4 uProj;
vec4 place(vec3 p) {
  return uProj * vec4(p.x, p.y, p.z - ${cameraDistance.toFixed(1)}, 1.0);
}
`;
const particleVertex = `${header}${project}
in vec3 aDir;
in vec3 aSeed;
uniform mat3 uTilt;
uniform float uTime;
uniform float uSpin;
uniform float uLevel;
uniform float uAgitate;
uniform float uSide;
uniform float uBoot;
uniform float uPixel;
out float vAlpha;
void main() {
  float angle = uTime * uSpin * (0.35 + aSeed.y * 0.65) + aSeed.y * 6.2831;
  float c = cos(angle);
  float s = sin(angle);
  vec3 d = vec3(aDir.x * c - aDir.z * s, aDir.y, aDir.x * s + aDir.z * c);
  float wave = sin(uTime * (1.4 + aSeed.y * 2.0) + aSeed.y * 40.0);
  float radius = aSeed.x * (1.0 + uLevel * 0.24 * wave + uAgitate * 0.05 * wave + uLevel * 0.08);
  vec3 p = uTilt * (d * radius * mix(0.55, 1.0, uBoot));
  gl_Position = place(p);
  float side = p.z >= 0.0 ? 1.0 : -1.0;
  float depth = ${cameraDistance.toFixed(1)} / (${cameraDistance.toFixed(1)} - p.z);
  gl_PointSize = side == uSide ? uPixel * aSeed.z * depth * (1.0 + uLevel * 0.9) : 0.0;
  vAlpha = (0.3 + 0.7 * smoothstep(-1.0, 1.0, p.z)) * uBoot;
}
`;
const particleFragment = `${header}
in float vAlpha;
uniform vec3 uTone;
out vec4 color;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  float a = (1.0 - d) * (1.0 - d) * vAlpha * 0.8;
  color = vec4(uTone * a, a);
}
`;
const ringVertex = `${header}${project}
in vec2 aRing;
uniform mat3 uRing;
uniform float uRadius;
uniform float uWidth;
out float vAngle;
out float vSide;
out float vZ;
void main() {
  float r = uRadius + aRing.y * uWidth * 0.5;
  vec3 p = uRing * vec3(cos(aRing.x) * r, sin(aRing.x) * r, 0.0);
  vAngle = aRing.x;
  vSide = aRing.y;
  vZ = p.z;
  gl_Position = place(p);
}
`;
const ringFragment = `${header}
in float vAngle;
in float vSide;
in float vZ;
uniform vec3 uTone;
uniform float uAlpha;
uniform float uAppear;
uniform float uDashes;
uniform float uDuty;
uniform float uTicks;
uniform float uSweep;
uniform float uSweepOn;
uniform float uSide;
out vec4 color;
void main() {
  if ((vZ >= 0.0 ? 1.0 : -1.0) != uSide) discard;
  float t = vAngle / 6.2831853;
  if (t > uAppear) discard;
  float a = uAlpha;
  if (uDashes > 0.0 && fract(t * uDashes) > uDuty) discard;
  if (uTicks > 0.0) {
    float k = t * uTicks;
    bool major = mod(floor(k), 10.0) < 0.5;
    if (fract(k) > (major ? 0.24 : 0.13)) discard;
    if (!major && vSide < 0.0) discard;
    a *= major ? 1.0 : 0.5;
  }
  if (uSweepOn > 0.0) a *= 0.3 + 1.7 * exp(-fract(uSweep - t) * 8.0);
  a *= mix(0.5, 1.0, step(0.0, vZ));
  a *= 1.0 - smoothstep(0.8, 1.0, abs(vSide));
  color = vec4(uTone * a, a);
}
`;
const coreVertex = `${header}${project}
in vec2 aQuad;
uniform float uRadius;
out vec2 vUv;
void main() {
  vUv = aQuad * 1.9;
  gl_Position = place(vec3(aQuad * uRadius * 1.9, 0.0));
}
`;
const coreFragment = `${header}
in vec2 vUv;
uniform vec3 uTone;
uniform float uTime;
uniform float uLevel;
uniform float uBoot;
out vec4 color;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), u.x), u.y);
}
void main() {
  float d = length(vUv);
  vec3 ink = vec3(0.055, 0.141, 0.2);
  if (d < 1.0) {
    vec3 n = vec3(vUv, sqrt(1.0 - d * d));
    float light = clamp(dot(n, normalize(vec3(-0.35, 0.45, 0.85))), 0.0, 1.0);
    vec3 shade = mix(mix(uTone, ink, 0.32), uTone, smoothstep(0.05, 0.7, light));
    shade = mix(shade, mix(uTone, vec3(1.0), 0.7), smoothstep(0.62, 0.98, light));
    float angle = atan(vUv.y, vUv.x);
    float flow = noise(vec2(angle * 2.0 + uTime * 0.7, d * 5.0 - uTime * 1.6)) * 0.6
      + noise(vec2(angle * 5.0 - uTime * 1.1, d * 9.0 + uTime * 0.9)) * 0.4;
    float energy = smoothstep(0.52, 0.9, flow) * (0.3 + uLevel * 1.1) * (1.0 - d * 0.5);
    shade = mix(shade, vec3(1.0), clamp(energy, 0.0, 0.85) * 0.65);
    shade = mix(shade, vec3(1.0), (1.0 - smoothstep(0.0, 0.03, abs(d - 0.64))) * 0.5);
    float a = (1.0 - smoothstep(0.975, 1.0, d)) * uBoot;
    color = vec4(shade * a, a);
  } else {
    float glow = exp(-(d - 1.0) * 4.2) * (0.26 + uLevel * 0.6);
    float halo = (1.0 - smoothstep(0.0, 0.035 + uLevel * 0.12, abs(d - 1.14 - uLevel * 0.12))) * 0.2;
    float a = clamp(glow + halo, 0.0, 1.0) * uBoot;
    color = vec4(uTone * a, a);
  }
}
`;

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform(name: string) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
      return uniforms.get(name)!;
    },
  };
}

function rotation(x: number, y: number, z: number, target = new Float32Array(9)) {
  const [cx, sx, cy, sy, cz, sz] = [
    Math.cos(x),
    Math.sin(x),
    Math.cos(y),
    Math.sin(y),
    Math.cos(z),
    Math.sin(z),
  ];
  target.set([
    cy * cz,
    cx * sz + sx * sy * cz,
    sx * sz - cx * sy * cz,
    -cy * sz,
    cx * cz - sx * sy * sz,
    sx * cz + cx * sy * sz,
    sy,
    -sx * cy,
    cx * cy,
  ]);
  return target;
}

function perspective(aspect: number) {
  const f = 1 / Math.tan((40 * Math.PI) / 360);
  const near = 0.1;
  const far = 10;
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) / (near - far),
    -1,
    0,
    0,
    (2 * far * near) / (near - far),
    0,
  ]);
}

function buffer(gl: WebGL2RenderingContext, data: Float32Array) {
  const handle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, handle);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return handle;
}

function attribute(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  handle: WebGLBuffer,
  size: number,
) {
  const location = gl.getAttribLocation(program, name);
  gl.bindBuffer(gl.ARRAY_BUFFER, handle);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
}

export function createJarvisOrb(
  canvas: HTMLCanvasElement,
  readLevel: () => number,
): JarvisOrb | null {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  let particles: ReturnType<typeof compile>;
  let ringProgram: ReturnType<typeof compile>;
  let coreProgram: ReturnType<typeof compile>;
  try {
    particles = compile(gl, particleVertex, particleFragment);
    ringProgram = compile(gl, ringVertex, ringFragment);
    coreProgram = compile(gl, coreVertex, coreFragment);
  } catch {
    return null;
  }

  const directions = new Float32Array(particleCount * 3);
  const seeds = new Float32Array(particleCount * 3);
  for (let index = 0; index < particleCount; index++) {
    const u = Math.random() * 2 - 1;
    const angle = Math.random() * Math.PI * 2;
    const ring = Math.sqrt(1 - u * u);
    directions.set([ring * Math.cos(angle), u, ring * Math.sin(angle)], index * 3);
    seeds.set(
      [0.5 + Math.random() ** 0.7 * 0.62, Math.random(), 1.2 + Math.random() * 2.4],
      index * 3,
    );
  }
  const strip = new Float32Array((segments + 1) * 4);
  for (let index = 0; index <= segments; index++) {
    const angle = (index / segments) * Math.PI * 2;
    strip.set([angle, -1, angle, 1], index * 4);
  }
  const buffers = [
    buffer(gl, directions),
    buffer(gl, seeds),
    buffer(gl, strip),
    buffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])),
  ];
  const particleArray = gl.createVertexArray();
  gl.bindVertexArray(particleArray);
  attribute(gl, particles.program, 'aDir', buffers[0], 3);
  attribute(gl, particles.program, 'aSeed', buffers[1], 3);
  const ringArray = gl.createVertexArray();
  gl.bindVertexArray(ringArray);
  attribute(gl, ringProgram.program, 'aRing', buffers[2], 2);
  const coreArray = gl.createVertexArray();
  gl.bindVertexArray(coreArray);
  attribute(gl, coreProgram.program, 'aQuad', buffers[3], 2);
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DEPTH_TEST);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const started = performance.now();
  let mode: OrbMode = 'standby';
  const tone = [...tones.standby];
  let spin = spins.standby;
  let level = 0;
  let clock = 0;
  let last = 0;
  let frame = 0;
  let width = 0;
  let height = 0;
  let projection = perspective(1);
  const tilt = rotation(0.35, 0, 0.2);
  const ringMatrix = new Float32Array(9);
  const pixel = Math.min(window.devicePixelRatio || 1, 1.5);

  const resize = () => {
    const box = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(box.width * pixel));
    height = Math.max(1, Math.round(box.height * pixel));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    projection = perspective(width / height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const drawParticles = (side: number, boot: number, agitate: number) => {
    gl.useProgram(particles.program);
    gl.bindVertexArray(particleArray);
    gl.uniformMatrix4fv(particles.uniform('uProj'), false, projection);
    gl.uniformMatrix3fv(particles.uniform('uTilt'), false, tilt);
    gl.uniform1f(particles.uniform('uTime'), clock);
    gl.uniform1f(particles.uniform('uSpin'), spin);
    gl.uniform1f(particles.uniform('uLevel'), level);
    gl.uniform1f(particles.uniform('uAgitate'), agitate);
    gl.uniform1f(particles.uniform('uSide'), side);
    gl.uniform1f(particles.uniform('uBoot'), boot);
    gl.uniform1f(particles.uniform('uPixel'), pixel * (height / 520));
    gl.uniform3fv(particles.uniform('uTone'), tone);
    gl.drawArrays(gl.POINTS, 0, particleCount);
  };
  const drawRings = (side: number, elapsed: number) => {
    gl.useProgram(ringProgram.program);
    gl.bindVertexArray(ringArray);
    gl.uniformMatrix4fv(ringProgram.uniform('uProj'), false, projection);
    gl.uniform3fv(ringProgram.uniform('uTone'), tone);
    gl.uniform1f(ringProgram.uniform('uSide'), side);
    gl.uniform1f(ringProgram.uniform('uSweep'), (clock * 0.18) % 1);
    rings.forEach((ring, index) => {
      const appear = reduced ? 1 : Math.min(1, Math.max(0, (elapsed - 0.1 - index * 0.2) / 0.45));
      if (!appear) return;
      const turn = clock * ring.spin * (0.4 + spin);
      const wobble = Math.sin(clock * 0.21 + index) * 0.08;
      gl.uniformMatrix3fv(
        ringProgram.uniform('uRing'),
        false,
        rotation(ring.tilt[0] + wobble, ring.tilt[1] - wobble, turn, ringMatrix),
      );
      gl.uniform1f(ringProgram.uniform('uRadius'), ring.radius * (1 + level * 0.025 * index));
      gl.uniform1f(ringProgram.uniform('uWidth'), ring.width);
      gl.uniform1f(ringProgram.uniform('uAlpha'), ring.alpha);
      gl.uniform1f(ringProgram.uniform('uAppear'), appear);
      gl.uniform1f(ringProgram.uniform('uDashes'), ring.dashes);
      gl.uniform1f(ringProgram.uniform('uDuty'), ring.duty);
      gl.uniform1f(ringProgram.uniform('uTicks'), ring.ticks);
      gl.uniform1f(ringProgram.uniform('uSweepOn'), ring.sweep ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (segments + 1) * 2);
    });
  };
  const drawCore = (boot: number) => {
    gl.useProgram(coreProgram.program);
    gl.bindVertexArray(coreArray);
    gl.uniformMatrix4fv(coreProgram.uniform('uProj'), false, projection);
    gl.uniform3fv(coreProgram.uniform('uTone'), tone);
    gl.uniform1f(coreProgram.uniform('uTime'), clock);
    gl.uniform1f(coreProgram.uniform('uLevel'), level);
    gl.uniform1f(coreProgram.uniform('uBoot'), boot);
    gl.uniform1f(
      coreProgram.uniform('uRadius'),
      0.34 * (1 + level * 0.08) * (mode === 'standby' ? 0.94 : 1) * (0.6 + 0.4 * boot),
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const render = (now: number) => {
    frame = requestAnimationFrame(render);
    if (now - last < frameMs[mode]) return;
    const delta = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    const elapsed = (now - started) / 1000;
    const target = tones[mode];
    for (let index = 0; index < 3; index++) tone[index] += (target[index] - tone[index]) * 0.08;
    spin += (spins[mode] - spin) * 0.05;
    const input = Math.max(0, Math.min(1, readLevel()));
    level += (input - level) * 0.3;
    if (!reduced) clock += delta * (1 + spin * 0.6);
    const boot = reduced ? 1 : Math.min(1, elapsed / 1.4);
    const coreBoot = reduced ? 1 : Math.min(1, elapsed / 0.5);
    const agitate = mode === 'thinking' ? 1 : mode === 'listening' ? 0.4 : 0;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawParticles(-1, boot, agitate);
    drawRings(-1, elapsed);
    drawCore(coreBoot);
    drawRings(1, elapsed);
    drawParticles(1, boot, agitate);
  };
  const visibility = () => {
    cancelAnimationFrame(frame);
    last = 0;
    if (!document.hidden) frame = requestAnimationFrame(render);
  };
  document.addEventListener('visibilitychange', visibility);
  visibility();

  return {
    setMode(next) {
      mode = next;
    },
    dispose() {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', visibility);
      observer.disconnect();
      for (const handle of buffers) gl.deleteBuffer(handle);
      for (const array of [particleArray, ringArray, coreArray]) gl.deleteVertexArray(array);
      for (const item of [particles, ringProgram, coreProgram]) gl.deleteProgram(item.program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
