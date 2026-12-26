import * as THREE from 'three';
import { FullScreenQuad } from '../vendor/three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const WORLD = `uniform sampler2D tDepth; uniform mat4 invVP;
  vec3 worldAt(vec2 uv,float d){ vec4 p=invVP*vec4(vec3(uv,d)*2.-1.,1.); return p.xyz/p.w; }`;
const quadMat = (uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
const u = value => ({ value });

/** HDR scene, ambient occlusion, sun shafts through dust, fog, bloom, shockwaves and grade. */
export class Post {
  constructor(renderer) {
    this.r = renderer;
    const half = THREE.HalfFloatType;
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: half, samples: 4 });
    this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.lit = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false });
    this.a = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false });
    this.b = this.a.clone();
    this.quad = new FullScreenQuad();
    const depth = this.scene.depthTexture;
    this.aoMat = quadMat({ tDepth: u(depth), invVP: u(new THREE.Matrix4()), vp: u(new THREE.Matrix4()), shadowM: u(new THREE.Matrix4()), shadowMap: u(null), cam: u(new THREE.Vector3()), res: u(new THREE.Vector2()), camDir: u(new THREE.Vector3()), radius: u(1.5) },
      `precision highp sampler2DShadow; varying vec2 vUv; ${WORLD}
      uniform mat4 vp,shadowM; uniform sampler2DShadow shadowMap; uniform vec3 cam,camDir; uniform vec2 res; uniform float radius;
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){
        float d=texture2D(tDepth,vUv).r; if(d>=1.){ gl_FragColor=vec4(1.,1.,d,1.); return; }
        vec3 p=worldAt(vUv,d); vec2 e=1./res;
        vec3 r1=worldAt(vUv+vec2(e.x,0.),texture2D(tDepth,vUv+vec2(e.x,0.)).r)-p, l1=p-worldAt(vUv-vec2(e.x,0.),texture2D(tDepth,vUv-vec2(e.x,0.)).r);
        vec3 u1=worldAt(vUv+vec2(0.,e.y),texture2D(tDepth,vUv+vec2(0.,e.y)).r)-p, d1=p-worldAt(vUv-vec2(0.,e.y),texture2D(tDepth,vUv-vec2(0.,e.y)).r);
        vec3 n=normalize(cross(dot(r1,r1)<dot(l1,l1)?r1:l1, dot(u1,u1)<dot(d1,d1)?u1:d1));
        float j=ign(gl_FragCoord.xy), occ=0.;
        for(int i=0;i<AO;i++){
          float k=(float(i)+j)/float(AO), a=float(i)*2.39996+j*6.2831, y=1.-k*.9;
          vec3 s=vec3(cos(a)*sqrt(1.-y*y),y,sin(a)*sqrt(1.-y*y));
          vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))), bt=cross(n,t);
          vec3 q=p+n*.05+(t*s.x+n*s.y+bt*s.z)*radius*mix(.12,1.,k*k);
          vec4 c=vp*vec4(q,1.); vec2 suv=c.xy/c.w*.5+.5;
          vec3 w=worldAt(suv,texture2D(tDepth,suv).r); float front=dot(q-w,camDir);
          occ+=step(.04,front)*smoothstep(radius*2.2,radius*.6,front);
        }
        float shaft=0.; vec3 ray=p-cam; float len=length(ray); ray/=len;
        float start=max(len-34.,0.), span=len-start;
        for(int i=0;i<MARCH;i++){
          vec3 q=cam+ray*(start+span*(float(i)+j)/float(MARCH));
          vec4 c=shadowM*vec4(q,1.); float dens=exp(-max(q.y-1.,0.)*.16);
          vec3 sc=c.xyz/c.w; float s=(sc.x<0.||sc.x>1.||sc.y<0.||sc.y>1.)?1.:texture(shadowMap,vec3(sc.xy,sc.z-.0006));
          shaft+=s*dens;
        }
        gl_FragColor=vec4(1.-occ/float(AO),shaft/float(MARCH)*span/34.,d,1.);
      }`, { AO: 12, MARCH: 14 });
    this.blurMat = quadMat({ t: u(null), dir: u(new THREE.Vector2()) },
      `varying vec2 vUv; uniform sampler2D t; uniform vec2 dir;
      void main(){ vec4 c=texture2D(t,vUv); vec2 s=c.rg; float w=1.;
        for(int i=-4;i<=4;i++){ if(i==0) continue; vec4 q=texture2D(t,vUv+dir*float(i)); float k=exp(-float(i*i)*.09)*exp(-abs(q.b-c.b)*4500.); s+=q.rg*k; w+=k; }
        gl_FragColor=vec4(s/w,c.b,1.); }`);
    this.compMat = quadMat({ t: u(this.scene.texture), tA: u(null), tDepth: u(depth), invVP: u(new THREE.Matrix4()), cam: u(new THREE.Vector3()), sunDir: u(new THREE.Vector3()), sunCol: u(new THREE.Color()), fogCol: u(new THREE.Color()), focus: u(new THREE.Vector3()), dust: u(1) },
      `varying vec2 vUv; ${WORLD} uniform sampler2D t,tA; uniform vec3 cam,sunDir,sunCol,fogCol,focus; uniform float dust;
      void main(){ vec3 c=max(texture2D(t,vUv).rgb,0.); float pk=max(c.r,max(c.g,c.b)); c*=pk>1.5?(1.5+3.*(1.-exp(-(pk-1.5)/3.)))/pk:1.; // roll off, so stacked explosions keep their colour
         vec2 a=texture2D(tA,vUv).rg; float d=texture2D(tDepth,vUv).r;
        vec3 p=worldAt(vUv,d), v=normalize(p-cam); float lum=dot(c,vec3(.3,.6,.1));
        float ao=mix(pow(a.r,1.5),1.,smoothstep(1.2,4.,lum));
        c*=mix(vec3(.2,.14,.16),vec3(1.),ao);
        float phase=.35+.65*pow(max(dot(v,sunDir)*.5+.5,0.),3.);
        float dist=length(p.xz-focus.xz), f=(1.-exp(-max(dist-26.,0.)*.013))*exp(-max(p.y-6.,0.)*.03);
        c=mix(c,fogCol*(.55+.6*a.g),clamp(f*.85,0.,.85));
        c+=sunCol*a.g*a.g*phase*.2*dust;
        gl_FragColor=vec4(c,1.); }`);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .42, .7, 1.25);
    this.waves = [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 9, 0));
    this.finMat = quadMat({ t: u(this.lit.texture), time: u(0), aspect: u(1), waves: u(this.waves), hurt: u(0), warm: u(0), expo: u(1), fade: u(1) },
      `varying vec2 vUv; uniform sampler2D t; uniform float time,aspect,hurt,warm,expo,fade; uniform vec4 waves[4];
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453); }
      void main(){ vec2 uv=vUv;
        for(int i=0;i<4;i++){ vec2 q=(vUv-waves[i].xy)*vec2(aspect,1.); float l=length(q), w=l-waves[i].z; uv-=q/max(l,.001)*vec2(1./aspect,1.)*sin(clamp(w*26.,-3.14,3.14))*waves[i].w*smoothstep(.12,0.,abs(w)); }
        vec2 c=uv-.5; float r2=dot(c,c); vec2 ca=c*r2*(.006+hurt*.03);
        vec3 k=vec3(texture2D(t,uv+ca).r,texture2D(t,uv).g,texture2D(t,uv-ca).b);
        float blur=smoothstep(.32,.5,abs(c.y)); if(blur>0.){ vec3 s=min(k,vec3(1.6)); for(int i=0;i<8;i++){ float a=float(i)*.785; s+=min(texture2D(t,uv+vec2(cos(a)/aspect,sin(a))*.0035*blur).rgb,vec3(1.6)); } k=s/9.; }
        k*=expo*(1.-r2*.75); k=aces(k*.62);
        float g=dot(k,vec3(.3,.59,.11)); k=mix(vec3(g),k,1.12);
        k+=vec3(-.012,.004,.022)*(1.-g)*(1.-g); k=mix(k,k*vec3(1.05,.98,.9),warm);
        k=mix(k,vec3(.7,.05,.02)*(g+.25),hurt*smoothstep(.08,.5,r2)*.9);
        k=pow(max(k,0.),vec3(1./2.2)); k+=(h(gl_FragCoord.xy)-.5)*.025;
        gl_FragColor=vec4(k*fade,1.); }`);
    this.vp = new THREE.Matrix4(); this.v = new THREE.Vector3();
  }
  setQuality(q) {
    this.q = q;
    this.aoMat.defines.AO = [6, 10, 14][q]; this.aoMat.defines.MARCH = [6, 12, 18][q]; this.aoMat.needsUpdate = true;
    this.scene.samples = [0, 4, 4][q]; this.scene.dispose();
  }
  setSize(w, h) {
    this.scene.setSize(w, h); this.lit.setSize(w, h);
    const k = this.q === 2 ? .6 : .5, hw = Math.ceil(w * k), hh = Math.ceil(h * k);
    this.a.setSize(hw, hh); this.b.setSize(hw, hh); this.bloom.setSize(hw, hh);
    this.aoMat.uniforms.res.value.set(hw, hh); this.finMat.uniforms.aspect.value = w / h;
    this.hw = hw; this.hh = hh;
  }
  /** Bend the picture around an explosion at a world position. */
  shock(pos, power, camera) {
    this.v.copy(pos).project(camera);
    const w = this.waves.reduce((a, b) => (a.w < b.w ? a : b));
    w.set(this.v.x * .5 + .5, this.v.y * .5 + .5, 0, Math.min(power, 3) * .006);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.quad.render(this.r); }
  render(scene, camera, sky, focus, dt) {
    const r = this.r, A = this.aoMat.uniforms, C = this.compMat.uniforms;
    for (const w of this.waves) { w.z += dt * .75; w.w = Math.max(0, w.w - w.w * dt * 3.2); }
    r.setRenderTarget(this.scene); r.clear(); r.render(scene, camera);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    A.vp.value.copy(this.vp); A.invVP.value.copy(this.vp).invert(); C.invVP.value.copy(A.invVP.value);
    A.cam.value.copy(camera.position); C.cam.value.copy(camera.position); camera.getWorldDirection(A.camDir.value);
    A.shadowM.value.copy(sky.sun.shadow.matrix); A.shadowMap.value = sky.sun.shadow.map.depthTexture;
    C.sunDir.value.copy(sky.dir); C.sunCol.value.copy(sky.color); C.fogCol.value.copy(sky.fog); C.focus.value.copy(focus);
    this.pass(this.aoMat, this.a);
    const B = this.blurMat.uniforms;
    B.t.value = this.a.texture; B.dir.value.set(1 / this.hw, 0); this.pass(this.blurMat, this.b);
    B.t.value = this.b.texture; B.dir.value.set(0, 1 / this.hh); this.pass(this.blurMat, this.a);
    C.tA.value = this.a.texture; this.pass(this.compMat, this.lit);
    this.bloom.render(r, null, this.lit, dt, false);
    this.finMat.uniforms.time.value = (this.finMat.uniforms.time.value + dt) % 10;
    this.pass(this.finMat, null);
  }
}
