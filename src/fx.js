// Graphics levels 3 to 9: everything that happens after the scene is drawn, plus the mirror, lamps and rain.
// 3 height haze, 4 ambient occlusion, 5 mirror, 6 bloom and lamps, 7 mist, 8 motion blur and spray, 9 film look.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U } from './look.js';
import { rng } from './world.js';

const LAMPS = 6, HALF = THREE.HalfFloatType;
const VERT = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
// Positions are relative to the camera, so large map coordinates do not lose precision.
const COMMON = `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 invPR; uniform vec3 cam;
vec3 rel(vec2 uv){vec4 p=invPR*vec4(vec3(uv,texture2D(tDepth,uv).r)*2.-1.,1.);return p.xyz/p.w;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;
const pass = (fragmentShader, uniforms, extra = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra }));
const V = (...a) => ({ value: new THREE.Vector3(...a) });

export class Fx {
  constructor(renderer) {
    this.r = renderer; const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false, ...o });
    this.main = rt({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }); this.half = rt(); this.soft = rt(); this.mirror = rt({ depthBuffer: true }); this.chain = Array.from({ length: 5 }, () => rt()); this.up = Array.from({ length: 4 }, () => rt());
    U.tRefl.value = this.mirror.texture; this.cam = new THREE.PerspectiveCamera(); this.prev = new THREE.Matrix4(); this.prevPos = new THREE.Vector3(); this.size = new THREE.Vector2();
    const common = this.common = { tDepth: { value: this.main.depthTexture }, invPR: { value: new THREE.Matrix4() }, cam: V(), px: { value: new THREE.Vector2() }, proj: { value: 1 }, aspect: { value: 1 }, right: V(), up: V(), time: U.uTime, lamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1e4, 0, 0)) }, heads: { value: [new THREE.Vector3(), new THREE.Vector3()] }, headDir: V(0, 0, 1), headOn: { value: 0 }, floorY: { value: 0 }, mist: { value: 0 }, haze: { value: new THREE.Color() }, busInv: { value: new THREE.Matrix4() }, tGrain: U.tGrain };
    // Half resolution: occlusion in alpha, lit mist in rgb
    this.gather = pass(`${COMMON} uniform vec2 px; uniform float proj,aspect,time,headOn,floorY,mist; uniform vec3 right,up,headDir,heads[2]; uniform vec4 lamps[${LAMPS}]; uniform sampler2D tGrain;
      float occlusion(vec3 p, float j){ // GTAO, two slices. Steps bunch up close in, so 15 cm gaps and 1 m corners both register.
        vec3 a=rel(vUv+vec2(px.x,0.))-p,b=p-rel(vUv-vec2(px.x,0.)),c=rel(vUv+vec2(0.,px.y))-p,d=p-rel(vUv-vec2(0.,px.y)); vec3 n=normalize(cross(dot(a,a)<dot(b,b)?a:b,dot(c,c)<dot(d,d)?c:d)), v=normalize(-p);
        float R=1.1, pr=min(R*proj/length(p),.3); if(pr<px.y*2.) return 1.; float vis=0.; p+=n*.012*(1.+length(p)*.05);
        for(int i=0;i<2;i++){ float f=(float(i)+j)*1.5708; vec2 o=vec2(cos(f),sin(f)); vec3 D=right*o.x+up*o.y, oD=D-dot(D,v)*v, ax=normalize(cross(D,v)), pn=n-ax*dot(n,ax); float pl=max(length(pn),1e-4), cn=clamp(dot(pn,v)/pl,0.,1.), g=sign(dot(oD,pn))*acos(cn); vec2 h;
          for(int s=0;s<2;s++){ float sd=float(s)*2.-1., low=cos(g+sd*1.5708), m=low; for(int k=0;k<4;k++){ float t=(float(k)+.35+.65*fract(j*7.3+float(k)*.618))/4.; t*=t; vec2 uv=vUv+sd*o*pr*t*vec2(1./aspect,1.); vec3 q=rel(uv)-p; float l=length(q); m=max(m,mix(low,dot(q,v)/l,clamp(2.5-l/R*2.,0.,1.))); } h[s]=sd*acos(clamp(m,-1.,1.)); }
          float h0=g+max(h.x-g,-1.5708), h1=g+min(h.y-g,1.5708); vis+=pl*.25*(2.*cn+2.*(h0+h1)*sin(g)-cos(2.*h0-g)-cos(2.*h1-g)); }
        return clamp(vis*.5,0.,1.); }
      void main(){ vec3 p=rel(vUv); float d=length(p), j=ign(gl_FragCoord.xy), ao=d<140.?mix(occlusion(p,j),1.,smoothstep(90.,140.,d)):1.; vec3 sum=vec3(0.);
        #if LEVEL >= 7
        if(mist>0.){ vec3 dir=p/d; float end=min(d,75.), dt=end/24.; for(int i=0;i<24;i++){ float t=(float(i)+j)*dt; vec3 w=dir*t; float y=w.y+cam.y-floorY, n=texture2D(tGrain,(w.xz+cam.xz+time*.5)/31.+w.y*.05).r, den=mist*exp(-max(0.,y)*.16)*(.45+1.1*n); vec3 li=vec3(0.);
          for(int k=0;k<${LAMPS};k++){ vec3 l=lamps[k].xyz-w; float q=dot(l,l)+.25; li+=lamps[k].w*vec3(1.,.6,.24)*smoothstep(.25,.95,l.y/sqrt(q))*3.2/(q+.6); li+=lamps[k].w*vec3(1.,.6,.24)*.5/(q+.15); }
          for(int k=0;k<2;k++){ vec3 l=w-heads[k]; float a=length(l), c=dot(l/a,headDir); li+=headOn*vec3(1.,.9,.7)*smoothstep(.95,.995,c)*3./(6.+a*a*.3); }
          sum+=li*den*dt; } }
        #endif
        gl_FragColor=vec4(sum,ao); }`, common);
    // Edge-aware blur: neighbours at another depth do not count
    this.blur = pass(`${COMMON} uniform sampler2D tIn; uniform vec2 px; void main(){ float z=length(rel(vUv)), w=0.; vec4 s=vec4(0.); for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){ vec2 uv=vUv+(vec2(x,y)+.5)*px; float q=length(rel(uv)), k=exp(-abs(q-z)/(.02*z+.03)); s+=texture2D(tIn,uv)*k; w+=k; } gl_FragColor=s/max(w,1e-3); if(w<1e-3) gl_FragColor=texture2D(tIn,vUv); }`, { ...common, tIn: { value: this.half.texture } });
    this.down = pass(`varying vec2 vUv; uniform sampler2D tIn; uniform vec2 d; uniform float first; vec3 s(vec2 o){vec3 c=min(texture2D(tIn,vUv+o*d).rgb,vec3(24.)); if(first>.5){float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-1.15)/max(l,1e-3);} return c;} void main(){gl_FragColor=vec4((s(vec2(-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.))+s(vec2(0.)))*.2,1.);}`, { tIn: { value: null }, d: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.grow = pass(`varying vec2 vUv; uniform sampler2D tIn,tBase; uniform vec2 d; void main(){vec3 c=texture2D(tIn,vUv).rgb*4.; for(int i=0;i<4;i++){vec2 o=i==0?vec2(1.,0.):i==1?vec2(-1.,0.):i==2?vec2(0.,1.):vec2(0.,-1.); c+=texture2D(tIn,vUv+o*d).rgb*2.+texture2D(tIn,vUv+(o+o.yx*vec2(1.,-1.))*d).rgb;} gl_FragColor=vec4(texture2D(tBase,vUv).rgb+c/16.*.8,1.);}`, { tIn: { value: null }, tBase: { value: null }, d: { value: new THREE.Vector2() } });
    this.final = pass(`${COMMON} uniform sampler2D tScene,tSoft,tBloom; uniform vec2 px; uniform mat4 prevVP,busInv; uniform vec3 prevShift,haze; uniform float time,floorY,thick,blurOn,inside,debugAO,day;
      bool isBus(vec3 p){vec3 b=abs((busInv*vec4(p,1.)).xyz-vec3(0.,1.7,2.)); return b.x<1.55&&b.y<1.75&&b.z<5.9;}
      vec3 lit(vec2 uv){ return texture2D(tScene,uv).rgb; }
      void main(){ vec3 p=rel(vUv); float d=length(p), raw=texture2D(tDepth,vUv).r; vec3 c;
        #if LEVEL >= 9
        vec2 e=(vUv-.5)*dot(vUv-.5,vUv-.5)*.012; c=vec3(lit(vUv-e).r,lit(vUv).g,lit(vUv+e).b);
        #else
        c=lit(vUv);
        #endif
        #if LEVEL >= 8
        if(blurOn>0.&&d<500.&&!isBus(p)){ vec4 q=prevVP*vec4(p+prevShift,1.); vec2 v=(vUv-(q.xy/q.w*.5+.5))*blurOn; float l=length(v); v*=min(l,.035)/max(l,1e-5); if(l>.0008){ float j=ign(gl_FragCoord.xy), w=1.; for(int i=0;i<12;i++){ vec2 uv=vUv+v*((float(i)+j)/12.-.5); if(!isBus(rel(uv))){c+=lit(uv);w++;} } c/=w; } }
        #endif
        #if LEVEL >= 4
        vec4 s=texture2D(tSoft,vUv); float lum=dot(c,vec3(.3,.6,.1)), ao=mix(1.,s.a,inside>.5?.45:1.); ao=mix(pow(ao,1.35),1.,smoothstep(.55,1.6,lum)); c*=mix(vec3(1.),vec3(ao)+(1.-ao)*c*.25,step(raw,.99999));
        #endif
        float y=p.y+cam.y-floorY, f=raw>.99999?0.:(1.-smoothstep(700.,2600.,d))*(1.-exp(-max(0.,d-12.)*thick*exp(-clamp((y+cam.y-floorY)*.5,-20.,200.)*.012))); c=mix(c,haze,clamp(f,0.,.88)); // haze lies in the valley
        #if LEVEL >= 7
        c+=s.rgb;
        #endif
        #if LEVEL >= 6
        c+=texture2D(tBloom,vUv).rgb*.16;
        #endif
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #if LEVEL >= 9
        vec3 g=gl_FragColor.rgb; float L=dot(g,vec3(.3,.59,.11)), sat=max(g.r,max(g.g,g.b))-min(g.r,min(g.g,g.b)); vec3 k=mix(vec3(L),g,.9); k=mix(k,k*k*(3.-2.*k),.35); k+=vec3(-.022,.006,.026)*(1.-smoothstep(0.,.5,L))+vec3(.045,.018,-.035)*smoothstep(.4,.95,L);
        g=mix(k,g,smoothstep(.45,.75,g.r-max(g.g,g.b))*.8); // the red of the bus stays red
        vec2 o=vUv-.5; g*=1.-dot(o,o)*.62; g+=(fract(sin(dot(gl_FragCoord.xy+fract(time*7.3)*311.,vec2(12.9898,78.233)))*43758.5453)-.5)*.032; gl_FragColor.rgb=g;
        #endif
        if(debugAO>.5) gl_FragColor=vec4(vec3(texture2D(tSoft,vUv).a),1.); }`,
      { ...common, tScene: { value: this.main.texture }, tSoft: { value: this.soft.texture }, tBloom: { value: this.up[0].texture }, prevVP: { value: new THREE.Matrix4() }, prevShift: V(), thick: { value: 0 }, blurOn: { value: 0 }, inside: { value: 0 }, debugAO: { value: 0 }, day: { value: 1 } }, { toneMapped: true });
    this.pool = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ffb45e', 0, 24, 1.6); l.visible = false; return l; });
    this.weather();
  }
  weather() {
    const r = rng(3), N = 3200, P = new Float32Array(N * 6), E = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const a = [r(), r(), r()]; P.set([...a, ...a], i * 6); E[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('end', new THREE.BufferAttribute(E, 1)); this.wind = V();
    const shared = { cam: this.common.cam, busInv: this.common.busInv, time: U.uTime, wind: this.wind, tint: { value: new THREE.Color() } };
    // Drops live in a box that wraps round the camera. None are drawn inside the bus.
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: shared, vertexShader: `attribute float end; uniform vec3 cam,wind; uniform float time; uniform mat4 busInv; varying float a; void main(){ vec3 B=vec3(26.,16.,26.), v=vec3(wind.x,-11.,wind.z); vec3 p=mod(position*B+v*time*(.85+.3*position.x)-cam,B)-B*.5; vec3 b=abs((busInv*vec4(p,1.)).xyz-vec3(0.,1.7,2.)); a=(1.-end)*smoothstep(13.,6.,length(p.xz))*smoothstep(.4,1.5,length(p)); if(b.x<1.4&&b.y<1.7&&b.z<5.8) a=0.; p-=v*.045*end; gl_Position=projectionMatrix*viewMatrix*vec4(p+cam,1.); }`, fragmentShader: 'uniform vec3 tint; varying float a; void main(){ if(a<=0.) discard; gl_FragColor=vec4(tint,a*.42);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    // Splashes on the road round the bus, and spray behind the rear wheels
    const M = 900, sp = new Float32Array(M * 3); for (let i = 0; i < M * 3; i++) sp[i] = r(); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); this.bus = { value: new THREE.Matrix4() }; this.speed = { value: 0 };
    this.splash = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...shared, bus: this.bus, speed: this.speed, px: this.common.px }, vertexShader: `uniform mat4 bus; uniform float time,speed; uniform vec2 px; varying float a; void main(){ vec3 q=position; float t; vec3 p; float s;
      if(q.z<.45){ t=fract(time*(.9+q.x)+q.y*7.); float side=q.x>.5?1.:-1.; p=vec3(side*(1.+.35*(q.y-.5)+.5*t*(q.z-.1)),.12+t*(.5+q.z*2.2)*(1.-t*.75)*min(1.,speed/10.),-.5-t*(1.5+speed*.28)*(.5+q.y)); s=.16+.55*t; a=(1.-t)*.16*smoothstep(2.,9.,speed); }
      else { float k=floor(time*3.+q.x*9.); t=fract(time*3.+q.x*9.); vec2 h=fract(sin(vec2(k*12.9+q.x*91.,k*7.1+q.y*57.))*437.5); p=vec3((h.x-.5)*9.-1.5,.03+t*.07,(h.y-.35)*34.); s=.035+.05*t; a=(1.-t)*.5; if(abs(p.x)<1.3&&p.z>-3.6&&p.z<7.6) a=0.; }
      vec4 m=viewMatrix*bus*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(90.,s*projectionMatrix[1][1]*.25/px.y/-m.z); }`, fragmentShader: 'uniform vec3 tint; varying float a; void main(){ float d=length(gl_PointCoord-.5); if(d>.5||a<=0.) discard; gl_FragColor=vec4(tint,a*smoothstep(.5,.05,d));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.rain.frustumCulled = this.splash.frustumCulled = false; this.rain.visible = this.splash.visible = false;
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 12.4).rotateX(-Math.PI / 2).translate(0, .03, 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, vertexShader: 'varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v; void main(){vec2 q=max(vec2(0.),(abs(v)-vec2(.5,.84))/vec2(.5,.16)); gl_FragColor=vec4(0.,0.,0.,.62*pow(max(0.,1.-length(q)),1.5));}' })); this.shade.visible = false; // soft contact shadow under the bus
  }
  attach(scene) { scene.add(...this.pool, this.rain, this.splash, this.shade); }
  setLevel(n) { for (const q of [this.gather, this.final]) { q.material.defines = { LEVEL: n }; q.material.needsUpdate = true; } this.cut = true; }
  resize() {
    const s = this.r.getDrawingBufferSize(this.size), w = s.x, h = s.y, a = Math.ceil(w / 2), b = Math.ceil(h / 2); if (this.main.width === w && this.main.height === h) return;
    this.main.setSize(w, h); for (const t of [this.half, this.soft, this.mirror]) t.setSize(a, b); this.chain.forEach((t, i) => t.setSize(Math.max(2, a >> i), Math.max(2, b >> i))); this.up.forEach((t, i) => t.setSize(Math.max(2, a >> i), Math.max(2, b >> i))); this.common.px.value.set(1 / a, 1 / b);
  }
  // The scene seen from below the road plane. Nothing under that plane is drawn.
  reflect(scene, camera, root, hide) {
    const n = new THREE.Vector3(0, 1, 0).transformDirection(root.matrixWorld), p = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld), d = -n.dot(p), c = this.cam; U.uPlane.value.set(n.x, n.y, n.z, d);
    const flip = new THREE.Matrix4().set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, -2 * n.x * d, -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, -2 * n.y * d, -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, -2 * n.z * d, 0, 0, 0, 1);
    const at = camera.position.clone().applyMatrix4(flip), dir = camera.getWorldDirection(new THREE.Vector3()), to = camera.position.clone().add(dir).applyMatrix4(flip); c.position.copy(at); c.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(n); c.lookAt(to); c.near = camera.near; c.far = 700; c.fov = camera.fov; c.aspect = camera.aspect; c.updateProjectionMatrix(); c.updateMatrixWorld();
    U.uRefl.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p).applyMatrix4(c.matrixWorldInverse), k = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = c.projectionMatrix.elements, q = new THREE.Vector4((Math.sign(k.x) + e[8]) / e[0], (Math.sign(k.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); k.multiplyScalar(2 / k.dot(q)); e[2] = k.x; e[6] = k.y; e[10] = k.z + 1 - .003; e[14] = k.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const was = hide.map(o => o.visible), auto = this.r.shadowMap.autoUpdate; hide.forEach(o => { o.visible = false; }); this.r.shadowMap.autoUpdate = false; U.uMirror.value = 0; U.tRefl.value = null;
    this.r.setRenderTarget(this.mirror); this.r.clear(); this.r.render(scene, c); this.r.setRenderTarget(null); this.r.shadowMap.autoUpdate = auto; hide.forEach((o, i) => { o.visible = was[i]; }); U.tRefl.value = this.mirror.texture;
  }
  // c: { level, night 0-1, rain, time, haze, lamps, lights, root, speed, inside, floor, hide, dt }
  before(c, camera) {
    const k = this.common, n = c.level; U.uTime.value = c.time; U.uNight.value = n >= 6 ? c.night : 0; U.uWet.value = c.rain && n >= 2 ? 1 : 0; this.rain.visible = c.rain; this.splash.visible = c.rain && n >= 8 && !c.inside; this.shade.visible = n >= 4; this.speed.value = Math.max(0, c.speed);
    c.root.updateMatrixWorld(true); this.bus.value.copy(c.root.matrixWorld); this.shade.position.copy(c.root.position); this.shade.quaternion.copy(c.root.quaternion); k.cam.value.copy(camera.position); this.rain.material.uniforms.tint.value.copy(c.haze).lerp(new THREE.Color('#fff'), .35).multiplyScalar(c.night ? 2.2 : 1.1); this.wind.value.set(1.2, 0, .6);
    k.busInv.value.copy(c.root.matrixWorld); k.busInv.value.elements[12] -= camera.position.x; k.busInv.value.elements[13] -= camera.position.y; k.busInv.value.elements[14] -= camera.position.z; k.busInv.value.invert();
    const near = n >= 6 && c.night ? c.lamps.map(l => ({ p: l.p, d: l.p.distanceTo(c.root.position) })).filter(l => l.d < 130).sort((a, b) => a.d - b.d) : [], fade = d => c.night * THREE.MathUtils.smoothstep(130 - d, 0, 50);
    k.lamps.value.forEach((v, i) => near[i] ? v.set(near[i].p.x - camera.position.x, near[i].p.y - camera.position.y, near[i].p.z - camera.position.z, fade(near[i].d)) : v.set(0, -1e4, 0, 0)); this.pool.forEach((l, i) => { l.visible = n >= 6; if (near[i]) { l.position.copy(near[i].p); l.position.y -= .3; } l.intensity = near[i] ? 95 * fade(near[i].d) : 0; });
    k.headOn.value = c.lights * .8; k.headDir.value.set(0, -.07, 1).transformDirection(c.root.matrixWorld); [1, -1].forEach((s, i) => k.heads.value[i].set(s * .87, 1.01, 7.6).applyMatrix4(c.root.matrixWorld).sub(camera.position));
    k.floorY.value = c.floor; k.mist.value = n >= 7 ? (c.rain ? .2 : .13) * c.night : 0;
  }
  render(scene, camera, c) {
    const r = this.r, n = c.level, k = this.common, f = this.final.material.uniforms; this.resize(); this.before(c, camera);
    camera.updateMatrixWorld(); const mirror = n >= 5 && c.rain && !(c.inside && c.cheap); if (mirror) this.reflect(scene, camera, c.root, [this.rain, this.splash, this.shade, ...c.hide]); U.uMirror.value = mirror ? 1 : 0;
    if (n < 3) { r.setRenderTarget(null); r.render(scene, camera); return; }
    r.setRenderTarget(this.main); r.render(scene, camera);
    const view = camera.matrixWorldInverse.clone().setPosition(0, 0, 0), vp = camera.projectionMatrix.clone().multiply(view); k.invPR.value.copy(vp).invert(); k.proj.value = camera.projectionMatrix.elements[5] * .5; k.aspect.value = camera.aspect; const e = camera.matrixWorld.elements; k.right.value.set(e[0], e[1], e[2]); k.up.value.set(e[4], e[5], e[6]);
    const run = (q, t) => { r.setRenderTarget(t); q.render(r); };
    if (n >= 4) { run(this.gather, this.half); run(this.blur, this.soft); }
    if (n >= 6) {
      const d = this.down.material.uniforms, g = this.grow.material.uniforms; let src = this.main; this.chain.forEach((t, i) => { d.tIn.value = src.texture; d.d.value.set(1 / src.width, 1 / src.height); d.first.value = i ? 0 : 1; run(this.down, t); src = t; });
      for (let i = 3; i >= 0; i--) { g.tIn.value = src.texture; g.tBase.value = this.chain[i].texture; g.d.value.set(1 / src.width, 1 / src.height); run(this.grow, this.up[i]); src = this.up[i]; }
    }
    f.prevVP.value.copy(this.prev); f.prevShift.value.copy(camera.position).sub(this.prevPos); f.blurOn.value = this.cut || f.prevShift.value.length() > 3 ? 0 : Math.min(1.2, .5 / 60 / Math.max(.004, c.dt)); this.cut = false; f.haze.value.copy(c.haze); f.inside.value = c.inside ? 1 : 0; f.thick.value = c.rain ? .0042 : .00045;
    r.setRenderTarget(null); this.final.render(r); this.prev.copy(vp); this.prevPos.copy(camera.position);
  }
}
