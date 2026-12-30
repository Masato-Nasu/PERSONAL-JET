import * as T from 'three';
import {carrierDeck,carrierSurfaces} from './carrier.js';
import {makeGlows} from './atmosphere.js';
import {builder} from './builder.js';
const {x:X,z:Z,level:L}=carrierDeck;
const outline=[[-27,142],[27,142],[35,121],[35,-86],[22,-132],[9,-154],[-11,-154],[-27,-128],[-35,-86],[-35,121]];
let seed=91;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};

function deckTexture(){
  const c=document.createElement('canvas');c.width=512;c.height=2048;const g=c.getContext('2d');
  g.scale(512/72,2048/300);g.translate(36,155);
  g.fillStyle='#4c5054';g.fillRect(-36,-155,72,300);
  for(let i=0;i<700;i++){g.fillStyle=`rgba(${rand()<.5?'20,22,24':'112,112,108'},${rand()*.10})`;g.fillRect(-36+rand()*72,-155+rand()*300,1+rand()*9,2+rand()*18);}
  g.fillStyle='#24272a66';for(let z=-150;z<145;z+=12)g.fillRect(-36,z,72,.12);for(let x=-30;x<36;x+=12)g.fillRect(x,-155,.12,300);
  // 着艦のタイヤ痕、カタパルト、昇降機
  for(let i=0;i<150;i++){g.fillStyle=`rgba(14,15,16,${.10+rand()*.26})`;g.fillRect((rand()<.5?-1.5:1.1)+(rand()-.5)*3.4,18+rand()*70,.32,8+rand()*34);}
  const smear=g.createLinearGradient(0,100,0,-60);smear.addColorStop(0,'#14161700');smear.addColorStop(.35,'#14161788');smear.addColorStop(1,'#14161700');g.fillStyle=smear;g.fillRect(-4.6,-60,9.2,160);
  for(const x of [-9.5,9.5]){g.fillStyle='#1b1e2099';g.fillRect(x-1.3,-146,2.6,96);g.fillStyle='#c8c4b4';g.fillRect(x-1.5,-146,.16,96);g.fillRect(x+1.34,-146,.16,96);g.fillStyle='#0b0c0d';g.fillRect(x-.12,-146,.24,96);}
  g.strokeStyle='#c9a354';g.lineWidth=.35;for(const [x,z] of [[21,28],[21,66],[-33.8,62]])g.strokeRect(x,z,12.6,20);
  g.strokeStyle='#b8473a';g.lineWidth=.4;g.setLineDash([2.4,1.2]);g.beginPath();g.moveTo(17.5,120);g.lineTo(17.5,-62);g.lineTo(31,-70);g.stroke();g.setLineDash([]);
  g.fillStyle='#1c1f22';for(let z=-148;z<142;z+=4)for(let x=-33;x<34;x+=4)g.fillRect(x-.11,z-.11,.22,.22);
  g.fillStyle='#d9d5c6cc';g.font='bold 15px Helvetica,sans-serif';g.textAlign='center';g.fillText('01',0,-104);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;
}
function surface(faces,material){
  const p=[];for(const {points} of faces)for(let i=1;i<points.length-1;i++)p.push(...points[0],...points[i],...points[i+1]);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.computeVertexNormals();
  const m=new T.Mesh(g,material);m.receiveShadow=true;return m;
}
export function createCarrierView(gritty){
  const group=new T.Group();group.visible=false;
  // 甲板。輪郭と高さは着艦の判定と同じ。
  const shape=new T.Shape(outline.map(([x,z])=>new T.Vector2(x,-z)));
  const deck=new T.ShapeGeometry(shape),uv=deck.attributes.uv,dp=deck.attributes.position;
  for(let i=0;i<uv.count;i++)uv.setXY(i,(dp.getX(i)+36)/72,1-(-dp.getY(i)+155)/300);
  deck.rotateX(-Math.PI/2);
  const top=new T.Mesh(deck,gritty(new T.MeshStandardMaterial({map:deckTexture(),color:0xd2dae4,roughness:.80,metalness:.12}),.5));
  top.position.set(X,L,Z);top.receiveShadow=true;group.add(top);
  const [,markings]=carrierSurfaces();
  for(const color of new Set(markings.map(f=>f.color)))
    group.add(surface(markings.filter(f=>f.color===color),gritty(new T.MeshStandardMaterial({color,roughness:.85}),.9)));
  // 船体。喫水線から甲板へ開く断面で、側面に張り出しと開口部を付ける
  const rings=[[-4,.52,.93],[1.6,.60,.945],[2.6,.61,.946],[9,.68,.955],[14.4,.80,.97],[16.6,1,1],[L-.02,1,1]],tone=['#4a2a26','#17191b','#6b757c','#747f86','#5d676d','#68727a'];
  const hp=[],hc=[],color=new T.Color();
  for(let r=0;r<rings.length-1;r++)for(let i=0;i<outline.length;i++){
    const at=(k,j)=>{const [y,sx,sz]=rings[k],[x,z]=outline[j%outline.length];return [x*sx,y,z*sz];};
    const a=at(r,i),b=at(r,i+1),c=at(r+1,i+1),d=at(r+1,i);hp.push(...a,...b,...c,...a,...c,...d);
    color.set(tone[r]);for(let k=0;k<6;k++)hc.push(color.r,color.g,color.b);
  }
  const hull=new T.BufferGeometry();hull.setAttribute('position',new T.Float32BufferAttribute(hp,3));hull.setAttribute('color',new T.Float32BufferAttribute(hc,3));hull.computeVertexNormals();
  const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.62,metalness:.25,side:T.DoubleSide,envMapIntensity:.9});
  const body=new T.Mesh(hull,paint);body.position.set(X,0,Z);group.add(body);

  const b=builder(),lamps=[],G='#8b959b',D='#6d777d',K='#2a3136',W='#c9cdca';
  for(const s of [-1,1]){
    for(let z=-78;z<=112;z+=19){b.box(s*36.2,L-1.5,z,2.4,.3,15,D);for(let k=-7;k<=7;k+=3.5)b.box(s*37.3,L-.9,z+k,.08,1.2,.08,W);b.box(s*37.3,L-.35,z,.06,.06,14.4,W).box(s*37.3,L-.8,z,.05,.05,14.4,W);}
    for(const z of [-60,20,72])b.box(s*26.6,9.4,z,6,6.4,22,K);
    for(const z of [-96,102]){b.box(s*35.5,L-2.2,z,6,1.2,8,D).tube(s*36.5,L-.6,z,1.1,1.3,2,G).tube(s*37.4,L+.4,z,.12,.12,3.2,K,'x');}
    for(let z=-84;z<=122;z+=10)lamps.push([X+s*34.6,L+.25,Z+z,'#8fd0ff',.55]);
    for(let z=-120;z<=132;z+=9)lamps.push([X+s*13,L+.12,Z+z,'#fff0cf',.42]);
  }
  // 着艦拘束索と、カタパルト後ろの防風板
  for(const z of [62,55,48,41]){b.tube(0,L+.10,z,.045,.045,27,'#15181a','x',6);for(const s of [-1,1])b.box(s*13.7,L+.12,z,.9,.24,.7,'#c9a043');}
  // 艦橋
  b.box(24,L+3.6,-19,8.4,7.2,34,G).box(24,L+7.35,-19,9.4,.35,35,D);
  for(let z=-33;z<=-5;z+=4)b.box(19.74,L+2.2,z,.14,2.1,1.3,z%8?'#3c454b':'#4c565c');
  for(let z=-32;z<=-6;z+=3.2)b.box(19.74,L+5.4,z,.12,.8,1.2,K);
  b.box(24,L+9.6,-26,9.2,4.2,16,G).box(24,L+10.7,-26,9.5,1.25,16.3,'#122630').box(24,L+12,-26,10.6,.4,17.4,D);
  for(let z=-33;z<=-19;z+=2)b.box(19.2,L+10.7,z,.16,1.3,.16,W);
  b.box(24,L+13.9,-27.5,7.4,3.4,10,G).box(24,L+14.8,-27.5,7.7,1.05,10.3,'#122630').box(24,L+15.8,-27.5,8.4,.35,11,D);
  b.add(new T.CylinderGeometry(2.3,3,7,4),D,25,L+11,-9.5,0,Math.PI/4).box(25,L+14.6,-9.5,3.9,.7,3.9,K);
  for(let z=-35;z<=-3;z+=2.3)b.box(19.3,L+8.1,z,.07,1.1,.07,W);b.box(19.3,L+8.6,-19,.06,.06,33,W).box(19.3,L+8.15,-19,.05,.05,33,W);
  b.tube(24,L+21.5,-28.5,.32,.62,11.5,W).tube(24,L+29.4,-28.5,.09,.2,5,W);
  for(const [y,w] of [[19.5,8],[22.6,10.5],[25.4,6]])b.box(24,L+y,-28.5,w,.24,.3,W);
  for(const s of [-1,1])b.box(24+s*2.2,L+18,-28.5,.18,5.4,.18,W,0,0,s*.4);
  b.add(new T.SphereGeometry(1.7,14,10),'#dcdad0',22.4,L+17.6,-23.6).add(new T.SphereGeometry(1.15,12,8),'#dcdad0',26.4,L+17.1,-32.4);
  for(const [x,z] of [[21,-35],[27,-35],[27,-4]])b.tube(x,L+10.5,z,.05,.07,6,W);
  // 駐機中の小型機と牽引車。滑走線の外側だけに置く
  const parked=(x,z,r)=>{
    const c=Math.cos(r),s=Math.sin(r),q=(dx,y,dz,w,h,l,col,rz=0)=>b.box(x+dx*c+dz*s,L+y,z-dx*s+dz*c,w,h,l,col,r,0,rz);
    const bodyShape=new T.CylinderGeometry(.35,.85,9.5,8);bodyShape.rotateX(-Math.PI/2);bodyShape.scale(1.25,.8,1);b.add(bodyShape,'#9aa3a6',x,L+1.55,z,0,r);
    q(0,2.15,-1.6,.85,.65,2.2,'#22333c');q(0,1.5,1.4,5.2,.14,3,'#8a9497');
    for(const k of [-1,1]){q(k*2.55,2.9,1.6,.14,2.9,2.3,'#7e888c',k*.16);q(k*1,2.5,3.9,.12,1.9,1.5,'#d06a3a',k*-.3);q(k*.9,.55,1.2,.2,1.1,.55,'#1d1f20');}
    q(0,.55,-3,.2,1.1,.45,'#1d1f20');
  };
  parked(26,8,2.3);parked(26.5,20,2.3);parked(-26,-62,-.75);parked(-26.5,-49,-.75);parked(27,94,2.3);
  for(const [x,z,r] of [[21.5,-44,.3],[-24,32,1.2]])b.box(x,L+.75,z,1.7,1,3.3,'#d3a232',r).box(x,L+.4,z,1.9,.5,2.2,'#1b1c1d',r);
  const fittings=b.build(paint);fittings.position.set(X,0,Z);group.add(fittings);
  const dish=builder().box(0,0,0,5.6,1.7,.35,W).box(0,0,.5,.3,.3,1,K).build(paint);dish.position.set(X+24,L+26.6,Z-28.5);group.add(dish);
  lamps.push([X+24,L+32,Z-28.5,'#ff4433',2],[X+19.4,L+10.8,Z-26,'#ffc27c',1.2],[X+19.6,L+5.5,Z-12,'#ffc27c',.9],[X+19.6,L+2.4,Z-29,'#ffc27c',.9]);
  // 着艦誘導灯
  for(let i=-3;i<=3;i++)lamps.push([X-31,L+2,Z+70+i*.9,i?'#58ff9a':'#ffb347',i?.8:1.3]);
  const glows=makeGlows(group,lamps);
  return {group,glows,update(time){if(group.visible)dish.rotation.y=time*.9;}};
}
