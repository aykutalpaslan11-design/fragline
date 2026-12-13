// Post-processing for the match view: the world + viewmodel are drawn into one HDR target,
// then a cheap dual-filter bloom, filmic tone mapping, a CS2-style colour grade, vignette and
// anti-aliasing (MSAA on high, FXAA on medium) are applied in a single final pass.
// Low quality skips all of this and renders straight to the screen.
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const PREFILTER = `uniform sampler2D tSrc; uniform vec2 texel; uniform float threshold; uniform float knee; varying vec2 vUv;
vec3 q(vec2 o){ return texture2D(tSrc, vUv + o * texel).rgb; }
void main(){
  vec3 c = (q(vec2(-1.0,-1.0)) + q(vec2(1.0,-1.0)) + q(vec2(-1.0,1.0)) + q(vec2(1.0,1.0))) * 0.25;
  c = min(c, vec3(24.0)); // tame fireflies
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, br - threshold) / max(br, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}`;
// dual-kawase style down/up sampling
const DOWN = `uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv + vec2(-1.0,-1.0) * texel).rgb; s += texture2D(tSrc, vUv + vec2(1.0,-1.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(-1.0,1.0) * texel).rgb; s += texture2D(tSrc, vUv + vec2(1.0,1.0) * texel).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;
const UP = `uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 texel; uniform float addW; varying vec2 vUv;
void main(){
  vec3 s = vec3(0.0);
  s += texture2D(tSrc, vUv + vec2(-2.0, 0.0) * texel).rgb; s += texture2D(tSrc, vUv + vec2(2.0, 0.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0,-2.0) * texel).rgb; s += texture2D(tSrc, vUv + vec2(0.0, 2.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(-1.0,-1.0) * texel).rgb * 2.0; s += texture2D(tSrc, vUv + vec2(1.0,-1.0) * texel).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(-1.0, 1.0) * texel).rgb * 2.0; s += texture2D(tSrc, vUv + vec2(1.0, 1.0) * texel).rgb * 2.0;
  gl_FragColor = vec4(s / 12.0 + texture2D(tAdd, vUv).rgb * addW, 1.0);
}`;
const COMPOSITE = `uniform sampler2D tColor; uniform sampler2D tBloom; uniform vec2 texel; uniform float bloomStr; uniform float exposure;
uniform float sat; uniform float contrast; uniform vec3 shadowTint; uniform vec3 highTint; uniform float vignette; uniform float fxaa;
uniform float time; uniform float grain; uniform float hurt; uniform float sharpen; varying vec2 vUv;
vec3 fl_rrtOdt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 fl_aces(vec3 c){
  const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c = I * (c / 0.6); c = fl_rrtOdt(c); return clamp(O * c, 0.0, 1.0);
}
float L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 tm(vec3 c){ return c / (1.0 + L(c)); }
vec3 S(vec2 o){ return texture2D(tColor, vUv + o * texel).rgb; }
vec3 fxaaSample(){
  vec3 nw = S(vec2(-1.0,-1.0)), ne = S(vec2(1.0,-1.0)), sw = S(vec2(-1.0,1.0)), se = S(vec2(1.0,1.0)), m = S(vec2(0.0));
  float lNW = L(tm(nw)), lNE = L(tm(ne)), lSW = L(tm(sw)), lSE = L(tm(se)), lM = L(tm(m));
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.03, lMax * 0.12)) return m;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * texel;
  vec3 a = 0.5 * (texture2D(tColor, vUv + dir * (1.0/3.0 - 0.5)).rgb + texture2D(tColor, vUv + dir * (2.0/3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tColor, vUv - dir * 0.5).rgb + texture2D(tColor, vUv + dir * 0.5).rgb);
  float lB = L(tm(b));
  return (lB < lMin || lB > lMax) ? a : b;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec3 c = fxaa > 0.5 ? fxaaSample() : texture2D(tColor, vUv).rgb;
  if (sharpen > 0.0) { vec3 n = (S(vec2(1.0,0.0)) + S(vec2(-1.0,0.0)) + S(vec2(0.0,1.0)) + S(vec2(0.0,-1.0))) * 0.25; c = max(c + (c - n) * sharpen, 0.0); }
  c += texture2D(tBloom, vUv).rgb * bloomStr;
  c = fl_aces(c * exposure);
  // grade in display space
  vec3 g = toSRGB(c);
  float l = L(g);
  g = mix(vec3(l), g, sat);
  g = mix(g * shadowTint, g * highTint, smoothstep(0.15, 0.85, l));
  g = (g - 0.5) * contrast + 0.5 + 0.004;
  // vignette + a touch of film grain
  vec2 d = vUv - 0.5; d.x *= 1.25;
  float v = 1.0 - vignette * smoothstep(0.25, 0.95, length(d) * 1.35);
  g *= v;
  g = mix(g, g * vec3(1.25, 0.55, 0.5), hurt * smoothstep(0.2, 0.8, length(d) * 1.4));
  g += (hash(vUv * 1000.0 + time) - 0.5) * grain;
  gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
}`;

export class Post {
  constructor(R, quality, look = {}) {
    this.R = R; this.q = quality;
    const type = THREE.HalfFloatType;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type, samples: quality === 'high' ? 4 : 0, depthBuffer: true });
    this.levels = quality === 'high' ? 5 : 4;
    this.down = []; this.up = [];
    for (let i = 0; i < this.levels; i++) {
      this.down.push(new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
      this.up.push(new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
    }
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.mPre = mk(PREFILTER, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1.25 }, knee: { value: 0.7 } });
    this.mDown = mk(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mUp = mk(UP, { tSrc: { value: null }, tAdd: { value: null }, texel: { value: new THREE.Vector2() }, addW: { value: 1 } });
    this.mComp = mk(COMPOSITE, {
      tColor: { value: null }, tBloom: { value: null }, texel: { value: new THREE.Vector2() }, bloomStr: { value: 0.22 }, exposure: { value: 1.12 },
      sat: { value: 1.12 }, contrast: { value: 1.07 }, shadowTint: { value: new THREE.Color(0.93, 0.98, 1.06) }, highTint: { value: new THREE.Color(1.05, 1.0, 0.93) },
      vignette: { value: 0.32 }, fxaa: { value: quality === 'high' ? 0 : 1 }, time: { value: 0 }, grain: { value: 0.012 }, hurt: { value: 0 }, sharpen: { value: quality === 'high' ? 0.18 : 0.1 },
    });
    this.setLook(look);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mComp); this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size = new THREE.Vector2();
    this.time = 0;
  }
  setLook(l) {
    const U = this.mComp.uniforms;
    if (l.exposure != null) U.exposure.value = l.exposure;
    if (l.sat != null) U.sat.value = l.sat;
    if (l.contrast != null) U.contrast.value = l.contrast;
    if (l.bloom != null) U.bloomStr.value = l.bloom;
    if (l.shadowTint) U.shadowTint.value.setRGB(...l.shadowTint);
    if (l.highTint) U.highTint.value.setRGB(...l.highTint);
  }
  setSize() {
    this.R.getDrawingBufferSize(this.size);
    const w = Math.max(4, this.size.x), h = Math.max(4, this.size.y);
    this.rt.setSize(w, h);
    let bw = Math.max(2, w >> 1), bh = Math.max(2, h >> 1);
    for (let i = 0; i < this.levels; i++) { this.down[i].setSize(bw, bh); this.up[i].setSize(bw, bh); bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); }
    this.mComp.uniforms.texel.value.set(1 / w, 1 / h);
  }
  pass(mat, target) { this.quad.material = mat; this.R.setRenderTarget(target); this.R.render(this.qScene, this.qCam); }
  render(scene, cam, vmScene, vmCam, showVm, dt = 0.016, fx = {}) {
    const R = this.R;
    if (this.rt.width < 8) this.setSize();
    R.autoClear = false;
    R.setRenderTarget(this.rt); R.clear();
    R.render(scene, cam);
    if (showVm) { R.clearDepth(); R.render(vmScene, vmCam); }
    // bloom
    const P = this.mPre.uniforms; P.tSrc.value = this.rt.texture; P.texel.value.set(1 / this.rt.width, 1 / this.rt.height);
    this.pass(this.mPre, this.down[0]);
    for (let i = 1; i < this.levels; i++) {
      const D = this.mDown.uniforms; D.tSrc.value = this.down[i - 1].texture; D.texel.value.set(0.5 / this.down[i - 1].width, 0.5 / this.down[i - 1].height);
      this.pass(this.mDown, this.down[i]);
    }
    let src = this.down[this.levels - 1];
    for (let i = this.levels - 2; i >= 0; i--) {
      const Up = this.mUp.uniforms; Up.tSrc.value = src.texture; Up.tAdd.value = this.down[i].texture; Up.texel.value.set(0.5 / src.width, 0.5 / src.height); Up.addW.value = 1;
      this.pass(this.mUp, this.up[i]); src = this.up[i];
    }
    const C = this.mComp.uniforms;
    this.time = (this.time + dt) % 100;
    C.tColor.value = this.rt.texture; C.tBloom.value = src.texture; C.time.value = this.time; C.hurt.value = fx.hurt || 0;
    this.pass(this.mComp, null);
  }
  dispose() {
    this.rt.dispose(); for (const t of [...this.down, ...this.up]) t.dispose();
    for (const m of [this.mPre, this.mDown, this.mUp, this.mComp]) m.dispose();
    this.quad.geometry.dispose();
  }
}
