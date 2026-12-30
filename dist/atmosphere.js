// 空・海・霞で共有する光と質感。すべて起動時にこの端末の中で計算し、画像は読み込まない。
import * as T from 'three';

export const sun=new T.Vector3(-.67,.105,-.735).normalize();
// 地面に落ちる影と陰影用。見えている太陽より少し高くして、影が伸びすぎないようにする。
export const keyLight=new T.Vector3(-.67,.36,-.735).normalize();
export const hazeDensity=.00027;
const v3=v=>`vec3(${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)})`;

export const skyGLSL=`
const vec3 SUN=${v3(sun)};
vec3 skyBase(vec3 d){
  float y=max(d.y,0.),f=max(dot(d,SUN),0.);
  vec3 low=mix(vec3(.215,.30,.385),vec3(.86,.45,.20),pow(f,5.));
  vec3 rose=mix(vec3(.175,.27,.40),vec3(.50,.36,.29),pow(f,2.5));
  vec3 high=mix(vec3(.020,.075,.195),vec3(.040,.105,.215),f*f);
  vec3 c=mix(low,rose,smoothstep(0.,.14,y));
  c=mix(c,high,pow(smoothstep(.03,.85,y),.62));
  return c+vec3(.62,.27,.07)*pow(f,18.)*exp(-y*2.2);
}
vec3 haze(vec3 c,vec3 d,float range){
  float k=range*${hazeDensity.toFixed(6)};
  return mix(skyBase(normalize(vec3(d.x,max(d.y,.012),d.z))),c,exp(-k*k));
}`;

let seed=7;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const S=256;
function valueNoise(first,octaves){
  const out=new Float32Array(S*S);let gain=1;
  for(let o=0,period=first;o<octaves&&period<=S;o++,period*=2,gain*=.52){
    const grid=Float32Array.from({length:period*period},rand),step=period/S;
    for(let y=0;y<S;y++){
      const v=y*step,iy=v|0,fy=v-iy,ty=fy*fy*(3-2*fy),a=iy*period,b=((iy+1)%period)*period;
      for(let x=0;x<S;x++){
        const u=x*step,ix=u|0,fx=u-ix,tx=fx*fx*(3-2*fx),jx=(ix+1)%period;
        const p=grid[a+ix]+(grid[a+jx]-grid[a+ix])*tx,q=grid[b+ix]+(grid[b+jx]-grid[b+ix])*tx;
        out[y*S+x]+=gain*(p+(q-p)*ty);
      }
    }
  }
  return spread(out);
}
function billow(cells,octaves){
  const out=new Float32Array(S*S);let gain=1;
  for(let o=0,n=cells;o<octaves;o++,n*=2,gain*=.45){
    const px=Float32Array.from({length:n*n},rand),py=Float32Array.from({length:n*n},rand);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){
      const u=x*n/S,v=y*n/S,cx=u|0,cy=v|0;let best=9;
      for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){
        const k=((cy+j+n)%n)*n+(cx+i+n)%n,dx=cx+i+px[k]-u,dy=cy+j+py[k]-v,d=dx*dx+dy*dy;
        if(d<best)best=d;
      }
      out[y*S+x]+=gain*(1-Math.min(1,Math.sqrt(best)));
    }
  }
  return spread(out);
}
function spread(a){
  let lo=Infinity,hi=-Infinity;for(const v of a){if(v<lo)lo=v;if(v>hi)hi=v;}
  for(let i=0;i<a.length;i++)a[i]=(a[i]-lo)/(hi-lo);
  return a;
}
function pack(channels,anisotropy){
  const data=new Uint8Array(S*S*4);
  channels.forEach((c,k)=>{for(let i=0;i<S*S;i++)data[i*4+k]=Math.round(Math.max(0,Math.min(1,c[i]))*255);});
  const t=new T.DataTexture(data,S,S);
  t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.anisotropy=anisotropy;t.needsUpdate=true;return t;
}
// R 大きな濃淡 / G もこもこ / B 中くらい / A 粒
export const noiseMap=pack([valueNoise(4,7),billow(6,3),valueNoise(16,4),valueNoise(64,2)],2);
// 向きと長さの違う44本の波を足した、継ぎ目のない海面の傾き。
function waves(){
  const sx=new Float32Array(S*S),sy=new Float32Array(S*S),h=new Float32Array(S*S);
  for(let n=0;n<44;n++){
    const k=2+Math.pow(n/43,1.5)*34,angle=.62+(rand()+rand()-1)*1.25;
    const kx=Math.round(k*Math.cos(angle)),ky=Math.round(k*Math.sin(angle)),len=Math.hypot(kx,ky);
    if(!len)continue;
    const amp=Math.pow(len,-1.12)*(.6+rand()*.8),phase=rand()*6.283,w=2*Math.PI/S;
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){
      const a=(kx*x+ky*y)*w+phase,i=y*S+x,s=Math.sin(a)*amp;
      h[i]+=Math.cos(a)*amp;sx[i]-=s*kx;sy[i]-=s*ky;
    }
  }
  let top=0;for(let i=0;i<S*S;i++)top=Math.max(top,Math.abs(sx[i]),Math.abs(sy[i]));
  for(let i=0;i<S*S;i++){sx[i]=.5+.5*sx[i]/top;sy[i]=.5+.5*sy[i]/top;}
  const grain=valueNoise(8,5);
  return pack([sx,sy,spread(h),grain],4);
}
export const waveMap=waves();

