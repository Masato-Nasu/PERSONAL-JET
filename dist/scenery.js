import * as T from 'three';
import {runway} from './physics.js';
import {rawHeight,heightAt,smooth} from './world.js?v=golden-hour';
import {keyLight,hazeDensity,noiseMap,makeSky,makeSea,makeGlows} from './atmosphere.js';
import {builder} from './builder.js';
import {createCarrierView} from './carrier-view.js';
import {carrierDeck} from './carrier.js';

let seed=1108;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
// rawHeight と同じ海岸線を、海の描画側でも計算する。
const landGLSL=`
float landLine(vec2 p){
  if(abs(p.x-250.)>1700.||abs(p.y)>2250.)return -20.;
  float c=p.x-150.-145.*sin(p.y/550.);
  float l=1.-c*c/1188100.-p.y*p.y/3027600.+.095*sin(p.x/125.+p.y/229.)+.058*sin(p.y/93.-p.x/268.)+.06*cos(p.y/252.);
  vec2 q=vec2((p.x-740.)/320.,(p.y+190.)/810.);
  return max(-20.,46.*l-5.)+135.*exp(-dot(q,q))*(.78+.18*sin(p.y/215.)+.08*cos(p.x/82.+p.y/114.));
}`;
function canvasTexture(width,height,paint){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  paint(canvas.getContext('2d'),width,height);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8;return texture;
}
function runwayTexture(){
  return canvasTexture(256,4096,(ctx,w,h)=>{
    const pixels=ctx.createImageData(w,h);
    for(let y=0;y<h;y++){
      const slab=8*Math.sin(Math.floor(y/98)*12.9),ends=Math.exp(-(((Math.min(y,h-y)-420)/230)**2));
      for(let x=0;x<w;x++){
        const p=(y*w+x)*4;
        const rubber=(Math.exp(-(((x-108)/13)**2))+Math.exp(-(((x-148)/13)**2)))*(7+30*ends);
        const value=84+slab*.5+(rand()-.5)*20+4*Math.sin(y/181)-rubber;
        pixels.data[p]=value+5;pixels.data[p+1]=value+4;pixels.data[p+2]=value+3;pixels.data[p+3]=255;
      }
    }
    ctx.putImageData(pixels,0,0);
    ctx.fillStyle='#1c1d1e50';for(let y=75;y<h;y+=98)ctx.fillRect(0,y,w,2);
    ctx.fillRect(w/2-43,0,1,h);ctx.fillRect(w/2+43,0,1,h);
    ctx.strokeStyle='#17181a55';ctx.lineWidth=1;
    for(let i=0;i<90;i++){let x=rand()*w,y=rand()*h;ctx.beginPath();ctx.moveTo(x,y);for(let k=0;k<5;k++)ctx.lineTo(x+=(rand()-.5)*26,y+=rand()*26);ctx.stroke();}
    for(let i=0;i<70;i++){ctx.fillStyle=`rgba(18,18,19,${.12+rand()*.3})`;const y=(rand()<.5?0:h-700)+rand()*700;ctx.fillRect(98+rand()*56,y,2.4,40+rand()*120);}
    ctx.fillStyle='#e9e1cd';ctx.fillRect(13,6,3,h-12);ctx.fillRect(w-16,6,3,h-12);
    for(let y=185;y<h-175;y+=125)ctx.fillRect(w/2-2,y,4,60);
    for(const flip of [false,true]){
      ctx.save();if(flip){ctx.translate(w,h);ctx.rotate(Math.PI);}
      for(let i=0;i<10;i++)ctx.fillRect(43+i*18,28,10,43);
      ctx.font='bold 51px Helvetica';ctx.textAlign='center';ctx.fillText(flip?'36':'18',w/2,137);
      for(const x of [75,169]){ctx.fillRect(x,240,12,68);ctx.fillRect(x-14,390,5,38);ctx.fillRect(x+20,390,5,38);}
      ctx.restore();
    }
    ctx.globalCompositeOperation='multiply';
    for(let i=0;i<260;i++){ctx.fillStyle=`rgba(90,88,84,${rand()*.22})`;ctx.fillRect(rand()*w,rand()*h,4+rand()*30,2+rand()*14);}
  });
}
// 近くで見たときの粒立ち。舗装と甲板で共用する。
export function gritty(material,scale=.35){
  material.onBeforeCompile=s=>{
    s.uniforms.noiseMap={value:noiseMap};
    s.vertexShader='varying vec2 vGrit;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvGrit=(modelMatrix*vec4(position,1.)).xz;');
    s.fragmentShader='varying vec2 vGrit;uniform sampler2D noiseMap;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec4 g1=texture2D(noiseMap,vGrit*${scale.toFixed(3)}),g2=texture2D(noiseMap,vGrit*.021);
      diffuseColor.rgb*=.70+.30*g1.a+.17*g1.b+.24*g2.r;`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor-.30*smoothstep(.48,.8,g2.r)+.12*g1.a,.3,1.);');
  };
  return material;
}
function terrain(scene){
  const geo=new T.PlaneGeometry(3900,4700,260,300);geo.rotateX(-Math.PI/2);
  const v=geo.attributes.position;
  for(let i=0;i<v.count;i++){const h=rawHeight(v.getX(i),v.getZ(i));v.setY(i,h>0?h-.025:Math.max(-9,h));}
  geo.computeVertexNormals();
  const material=new T.MeshStandardMaterial({color:0xffffff,roughness:1,envMapIntensity:.5});
  material.onBeforeCompile=s=>{
    s.uniforms.noiseMap={value:noiseMap};
    s.vertexShader='varying vec3 vLand,vRise;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLand=position;vRise=normal;');
    s.fragmentShader='varying vec3 vLand,vRise;uniform sampler2D noiseMap;\n'+s.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 lp=vLand.xz;
        vec4 n0=texture2D(noiseMap,lp*.00083),n1=texture2D(noiseMap,lp*.0061),n2=mix(texture2D(noiseMap,lp*.037),texture2D(noiseMap,mat2(.8,.6,-.6,.8)*lp*.0137+.37),.55),n3=texture2D(noiseMap,mat2(.6,.8,-.8,.6)*lp*.27);
        float up=normalize(vRise).y,h=vLand.y;
        float near=1.-smoothstep(60.,420.,length(vViewPosition));
        vec3 lush=vec3(.105,.150,.042),dry=vec3(.300,.245,.098),wood=vec3(.040,.066,.024),rock=vec3(.190,.172,.128),sand=vec3(.56,.46,.31);
        vec3 land=mix(lush,dry,smoothstep(.30,.72,n0.r*.55+n1.b*.45));
        land=mix(land,wood,smoothstep(.50,.72,n1.r*.72+n2.g*.26)*.85);
        land*=.66+.42*n2.r+.40*mix(.5,n3.r*.6+n3.a*.4,near);
        float field=step(abs(lp.x-75.),350.)*step(abs(lp.y),850.);
        float mow=.94+.09*step(.5,fract(lp.x/18.));
        land=mix(land,vec3(.135,.165,.052)*(.66+.55*n2.r+.22*n3.a)*mow,field*(1.-smoothstep(.985,.9,up)));
        rock*=.50+.62*n1.b+.45*n2.r;rock=mix(rock,rock*vec3(1.18,1.02,.82),smoothstep(.35,.65,fract(h*.055+n1.r*2.))*.5);rock=mix(rock,land,smoothstep(.40,.62,n2.b)*.75);
        land=mix(land,rock,smoothstep(.90,.80,up+.05*(n2.b-.5)));
        float beach=1.-smoothstep(2.2,6.4,h+3.*(n1.b-.5));
        vec3 shore=sand*(.80+.26*n2.b+.12*n3.a);
        shore*=mix(.46,1.,smoothstep(.15,1.5,h+.5*(n2.r-.5)));
        diffuseColor.rgb=mix(land,shore,beach);
        diffuseColor.rgb=mix(diffuseColor.rgb,rock*.7,beach*smoothstep(.955,.90,up));`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        {vec2 e=vec2(1.6,0.);
         float a=texture2D(noiseMap,lp*.019).r,bx=texture2D(noiseMap,(lp+e.xy)*.019).r,bz=texture2D(noiseMap,(lp+e.yx)*.019).r;
         vec3 bump=vec3(a-bx,0.,a-bz)*(1.-beach)*mix(1.9,3.4,smoothstep(.95,.86,up))*(1.-field*.7);
         normal=normalize(normal+(viewMatrix*vec4(bump,0.)).xyz);}`);
  };
  const mesh=new T.Mesh(geo,material);mesh.receiveShadow=true;scene.add(mesh);
}
function flat(scene,x,y,z,w,l,material){
  const mesh=new T.Mesh(new T.PlaneGeometry(w,l),material);mesh.rotation.x=-Math.PI/2;mesh.position.set(x,y,z);mesh.receiveShadow=true;scene.add(mesh);return mesh;
}
function airfield(scene){
  const asphalt=gritty(new T.MeshStandardMaterial({color:0xc6ccd6,map:runwayTexture(),roughness:.94}));
  flat(scene,0,8.065,0,46,1300,asphalt);
  const concrete=gritty(new T.MeshStandardMaterial({color:'#8a8780',roughness:.94}),.22);
  const edge=gritty(new T.MeshStandardMaterial({color:'#5c5a53',roughness:1}));
  flat(scene,0,8.03,0,58,1330,edge);
  flat(scene,100,8.04,244,133,252,concrete);flat(scene,36,8.05,306,71,19,concrete);
  const yellow=new T.MeshStandardMaterial({color:'#c99a3e',roughness:.8});
  flat(scene,50,8.064,306,54,.30,yellow);flat(scene,91,8.065,275,.30,61,yellow);
  const seam=new T.MeshStandardMaterial({color:'#5d5b56',roughness:1});
  for(let z=130;z<370;z+=20)flat(scene,100,8.052,z,133,.10,seam);
  for(let x=46;x<166;x+=20)flat(scene,x,8.053,244,.10,252,seam);
  const b=builder(),lamps=[];
  for(let i=0;i<3;i++){
    const x=123+i*20,shell=i%2?'#7d837c':'#94958b';
    b.box(x,11.6,161,17,7.2,29,shell);
    const roof=new T.CylinderGeometry(8.9,8.9,30,18,1,false,-Math.PI/2,Math.PI);roof.rotateX(-Math.PI/2);roof.scale(1,.52,1);
    b.add(roof,i%2?'#4d565a':'#5b6467',x,15.1,161);
    for(let k=-4;k<=4;k++){const rib=new T.TorusGeometry(8.95,.13,4,18,Math.PI);rib.scale(1,.52,1);b.add(rib,'#3c4347',x,15.1,161+k*3.5);}
    b.box(x,12,175.62,13,7.6,.24,'#23292c');
    for(let j=-2;j<=2;j++)b.box(x+j*2.6,11.9,175.8,2.46,7.3,.16,j%2?'#566066':'#5f696e');
    b.box(x,16.3,175.7,14.2,.5,.6,'#c0b69c');
    for(const s of [-1,1])b.box(x+s*7.4,11.8,176,.45,7.8,.7,'#c9a043');
    for(const z of [152,161,170])b.box(x-8.55,13.4,z,.12,1.3,3.4,'#2b3b44');
    flat(scene,x,8.061,203,11,.24,yellow);
    lamps.push([x,17.3,176.6,'#ffd09a',2.4]);
  }
  // 管制塔
  b.box(79,15,226,6.2,14,6.2,'#a59a86');b.box(79,15,229.2,1.2,13.6,.2,'#3a4a52');b.box(75.8,15,226,.2,13.6,1.2,'#3a4a52');
  b.box(79,10.2,226,15,4.4,12,'#8f8877');b.box(79,12.6,226,15.8,.5,12.8,'#5f5e58');
  for(let i=-2;i<=2;i++)b.box(79+i*2.8,10.6,232.1,1.7,1.4,.1,'#2c414c');
  b.add(new T.CylinderGeometry(6.1,4.6,1.4,8),'#8c8371',79,22.6,226,0,Math.PI/8);
  b.add(new T.CylinderGeometry(6.9,5.7,3.1,8),'#1d3946',79,24.9,226,0,Math.PI/8);
  for(let i=0;i<8;i++){const a=i*Math.PI/4;b.box(79+Math.cos(a)*6.35,24.9,226+Math.sin(a)*6.35,.22,3.2,.22,'#d2c8b2');}
  b.add(new T.CylinderGeometry(7.5,7.3,.6,8),'#d2c8b2',79,26.7,226,0,Math.PI/8);
  b.tube(79,30,226,.09,.16,6,'#4a4a46').box(79,27.8,223.5,.3,1.8,.3,'#4a4a46').box(79,29,223.5,3.6,.8,.35,'#d86f3c');
  lamps.push([79,33.1,226,'#ff4a34',2.2],[79,25,231.8,'#ffcf8d',1.4]);
  // 給油車・牽引車・コンテナ・吹き流し
  for(const [x,z,r] of [[108,196,.4],[150,222,-1.2]]){
    const c=Math.cos(r),s=Math.sin(r),at=(dx,dz)=>[x+dx*c+dz*s,z-dx*s+dz*c];
    let [px,pz]=at(0,.6);b.add(new T.CylinderGeometry(1.05,1.05,4.6,12),'#cfc9b8',px,9.9,pz,Math.PI/2,0,-r);
    [px,pz]=at(0,-2.9);b.box(px,9.7,pz,2,1.9,1.7,'#c56a33',r);
    [px,pz]=at(0,-.3);b.box(px,8.75,pz,1.7,.4,7,'#2b2c2d',r);
    for(const [dx,dz] of [[-.9,-2.7],[.9,-2.7],[-.9,1.9],[.9,1.9]]){[px,pz]=at(dx,dz);b.box(px,8.5,pz,.35,.85,.85,'#18191a',r);}
  }
  for(let i=0;i<7;i++)b.box(162+(i%2)*3,9.4+(i>4?2.6:0),206+(i%5)*6.6,2.5,2.55,6.1,['#8a4a35','#3d5f6a','#a28446','#5b6a55'][i%4]);
  b.tube(34,11.5,250,.06,.10,7,'#d8d2c2');
  for(let i=0;i<4;i++)b.add(new T.CylinderGeometry(.62-i*.09,.53-i*.09,.85,10,1,true),i%2?'#efe7d6':'#e0653a',34.6+i*.8,14.6-i*.12,250,0,0,Math.PI/2+.14);
  scene.add(b.build(new T.MeshStandardMaterial({vertexColors:true,roughness:.78,side:T.DoubleSide,envMapIntensity:.8})));
  for(let z=-641;z<=642;z+=32)for(const x of [-23.5,23.5])lamps.push([x,8.3,z,'#ffc983',.75]);
  for(let x=-19;x<=19;x+=3.8)lamps.push([x,8.3,-648,'#ff4634',.85],[x,8.3,648,'#5dffa0',.85]);
  for(let i=1;i<8;i++)for(const s of [-1,1])for(const x of i===4?[-9,-6,-3,0,3,6,9]:[-1.6,0,1.6])lamps.push([x,Math.max(8.6,heightAt(x,s*(650+i*27))+.6),s*(650+i*27),'#fff1d4',1.1]);
  for(let i=0;i<4;i++)lamps.push([-32-i*3,8.8,330,i<2?'#fff6e8':'#ff4a38',1.5]);
  for(let z=130;z<365;z+=26)lamps.push([33.6,8.3,z,'#4c8dff',.7]);
  return makeGlows(scene,lamps);
}
function vegetation(scene){
  const lobe=(x,y,z,r,squash,detail=0)=>{
    const g=new T.IcosahedronGeometry(r,detail),p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const a=p.getX(i),b=p.getY(i),c=p.getZ(i),k=1+.17*Math.sin(a*7.1/r+x*5)*Math.cos(c*6.3/r+y*3)+.10*Math.sin(b*9/r);
      p.setXYZ(i,a*k+x,b*k*squash+y,c*k+z);
    }
    return g;
  };
  const shape=lobes=>{
    const b=builder();for(const l of lobes)b.add(lobe(...l),'#ffffff');
    b.add(new T.CylinderGeometry(.045,.085,.62,5),'#6b5238',0,.28,0);
    const g=b.build(null).geometry,p=g.attributes.position,c=g.attributes.color,n=g.attributes.normal;
    for(let i=0;i<p.count;i++){
      const leaf=c.getX(i)>.9,k=leaf?.34+.80*smooth(.3,1.45,p.getY(i)):.9;c.setXYZ(i,c.getX(i)*k,c.getY(i)*k,c.getZ(i)*k);
      if(leaf){const v=new T.Vector3(p.getX(i),(p.getY(i)-.75)*1.2,p.getZ(i)).normalize().lerp(new T.Vector3(n.getX(i),n.getY(i),n.getZ(i)),.4).normalize();n.setXYZ(i,v.x,v.y,v.z);}
    }
    return g;
  };
  const shapes=[shape([[0,.80,0,.52,.88,1],[.42,.58,.18,.40,.80],[-.36,.55,-.22,.36,.8]]),shape([[0,.62,0,.44,1.0,1],[-.05,1.10,.04,.30,1.1]])];
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:1,envMapIntensity:.45});
  const cells=new Map(),dummy=new T.Object3D(),leaf=[new T.Color('#3f5226'),new T.Color('#5d6a30'),new T.Color('#2f4427'),new T.Color('#74703a')];
  const wood=(x,z)=>.5+.27*Math.sin(x/97+1.3*Math.sin(z/160))+.25*Math.cos(z/121-x/210)+.14*Math.sin(x/31+z/43);
  for(let placed=0,tries=0;placed<2600&&tries<60000;tries++){
    const x=(rand()-.5)*2300+150,z=(rand()-.5)*3400,y=heightAt(x,z);
    if(y<8.5||(Math.abs(z)<880&&x>-265&&x<425)||rand()>smooth(.50,.80,wood(x,z))*1.1+.008)continue;
    const steep=Math.hypot(heightAt(x+5,z)-y,heightAt(x,z+5)-y)/5;if(steep>.62)continue;
    const size=3.4+rand()*rand()*6.5,kind=rand()<.62?0:1;
    dummy.position.set(x,y-.6,z);dummy.rotation.set(0,rand()*6.28,0);dummy.scale.set(size*(.85+rand()*.4),size*(.8+rand()*.35),size*(.85+rand()*.4));dummy.updateMatrix();
    const key=kind+'/'+Math.floor(x/620)+'/'+Math.floor(z/700);
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push([dummy.matrix.clone(),leaf[Math.floor(rand()*3)].clone().lerp(leaf[3],rand()*rand()*.7)]);placed++;
  }
  // 区画ごとに分け、画面の外の木は描かない。
  for(const [key,list] of cells){
    const mesh=new T.InstancedMesh(shapes[+key[0]],material,list.length);
    list.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c);});
    mesh.computeBoundingSphere();scene.add(mesh);
  }
}
export function createWorld(scene,renderer){
  scene.fog=new T.FogExp2('#9f9a8b',hazeDensity);
  scene.add(new T.HemisphereLight(0xb4cdf0,0x64543c,1.35));
  const key=new T.DirectionalLight(0xffd2a4,3.5);scene.add(key,key.target);
  const fill=new T.DirectionalLight(0xa9c6ee,.42);fill.position.set(500,140,500);scene.add(fill);
  key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.bias=-.0006;key.shadow.normalBias=.06;
  Object.assign(key.shadow.camera,{left:-34,right:34,top:34,bottom:-34,near:20,far:420});
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
  const sky=makeSky(scene),sea=makeSea(scene,landGLSL);
  const lightingScene=new T.Scene(),lightingSky=makeSky(lightingScene,0);
  const pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(lightingScene,0,.1,14500,{size:128}).texture;scene.environmentIntensity=.70;
  lightingSky.geometry.dispose();lightingSky.material.dispose();pmrem.dispose();
  terrain(scene);const glows=[airfield(scene)];vegetation(scene);
  const carrier=createCarrierView(gritty);scene.add(carrier.group);glows.push(carrier.glows);
  const size=new T.Vector2();let shaded=true;
  return {
    showCarrier(on){carrier.group.visible=on;sea.material.uniforms.ship.value.set(carrierDeck.x,carrierDeck.z,on?1:0);},
    update(camera,time,focus,clearance){
      sky.position.copy(camera.position);sky.material.uniforms.clock.value=time;sea.material.uniforms.clock.value=time;
      renderer.getDrawingBufferSize(size);for(const g of glows)g.material.uniforms.high.value=size.y*.5;
      carrier.update(time);
      // 影は地面の近くにいるときだけ計算し直す。
      const low=clearance<45;
      if(low||shaded){
        key.target.position.copy(focus);key.position.copy(focus).addScaledVector(keyLight,200);
        key.target.updateMatrixWorld();renderer.shadowMap.needsUpdate=true;
      }
      shaded=low;
    }
  };
}
