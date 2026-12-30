// 空中戦の見た目。敵機・ミサイル・曳光弾・煙・爆発・翼端の雲を、景色と同じ3D空間に描く。
// 勝敗や当たり判定には関わらず、combat.js の状態を読むだけ。
import * as T from 'three';
import {missileLength} from './combat.js?v=carrier-formation';
import {gunMuzzles} from './gun-mounts.js';
import {skyGLSL,noiseMap} from './atmosphere.js';
import {builder} from './builder.js';

const STREAKS=1500,PUFFS=620;
const rnd=(a,b)=>a+Math.random()*(b-a);
const finish='\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor.rgb*=gl_FragColor.a;gl_FragColor.a*=1.-vAdd;\n}';
const blend={transparent:true,depthWrite:false,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,blendEquation:T.AddEquation};

function instanced(count,names,vertexShader,fragmentShader,order,scene){
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));g.setIndex([0,1,2,0,2,3]);
  const data={};
  for(const [name,size] of names){const a=new T.InstancedBufferAttribute(new Float32Array(count*size),size);a.setUsage(T.DynamicDrawUsage);g.setAttribute(name,a);data[name]=a;}
  const m=new T.ShaderMaterial({...blend,uniforms:{noiseMap:{value:noiseMap},pixel:{value:.002}},vertexShader,fragmentShader});
  const mesh=new T.Mesh(g,m);mesh.frustumCulled=false;mesh.renderOrder=order;scene.add(mesh);
  let n=0;
  return {uniforms:m.uniforms,get room(){return n<count;},begin(){n=0;},put(values){
    if(n>=count)return;for(let i=0;i<names.length;i++)data[names[i][0]].array.set(values[i],n*names[i][1]);n++;
  },end(){g.instanceCount=n;mesh.visible=n>0;for(const k in data){data[k].clearUpdateRanges();data[k].addUpdateRange(0,n*data[k].itemSize);data[k].needsUpdate=true;}}};
}
function droneGeometry(){
  // 無人機。操縦席の代わりに、機首に感知器の帯がある。
  const b=builder(),sides=14,rings=[[-5.3,.03,.03,-.05],[-4.4,.26,.19,-.03],[-3.1,.52,.36,.02],[-1.7,.80,.56,.08],[-.2,1.02,.62,.08],[1.5,1.08,.52,.04],[3.2,.92,.36,.02],[3.9,.80,.27,.02]];
  const pos=[],col=[],c=new T.Color();
  const at=([z,w,h,y],i)=>{const a=i/sides*Math.PI*2,x=Math.cos(a),u=Math.sin(a);return [Math.sign(x)*Math.pow(Math.abs(x),.8)*w,y+Math.sign(u)*Math.pow(Math.abs(u),u>0?1:1.5)*h,z];};
  for(let r=0;r<rings.length-1;r++)for(let i=0;i<sides;i++){
    const A=at(rings[r],i),B=at(rings[r],i+1),C=at(rings[r+1],i+1),D=at(rings[r+1],i);pos.push(...A,...C,...B,...A,...D,...C);
    c.set(r===0?'#2f3639':r===2?'#20272b':(i<sides/2?'#a9b0ae':'#747d80'));for(let k=0;k<6;k++)col.push(c.r,c.g,c.b);
  }
  const f=new T.BufferGeometry();f.setAttribute('position',new T.Float32BufferAttribute(pos,3));f.setAttribute('color',new T.Float32BufferAttribute(col,3));f.computeVertexNormals();b.add(f,null);
  const plate=(points,t,color)=>{ // 薄い翼。中央を厚く、縁を鋭く
    const mid=points.reduce((s,p)=>s.map((v,i)=>v+p[i]/points.length),[0,0,0]),q=[],u=new T.Vector3(...points[1]).sub(new T.Vector3(...points[0])),v=new T.Vector3(...points[2]).sub(new T.Vector3(...points[0])),n=u.cross(v).normalize().multiplyScalar(t);
    for(const s of [1,-1])for(let i=0;i<points.length;i++){const a=points[i],d=points[(i+1)%points.length],m=[mid[0]+n.x*s,mid[1]+n.y*s,mid[2]+n.z*s];q.push(...(s>0?[...m,...a,...d]:[...m,...d,...a]));}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(q,3));g.computeVertexNormals();b.add(g,color);
  };
  for(const s of [-1,1]){
    plate([[s*.7,.02,-2],[s*4.5,-.04,1.9],[s*4.35,-.04,2.7],[s*.8,.02,2.9]],.10,'#98a1a1');
    plate([[s*3.9,-.03,1.35],[s*4.5,-.04,1.95],[s*4.37,-.04,2.72],[s*3.75,-.03,2.75]],.11,'#d4562f');
    plate([[s*.85,.35,1.7],[s*1.55,2.0,3.2],[s*1.6,2.0,3.95],[s*.95,.3,3.6]],.028,'#848e90');
    plate([[s*1.32,1.45,2.7],[s*1.56,2.02,3.2],[s*1.61,2.02,3.97],[s*1.4,1.45,3.84]],.04,'#d4562f');
    b.box(s*.98,-.12,-.8,.5,.62,1.5,'#5e676b').box(s*1.0,-.12,-1.57,.42,.5,.08,'#0d1012');
    b.tube(s*.42,.02,4.05,.36,.31,.5,'#33383a','z',12).tube(s*2.5,-.25,1.2,.09,.09,2.4,'#dcd8cc','z',8);
  }
  b.box(0,.33,-3.0,.62,.08,.5,'#ff8a3c').box(0,.72,.6,.10,.18,3.4,'#4b5559');
  return b.build(null).geometry;
}
export function createCombatFx(scene){
  const streaks=instanced(STREAKS,[['a',3],['b',3],['w',2],['c',3],['o',3]],`
attribute vec3 a,b,c,o;attribute vec2 w;uniform float pixel;varying vec3 vC;varying float vO,vAdd,vY,vThin;
void main(){
  vec3 p=(viewMatrix*vec4(a,1.)).xyz,q=(viewMatrix*vec4(b,1.)).xyz;
  if(p.z>-.4||q.z>-.4){gl_Position=vec4(2.,2.,2.,1.);return;}
  float k=position.x*.5+.5;vec3 m=mix(p,q,k),s=normalize(cross(q-p,m)+vec3(1e-6));
  float want=mix(w.x,w.y,k),least=-m.z*pixel*1.1,use=max(want,least);
  vThin=clamp(want/use,.30,1.);vY=position.y;vC=c;vO=mix(o.x,o.y,k)*smoothstep(1.5,9.,-m.z);vAdd=o.z;
  gl_Position=projectionMatrix*vec4(m+s*position.y*use,1.);
}`,`varying vec3 vC;varying float vO,vAdd,vY,vThin;
void main(){float e=1.-vY*vY;gl_FragColor=vec4(vC,clamp(vO*vThin*e*e,0.,1.));`+finish,4,scene);
  const puffs=instanced(PUFFS,[['p',3],['s',4],['c',4],['k',2]],`
attribute vec3 p;attribute vec4 s,c;attribute vec2 k;varying vec2 vUv,vN;varying vec4 vC;varying vec3 vRay;varying float vAdd,vAge,vKind,vSeed;
void main(){
  vec4 m=viewMatrix*vec4(p,1.);float a=cos(s.y),b=sin(s.y);vUv=position.xy;vN=mat2(a,b,-b,a)*position.xy;
  float d=-m.z;m.xy+=vN*s.x;vRay=m.xyz*mat3(viewMatrix);vC=c;vC.a*=mix(smoothstep(.5,2.+s.x*1.3,d),1.,step(1.5,k.x));vAdd=s.z;vSeed=s.w;vKind=k.x;vAge=k.y;
  gl_Position=projectionMatrix*m;
}`,skyGLSL+`uniform sampler2D noiseMap;varying vec2 vUv,vN;varying vec4 vC;varying vec3 vRay;varying float vAdd,vAge,vKind,vSeed;
void main(){
  float r=length(vUv);if(r>1.)discard;vec3 col=vC.rgb;float al;
  if(vKind>1.5){float g=1.-r;al=g*g*g+smoothstep(.30,.05,r)*.8;}
  else{
    vec2 uv=vUv*.17+vec2(vSeed,vSeed*1.7);
    float n=texture2D(noiseMap,uv).g*.62+texture2D(noiseMap,uv*2.6).g*.38;
    float edge=1.-r*r;
    if(vKind<.5){
      al=smoothstep(.02,.80,edge*(.45+n*.95)-vAge*.20);
      vec3 view=normalize(vRay);
      float sunny=dot(normalize(vec3(vN*(.65+.5*n),.45)),normalize((viewMatrix*vec4(SUN+vec3(0.,.25,0.),0.)).xyz));
      col*=mix(vec3(.50,.57,.70),vec3(1.38,1.06,.78),clamp(.45+.5*sunny+.35*(n-.5),0.,1.));
      col+=vec3(.7,.38,.16)*pow(max(dot(view,SUN),0.),10.)*(1.-al)*.7*vC.rgb;
      col=haze(col,view,length(vRay));
    }else{
      float heat=clamp(edge*(.5+n*1.1)-vAge*.95,0.,1.);
      al=smoothstep(.02,.30,heat);
      col=mix(vec3(.55,.055,.012),vec3(2.4,.70,.12),smoothstep(.10,.46,heat));col=mix(col,vec3(3.0,1.75,.62),smoothstep(.50,.95,heat));
    }
  }
  gl_FragColor=vec4(col,clamp(al*vC.a,0.,1.));`+finish,5,scene);

  const geometry=droneGeometry();
  const hull=()=>new T.MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.35,envMapIntensity:1.1,emissive:0xffd9a0,emissiveIntensity:0,side:T.DoubleSide});
  const pool=[],wrecks=[],missiles=[];
  const body=list=>{const m=new T.Mesh(geometry,hull());m.scale.setScalar(1.25);m.rotation.order='YXZ';m.visible=false;scene.add(m);list.push(m);return m;};
  for(let i=0;i<10;i++)body(pool);for(let i=0;i<5;i++)body(wrecks);
  const mb=builder();mb.tube(0,0,missileLength*.5+.15,.12,.12,missileLength-.3,'#e8e4d8','z',12);
  const nose=new T.ConeGeometry(.12,.45,12);nose.rotateX(-Math.PI/2);mb.add(nose,'#6b7274',0,0,.08);
  for(let i=0;i<4;i++){const a=i*Math.PI/2+.785;mb.box(Math.cos(a)*.24,Math.sin(a)*.24,missileLength-.25,.36,.03,.42,'#9ba2a2',0,0,a).box(Math.cos(a)*.2,Math.sin(a)*.2,.85,.24,.025,.26,'#9ba2a2',0,0,a);}
  mb.tube(0,0,.75,.126,.126,.12,'#d4562f','z',12);
  const missileGeometry=mb.build(null).geometry,missileMaterial=new T.MeshStandardMaterial({vertexColors:true,roughness:.42,metalness:.2});
  for(let i=0;i<8;i++){const m=new T.Mesh(missileGeometry,missileMaterial);m.visible=false;scene.add(m);missiles.push(m);}

  let live=[],debris=[],flashes=[],fallen=[],seen=new WeakSet(),destroyed=null,side=0,lastPitch=0;
  const trails=new Map(),depth=new T.Vector3(),look=new T.Vector3(),V=new T.Vector3(),tip=new T.Vector3(),zero={x:0,y:0,z:0};
  const smokeColor=[.80,.78,.74];
  function puff(p,o){
    if(live.length>=PUFFS-40)live.splice(0,1);
    live.push({x:p.x,y:p.y,z:p.z,vx:0,vy:0,vz:0,drag:1.2,g:0,age:-(o.delay??0),life:1,s0:1,s1:2,kind:0,c:smokeColor,a:.5,add:0,rot:rnd(0,6.28),spin:rnd(-.4,.4),seed:Math.random(),...o});
  }
  const burstDir=k=>{const a=rnd(0,6.283),y=rnd(-1,1),h=Math.sqrt(1-y*y);return {vx:Math.cos(a)*h*k,vy:y*k,vz:Math.sin(a)*h*k};};
  function explode(p,size,inherit=zero){
    puff(p,{kind:2,life:.16,s0:15*size,s1:21*size,c:[2.2,1.5,.8],a:1,add:1});
    puff(p,{kind:2,life:.75,s0:11*size,s1:7*size,c:[1.3,.5,.14],a:.55,add:1});
    for(let i=0;i<11;i++){const d=burstDir(rnd(4,17)*size);puff(p,{...d,vx:d.vx+inherit.x*.35,vz:d.vz+inherit.z*.35,vy:d.vy+inherit.y*.3,kind:1,life:rnd(.45,1.05),s0:1.6*size,s1:rnd(4,6.6)*size,drag:2.6,a:.95,add:.18,delay:rnd(0,.10)});}
    for(let i=0;i<13;i++){const d=burstDir(rnd(3,11)*size);puff(p,{...d,vx:d.vx+inherit.x*.28,vz:d.vz+inherit.z*.28,kind:0,life:rnd(1.8,3.6),s0:2.2*size,s1:rnd(6.5,11.5)*size,drag:1.5,g:-1.6,c:[.15,.14,.14],a:.62,delay:rnd(.18,.60)});}
    for(let i=0;i<20;i++){const d=burstDir(rnd(18,62)*Math.sqrt(size));debris.push({x:p.x,y:p.y,z:p.z,...d,vx:d.vx+inherit.x*.5,vy:d.vy+6,vz:d.vz+inherit.z*.5,age:0,life:rnd(.7,1.9),smoke:i<6?1:-1,key:{}});}
  }
  function splash(p,size){
    for(let i=0;i<9;i++)puff({x:p.x,y:.5,z:p.z},{vx:rnd(-3,3)*size,vz:rnd(-3,3)*size,vy:rnd(9,23)*size,g:19,drag:.7,life:rnd(1,1.7),s0:1.2*size,s1:rnd(3.2,5)*size,c:[.82,.86,.88],a:.72});
    for(let i=0;i<6;i++)puff({x:p.x,y:.6,z:p.z},{vx:rnd(-9,9)*size,vz:rnd(-9,9)*size,vy:1,drag:1.7,life:2,s0:2*size,s1:6*size,c:[.8,.85,.86],a:.4});
  }
  function trail(key,p,life,step,width,grow,alpha,color,now){
    let t=trails.get(key);if(!t)trails.set(key,t={points:[],next:0});
    Object.assign(t,{life,width,grow,color});
    const last=t.points.at(-1);
    if(!last||now>=t.next||Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z)>160){
      if(last&&Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z)>160)t.points.length=0;
      t.points.push({x:p.x,y:p.y,z:p.z,born:now,a:alpha});t.next=now+step;t.head=null;
    }else t.head={x:p.x,y:p.y,z:p.z,born:now,a:alpha};
  }
  const streak=(a,b,wa,wb,c,oa,ob,add)=>streaks.put([[a.x,a.y,a.z],[b.x,b.y,b.z],[wa,wb],c,[oa,ob,add]]);
  function clear(){
    live=[];debris=[];flashes=[];fallen=[];trails.clear();seen=new WeakSet();destroyed=null;
    for(const m of [...pool,...wrecks,...missiles])m.visible=false;
  }
  function readBattle(state,airframe,now,dt){
    let m=0;
    const alive=state.enemies.filter(e=>e.hp>0);
    for(const mesh of pool)mesh.visible=false;
    alive.forEach((e,i)=>{
      const mesh=pool[i];if(!mesh)return;
      mesh.visible=true;mesh.position.set(e.p.x,e.p.y,e.p.z);mesh.rotation.set(e.pitch,-e.heading,-e.bank,'YXZ');
      mesh.material.emissiveIntensity=e.flash>0?1.1:0;mesh.updateMatrixWorld();
      for(const s of [-1,1]){
        V.set(s*.42,.02,4.3).applyMatrix4(mesh.matrixWorld);tip.set(s*.42,.02,6.6+.5*Math.sin(now*61+i)).applyMatrix4(mesh.matrixWorld);
        streak(V,tip,.34,.08,[2.4,.95,.35],.95,0,1);glow(V,1.5,[1.5,.6,.2],.75);
        tip.set(s*5.5,-.05,3).applyMatrix4(mesh.matrixWorld);
        trail('e'+e.id+s,tip,1.9,.075,.09,.30,.10+.42*Math.min(1,Math.abs(e.bank)/.9),[.92,.90,.88],now);
      }
      if(e.hp<=e.maxHP*.5&&Math.random()<dt*26)puff(e.p,{life:rnd(1.2,2),s0:.7,s1:3.4,c:[.17,.16,.16],a:.6});
    });
    for(const mesh of missiles)mesh.visible=false;
    for(const s of state.shots){
      if(s.kind==='missile'||s.kind==='enemyMissile'){
        const mesh=missiles[m++];if(mesh){mesh.visible=true;mesh.position.set(s.p.x,s.p.y,s.p.z);mesh.lookAt(s.p.x-s.dir.x,s.p.y-s.dir.y,s.p.z-s.dir.z);}
        const tail={x:s.p.x-s.dir.x*missileLength,y:s.p.y-s.dir.y*missileLength,z:s.p.z-s.dir.z*missileLength},x=s.exhaust??0,k=(1.8+3.4*x)*(.85+.3*Math.random());
        const end={x:tail.x-s.dir.x*k,y:tail.y-s.dir.y*k,z:tail.z-s.dir.z*k};
        if(s.age>.17)trail(s,tail,3.0,.04,.16,1.5,.22+.42*x,[.90,.86,.80],now);
        streak(tail,end,.20,.05,[3.4,1.9,.8],x,0,1);glow(tail,1.5+2.4*x,s.kind==='missile'?[1.8,1.0,.45]:[2,.62,.3],.4+.6*x);
      }else{
        const hot=s.kind==='enemy',d=hot?9:13;
        if(!seen.has(s)){seen.add(s);if(!hot&&s.life>1.5)flashes.push({side:side^=1,age:0});if(hot)puff(s.last,{kind:2,life:.07,s0:2,s1:1.2,c:[2,.8,.3],a:.9,add:1});}
        const back={x:s.p.x-s.dir.x*d,y:s.p.y-s.dir.y*d,z:s.p.z-s.dir.z*d},c=hot?[2.6,.55,.28]:[2.8,1.9,.75];
        streak(s.p,back,.34,.10,c,.26,0,1);streak(s.p,back,.085,.03,[c[0]*1.3,c[1]*1.5,c[2]*1.7],1,0,1);
      }
    }
    for(const q of state.smoke){
      if(seen.has(q))continue;seen.add(q);
      const e=q.exhaust,life=rnd(2.4,3.2);
      if(q.from)for(const f of [.33,.66])puff({x:q.from.x+(q.p.x-q.from.x)*f,y:q.from.y+(q.p.y-q.from.y)*f,z:q.from.z+(q.p.z-q.from.z)*f},{life,s0:.32,s1:rnd(2.2,3.2),c:[.84,.82,.79],a:.10+.16*e,vy:.3});
      puff(q.p,{life,s0:.36,s1:rnd(2.4,3.5),c:[.86,.84,.80],a:.10+.18*e,vy:.3});
    }
    for(const b of state.bursts){
      if(seen.has(b))continue;seen.add(b);
      if(b.p.y<=.01){splash(b.p,1);explode({...b.p,y:1.5},.45);continue;}
      const dead=b.total>.7&&state.enemies.find(e=>e.hp<=0&&e.p===b.p);
      explode(b.p,b.total>.7?1:.62,dead?dead.velocity:zero);
      if(dead){const w={mesh:wrecks[fallen.length%wrecks.length],...dead.p,vx:dead.velocity.x*.72,vy:dead.velocity.y*.5+4,vz:dead.velocity.z*.72,p:dead.pitch,h:dead.heading,b:dead.bank,r:dead.side*rnd(2.6,5),age:0};fallen=fallen.filter(f=>f.mesh!==w.mesh);fallen.push(w);w.mesh.visible=true;}
    }
    if(state.gunImpact&&!seen.has(state.gunImpact)){
      seen.add(state.gunImpact);const p=state.gunImpact.p;puff(p,{kind:2,life:.12,s0:3.4,s1:1.4,c:[2.4,1.5,.6],a:1,add:1});
      for(let i=0;i<5;i++)debris.push({...p,...burstDir(rnd(14,34)),age:0,life:rnd(.18,.42),smoke:-1});
    }
    if(state.destruction&&destroyed!==state.destruction){destroyed=state.destruction;explode(state.destruction.p,1.25,{x:state.destruction.dir.x*24,y:0,z:state.destruction.dir.z*24});}
    for(const f of flashes){
      f.age+=dt;const [x,y,z]=gunMuzzles[f.side];V.set(x,y,z-.35).applyMatrix4(airframe.matrixWorld);
      if(airframe.visible)glow(V,.85,[2.6,1.6,.6],1-f.age/.05);
    }
    flashes=flashes.filter(f=>f.age<.05);
  }
  const instant=[];
  function glow(p,size,c,a){instant.push({x:p.x,y:p.y,z:p.z,size,c,a});}
  return {clear,update(camera,height,flight,state,airframe,time,dt){
    streaks.begin();puffs.begin();instant.length=0;
    streaks.uniforms.pixel.value=2*Math.tan(camera.fov*Math.PI/360)/height;
    airframe.updateMatrixWorld();
    if(state)readBattle(state,airframe,time,dt);else for(const m of [...pool,...missiles])m.visible=false;
    // 自機の翼端。強く旋回・引き起こしをしたときだけ、薄い雲の筋を引く
    if(flight.phase==='air'&&!state?.destruction){
      const rate=Math.abs(flight.pitch-lastPitch)/Math.max(dt,.004);
      const load=Math.min(1,Math.max(0,Math.abs(Math.sin(flight.bank))*1.15-.22)+Math.min(1,rate*1.6)*.8+(flight.maneuver?.75:0))*Math.min(1,Math.max(0,(flight.speed-45)/30));
      for(const s of [-1,1]){tip.set(s*4.44,.10,2.28).applyMatrix4(airframe.matrixWorld);trail('p'+s,tip,2.1,.045,.045,.20,load*.62,[.95,.93,.92],time);}
    }
    lastPitch=flight.pitch;
    for(const [key,t] of trails){
      const pts=t.points;while(pts.length&&time-pts[0].born>t.life)pts.shift();
      if(!pts.length&&time>t.next+1){trails.delete(key);continue;}
      const fresh=time-t.next<.4,n=pts.length+(t.head&&fresh?1:0);
      for(let i=1;i<n;i++){
        const a=pts[i-1],b=pts[i]??t.head,ka=(time-a.born)/t.life,kb=(time-b.born)/t.life;
        if(a.a+b.a>.01)streak(a,b,t.width+t.grow*ka,t.width+t.grow*kb,t.color,a.a*(1-ka),b.a*(1-kb)*Math.min(1,(time-b.born)*12+.2),0);
      }
    }
    for(const f of fallen){
      f.age+=dt;f.vy-=11*dt;f.x+=f.vx*dt;f.y+=f.vy*dt;f.z+=f.vz*dt;f.b+=f.r*dt;f.p=Math.max(-1.2,f.p-.45*dt);
      f.mesh.position.set(f.x,f.y,f.z);f.mesh.rotation.set(f.p,-f.h,-f.b,'YXZ');f.mesh.material.emissiveIntensity=0;
      if((f.wait=(f.wait??0)-dt)<=0){f.wait=.05;puff(f,{life:rnd(1.8,2.8),s0:1.1,s1:rnd(4,6),c:[.11,.105,.11],a:.72});puff(f,{kind:1,life:rnd(.3,.5),s0:1.1,s1:2.4,a:.9,add:.6});}
      if(f.y<=0){splash(f,1.5);f.done=true;f.mesh.visible=false;}else if(f.age>9){f.done=true;f.mesh.visible=false;}
    }
    fallen=fallen.filter(f=>!f.done);
    for(const d of debris){
      d.age+=dt;d.vy-=16*dt;const q={x:d.x,y:d.y,z:d.z};d.x+=d.vx*dt;d.y+=d.vy*dt;d.z+=d.vz*dt;
      const k=1-d.age/d.life,l=.05;streak(d,{x:d.x-d.vx*l,y:d.y-d.vy*l,z:d.z-d.vz*l},.13,.04,[2.6,1.15*k+.2,.35*k],k,0,1);
      if(d.smoke>0)trail(d.key,q,1.5,.05,.22,1.1,.55,[.13,.12,.12],time);
    }
    debris=debris.filter(d=>d.age<d.life&&d.y>0);
    camera.getWorldDirection(look);
    live=live.filter(q=>q.age<q.life);
    for(const q of live){
      q.age+=dt;if(q.age<0)continue;
      const damp=Math.exp(-q.drag*dt);q.vx*=damp;q.vz*=damp;q.vy=q.vy*damp-q.g*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt;q.rot+=q.spin*dt;
      q.d=(q.x-camera.position.x)*look.x+(q.y-camera.position.y)*look.y+(q.z-camera.position.z)*look.z;
    }
    const shown=live.filter(q=>q.age>=0&&q.age<q.life&&q.d>.5).sort((a,b)=>b.d-a.d);
    for(const q of shown){
      const k=q.age/q.life,grow=1-(1-k)*(1-k),fade=q.kind===2?1-k:q.kind===1?1:Math.min(1,q.age*9)*(1-k)*(1-k*.35);
      puffs.put([[q.x,q.y,q.z],[q.s0+(q.s1-q.s0)*grow,q.rot,q.add,q.seed],[...q.c,q.a*fade],[q.kind,k]]);
    }
    for(const g of instant)puffs.put([[g.x,g.y,g.z],[g.size,0,1,0],[...g.c,Math.max(0,g.a)],[2,0]]);
    streaks.end();puffs.end();
  }};
}