// 標準の材質の霞も、見ている方角の空の色に溶けるようにする。
T.ShaderChunk.fog_pars_vertex='#ifdef USE_FOG\nvarying vec3 vHazeRay;\n#endif';
T.ShaderChunk.fog_vertex='#ifdef USE_FOG\nvHazeRay=mvPosition.xyz*mat3(viewMatrix);\n#endif';
T.ShaderChunk.fog_pars_fragment='#ifdef USE_FOG\nvarying vec3 vHazeRay;\n'+skyGLSL+'\n#endif';
// 霞は色変換の後に掛かるので、空の色にも同じ変換を通す。
T.ShaderChunk.fog_fragment=`#ifdef USE_FOG
  float hazeRange=length(vHazeRay),hazeK=hazeRange*${hazeDensity.toFixed(6)};
  vec3 hazeRay=vHazeRay/max(hazeRange,.001);
  vec4 hazeColor=vec4(skyBase(normalize(vec3(hazeRay.x,max(hazeRay.y,.012),hazeRay.z))),1.);
  #ifdef TONE_MAPPING
    hazeColor.rgb=toneMapping(hazeColor.rgb);
  #endif
  hazeColor=linearToOutputTexel(hazeColor);
  gl_FragColor.rgb=mix(hazeColor.rgb,gl_FragColor.rgb,exp(-hazeK*hazeK));
#endif`;

const worldVertex=`varying vec3 world;
void main(){vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
const finish='\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';

// disc=0 は機体への映り込み用。太陽の円そのものは光源と二重になるので外す。
export function makeSky(scene,disc=1){
  const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{clock:{value:0},disc:{value:disc},noiseMap:{value:noiseMap}},
    vertexShader:worldVertex,fragmentShader:skyGLSL+`
uniform float clock,disc;uniform sampler2D noiseMap;varying vec3 world;
float cumulus(vec2 p,vec4 a){
  vec2 warp=(a.rb-.5)*.09;
  vec4 b=texture2D(noiseMap,p*2.7+warp+.31),c=texture2D(noiseMap,p*8.3+warp*3.);
  return a.r*.60+b.g*.33+c.g*.15;
}
void main(){
  vec3 d=normalize(world-cameraPosition);
  float y=max(d.y,0.),f=max(dot(d,SUN),0.);
  vec3 col=skyBase(d);
  // 高い筋雲
  vec2 hi=d.xz/(y+.22)*.30+vec2(clock*.0006,0.);
  float wisp=texture2D(noiseMap,vec2(hi.x*.55+hi.y*.35,hi.y*1.9-hi.x*.9)*.62).r;
  float cirrus=smoothstep(.46,.86,wisp)*smoothstep(.05,.34,y)*.42;
  col=mix(col,mix(vec3(.40,.44,.50),vec3(1.15,.68,.38),pow(f,3.)),cirrus);
  // 低いちぎれ雲。太陽側へ少しずらした濃さとの差で、縁だけが光る
  vec2 uv=d.xz/(y+.115)*.105+vec2(clock*.0011,.27);
  vec4 a=texture2D(noiseMap,uv);
  float fade=smoothstep(.020,.10,y);
  float n=cumulus(uv,a),body=smoothstep(.60,.80,n)*fade;
  if(body>.003){
    vec2 toward=normalize(SUN.xz)*.014;
    float n2=cumulus(uv+toward,texture2D(noiseMap,uv+toward));
    float lit=clamp(.46+(n-n2)*5.2,0.,1.),thick=smoothstep(.62,1.,n);
    vec3 shade=mix(vec3(.105,.145,.215),vec3(.235,.165,.175),pow(f,3.));
    vec3 light=mix(vec3(.66,.58,.53),vec3(1.70,.92,.44),pow(f,4.));
    vec3 cloud=mix(light,shade,clamp(thick*.78+(1.-lit)*.62-.1,0.,1.));
    cloud+=vec3(1.5,.85,.4)*pow(f,26.)*(1.-thick)*.9;
    cloud=mix(skyBase(d),cloud,smoothstep(.0,.22,y)*.6+.4);
    col=mix(col,cloud,body*.95);
  }
  // 水平線の遠い雲の列
  float az=atan(d.z,d.x)*.1591549;
  float ridge=.018+.085*pow(textureLod(noiseMap,vec2(az*3.,.17),2.).r,2.2)+.020*textureLod(noiseMap,vec2(az*14.,.61),1.).g;
  float puff=textureLod(noiseMap,vec2(az*22.,y*7.),1.).g;
  float bank=smoothstep(0.,.012,ridge+puff*.012-y)*smoothstep(-.002,.022,y);
  float crown=smoothstep(.034,0.,ridge+puff*.012-y);
  vec3 far=mix(skyBase(d)*vec3(.80,.83,.90),mix(vec3(.42,.42,.46),vec3(1.4,.78,.38),pow(f,3.)),crown*.72+puff*.14);
  col=mix(col,far,bank*.62);
  float veil=1.-body*.75;
  col+=vec3(1.35,.70,.28)*(pow(f,900.)*2.2+pow(f,170.)*.55+pow(f,40.)*.20)*veil*(.25+.75*disc);
  col+=vec3(9.,6.,3.)*smoothstep(.99986,.99993,f)*veil*disc;
  gl_FragColor=vec4(col,1.);`+finish});
  const sky=new T.Mesh(new T.SphereGeometry(13500,32,20),material);
  sky.frustumCulled=false;
  // 空と海は最後に描き、手前の物に隠れる所は計算しない。
  sky.renderOrder=2;scene.add(sky);return sky;
}

export function makeSea(scene,landGLSL){
  const material=new T.ShaderMaterial({uniforms:{clock:{value:0},noiseMap:{value:noiseMap},waveMap:{value:waveMap},ship:{value:new T.Vector3(0,0,0)}},
    vertexShader:worldVertex,fragmentShader:skyGLSL+landGLSL+`
uniform float clock;uniform vec3 ship;uniform sampler2D noiseMap,waveMap;varying vec3 world;
vec2 slope(vec2 uv){return texture2D(waveMap,uv).rg*2.-1.;}
void main(){
  vec2 p=world.xz;float t=clock;
  vec3 toEye=cameraPosition-world;float range=length(toEye);vec3 eye=toEye/range;
  float patchy=texture2D(noiseMap,p*.00041+t*.0004).r,gust=texture2D(noiseMap,p*.0019-t*.0012).b;
  float wind=.50+.75*smoothstep(.2,.85,patchy*.6+gust*.4);
  mat2 r1=mat2(.8,.6,-.6,.8),r2=mat2(.28,-.96,.96,.28);
  // 大きなうねりで位置をずらし、同じ模様が並んで見えないようにする
  vec2 w=p+(vec2(patchy,texture2D(noiseMap,p*.00053+.4).r)-.5)*170.+(vec2(gust,texture2D(noiseMap,p*.0027+.7).b)-.5)*13.;
  float farther=smoothstep(350.,1500.,range),near=1.-smoothstep(140.,700.,range);
  vec2 s=slope(w/613.+vec2(-t*.0040,t*.0024))*.075
        +slope(r2*w/271.+vec2(t*.0085,-t*.004))*.060
        +slope(r1*w/97.+vec2(t*.018,-t*.012))*.095*wind*(1.-.55*farther)
        +slope(w/31.+vec2(-t*.034,t*.026))*.120*wind*(.25+.75*near)
        +slope(r2*p/9.7+vec2(t*.080,t*.055))*.110*wind*near;
  float land=landLine(p);
  float depth=smoothstep(0.,-17.,land),shallow=1.-depth;
  s*=mix(1.,.55,shallow);
  vec3 n=normalize(vec3(-s.x,1.,-s.y));
  float spreadOut=smoothstep(60.,2600.,range);
  float ndv=max(dot(n,eye),0.);
  float fresnel=.02+.98*pow(1.-ndv,5.)/(1.+spreadOut*2.1);
  vec3 r=reflect(-eye,n);r.y=abs(r.y)+.05+spreadOut*.16;r=normalize(r);
  vec3 mirror=skyBase(r);
  float cloudy=texture2D(noiseMap,r.xz/(r.y+.115)*.105+vec2(t*.0011,.27)).r;
  mirror=mix(mirror,mirror*.72+vec3(.10,.09,.09),smoothstep(.45,.75,cloudy)*.6);
  float crest=texture2D(waveMap,w/31.+vec2(-t*.034,t*.026)).b;
  float toSun=max(dot(-eye,normalize(vec3(SUN.x,-.12,SUN.z))),0.);
  vec3 deep=vec3(.0095,.052,.074),mid=vec3(.018,.112,.125);
  vec3 body=mix(deep,mid,clamp(.18+crest*.5*wind+gust*.22,0.,1.));
  body+=vec3(.012,.085,.075)*pow(crest,3.)*(.4+.9*toSun);
  vec3 reef=mix(vec3(.30,.36,.25),vec3(.055,.27,.255),smoothstep(0.,.5,depth));
  float seabed=texture2D(noiseMap,p*.011).g;
  body=mix(body,reef*(.62+.5*seabed),pow(shallow,1.7)*.92);
  vec3 col=mix(body,mirror,clamp(fresnel,0.,1.));
  // 太陽の照り返し。遠いほど細かい波が混ざるので、点から帯へ広げる
  vec3 h=normalize(eye+SUN);
  vec2 off=-h.xz/max(h.y,.02)-s;
  float v=mix(.0030,.030,sqrt(spreadOut));
  float lobe=exp(-dot(off,off)/(2.*v))/(v*30.);
  float spark=texture2D(waveMap,r2*p/4.1+t*.09).a;
  lobe*=mix(.35+2.3*smoothstep(.52,.9,spark),1.,spreadOut);
  col+=vec3(1.75,.98,.48)*lobe*(.25+fresnel*1.5);
  // 白波
  float grain=texture2D(waveMap,r1*w/17.+t*.012).a*.55+texture2D(waveMap,r2*w/43.-t*.006).a*.45;
  // 白波はまばらに。模様の周期と合わない別の濃淡で、出る場所を散らす
  float where=texture2D(noiseMap,r2*p*.0083+t*.0015).g*.55+texture2D(noiseMap,r1*p*.0031-t*.001).b*.45;
  float caps=smoothstep(.62,.80,crest)*smoothstep(.60,.76,where)*smoothstep(.35,.62,grain)*smoothstep(.75,1.05,wind)*(1.-smoothstep(300.,1500.,range));
  // 磯の泡
  float lap=land+1.1*sin(t*.55+p.x*.021+p.y*.013)+2.4*(grain-.5);
  float foam=smoothstep(-3.4,-.2,lap)*(.22+.78*smoothstep(.25,.7,grain));
  float roller=smoothstep(.55,1.,sin(land*.85+t*.62+4.*texture2D(noiseMap,p*.006).r))*smoothstep(-9.,-3.5,land)*smoothstep(.40,.75,grain)*.38;
  foam=max(max(foam,roller),caps*.55);
  if(ship.z>.5){
    vec2 q=p-ship.xy;
    float hull=max(abs(q.x)-mix(6.,23.8,smoothstep(-150.,-84.,q.y)),max(-148.-q.y,q.y-136.));
    float lace=texture2D(waveMap,vec2(q.x/19.,q.y/52.+t*-.10)).a,lace2=texture2D(waveMap,vec2(q.x/7.,q.y/17.-t*.32)).a;
    float side=smoothstep(7.5,-.5,hull)*smoothstep(-152.,-120.,q.y);
    float aft=max(q.y-128.,0.),fan=17.+aft*.055;
    float tail=smoothstep(fan,fan*.45,abs(q.x))*step(1.,aft)*exp(-aft/520.);
    float bow=abs(abs(q.x)-(9.+(q.y+148.)*.29));
    float arm=smoothstep(4.+(q.y+150.)*.018,0.,bow)*step(-148.,q.y)*exp(-(q.y+150.)/260.);
    float churn=max(max(side*.85,tail),arm*.8)*smoothstep(.22,.74,lace*.55+lace2*.5);
    col=mix(col,vec3(.06,.23,.24),tail*.45);
    foam=max(foam,churn*.95);
  }
  col=mix(col,vec3(.60,.60,.585)+vec3(.30,.16,.06)*toSun,clamp(foam,0.,1.)*.88);
  col=haze(col,-eye,range);
  gl_FragColor=vec4(col,1.);`+finish});
  const sea=new T.Mesh(new T.PlaneGeometry(26000,26000),material);
  sea.rotation.x=-Math.PI/2;sea.position.y=-.09;sea.frustumCulled=false;sea.renderOrder=1;scene.add(sea);return sea;
}

// 灯火。小さな光の点とにじみをまとめて1回で描く。
export function makeGlows(scene,lamps){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(lamps.flatMap(l=>l.slice(0,3)),3));
  g.setAttribute('tint',new T.Float32BufferAttribute(lamps.flatMap(l=>new T.Color(l[3]).toArray()),3));
  g.setAttribute('radius',new T.Float32BufferAttribute(lamps.map(l=>l[4]??1),1));
  const m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{high:{value:600}},
    vertexShader:`attribute vec3 tint;attribute float radius;varying vec3 c;uniform float high;
void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;float s=radius*high*projectionMatrix[1][1]/-p.z;
gl_PointSize=clamp(s,2.4,90.);c=tint*clamp(s/2.4,.25,1.)*exp(p.z*.0006);}`,
    fragmentShader:`varying vec3 c;void main(){float d=length(gl_PointCoord-.5)*2.;float g=max(0.,1.-d);gl_FragColor=vec4(c*(g*g*g*.8+smoothstep(.34,.12,d)*1.5),1.);
#include <colorspace_fragment>
}`});
  const points=new T.Points(g,m);points.frustumCulled=false;points.renderOrder=3;scene.add(points);return points;
}
