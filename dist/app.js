import * as T from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {advance,clamp,demoDuration,demoFlight,initialFlight,rideHeight,runway,startManeuver} from './physics.js?v=tighter-turns';
import {heightAt} from './world.js?v=golden-hour';
import {carrierDeck,deckHeight,initialCarrierFlight} from './carrier.js';
import {createLite} from './lite.js?v=golden-hour';
import {initialCombatFlight,startCombat,advanceCombat} from './combat.js?v=carrier-formation';
import {combatView} from './combat-view.js?v=golden-hour';
import {jetFinishMaterial,loadJetOcclusion} from './jet-finish.js?v=mirror-canopy';

import {createJetHardware} from './jet-hardware.js?v=wing-guns';
import {cockpitEye,cockpitFov,paintCockpit} from './cockpit-view.js';

// 3D表示だけで使う部品。簡易表示の端末では読み込まない。
const loadScenery=()=>Promise.all([import('./scenery.js'),import('./combat-fx.js')]);
const el=id=>document.getElementById(id);
const buttons={combat:el('combat-start'),gun:el('gun'),missile:el('missile'),start:el('start'),carrier:el('carrier-start'),demo:el('demo'),camera:el('camera'),reset:el('reset'),home:el('home'),brake:el('brake')};
const power=el('power'), stick=el('stick'), mapCanvas=el('map').querySelector('canvas');
const map=mapCanvas.getContext('2d');
const keys=new Set(), touch={x:0,y:0,id:null,brake:null,press:null,lastTap:null};
let maneuverNotice=null;
const scene=new T.Scene();
const camera=new T.PerspectiveCamera(58,1,.13,15000);
const airframe=new T.Group();
const hardware=createJetHardware(airframe);
const showcase={x:-1400,y:188,z:450,heading:1.80,pitch:.018,bank:-.08,phase:'air',throttle:.64};
const weapons={gun:false,missile:false,gunTap:false,missileTap:false};
const effects=combatView(el('combat-view'));
let battle=null,carrierLeg=null;
const interceptHeight=300/3.28084;
const headingRotation=new T.Quaternion();
const yAxis=new T.Vector3(0,1,0);
const chaseProjection=new T.Vector3();
const modelPosition=new T.Vector3(), eye=new T.Vector3(), focus=new T.Vector3(), desired=new T.Vector3();
// 描画が追いつかない端末では、解像度を段階的に下げる。
const pace={sum:0,count:0,scale:1};
let renderWorld, renderer, lite, mode='intro', flight=initialFlight(), loaded=false, cockpit=false, elapsed=0;
let audio, lastText='', lastHud=0, chaseRollScreen=null, fx;
const carrierGround=(x,z)=>Math.max(heightAt(x,z),deckHeight(x,z));
const groundAt=(x,z)=>mode==='carrier'?carrierGround(x,z):heightAt(x,z);
const isPiloting=()=>mode==='manual'||mode==='combat'||mode==='carrier';
const mobile=navigator.maxTouchPoints>0||matchMedia('(any-pointer: coarse)').matches;
let viewWidth=innerWidth,viewHeight=innerHeight, portraitIntro=false;

function addShadow(){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const c=canvas.getContext('2d');
  const gradient=c.createRadialGradient(64,64,4,64,64,64);
  gradient.addColorStop(0,'rgba(12,14,15,.55)');gradient.addColorStop(.48,'rgba(12,14,15,.30)');gradient.addColorStop(1,'rgba(12,14,15,0)');
  c.fillStyle=gradient;c.fillRect(0,0,128,128);
  const mat=new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const mesh=new T.Mesh(new T.PlaneGeometry(11,6),mat);mesh.rotation.x=-Math.PI/2;scene.add(mesh);return mesh;
}
function startAudio(){
  if(!audio){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    try {
      const ctx=new Audio(), engine=ctx.createOscillator(), band=ctx.createBiquadFilter(), gain=ctx.createGain(), low=ctx.createGain();
      const wave=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate), data=wave.getChannelData(0);
      for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
      const noise=ctx.createBufferSource();noise.buffer=wave;noise.loop=true;
      band.type='lowpass';band.frequency.value=190;
      engine.type='triangle';engine.frequency.value=41;
      low.gain.value=.19;gain.gain.value=0;
      engine.connect(low).connect(gain);noise.connect(band).connect(gain);gain.connect(ctx.destination);
      engine.start();noise.start();audio={ctx,engine,band,gain,wave};
    } catch {return;}
  }
  if(audio.ctx.state==='suspended')audio.ctx.resume().catch(()=>{});
}
function weaponAudio(kind){
  if(!audio||audio.ctx.state!=='running')return;
  const ctx=audio.ctx, now=ctx.currentTime;
  if(kind==='destroyed'){
    const boom=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), volume=ctx.createGain();
    boom.buffer=audio.wave;filter.type='lowpass';
    filter.frequency.setValueAtTime(1350,now);filter.frequency.exponentialRampToValueAtTime(72,now+.78);
    volume.gain.setValueAtTime(.001,now);volume.gain.linearRampToValueAtTime(.37,now+.021);
    volume.gain.exponentialRampToValueAtTime(.001,now+1.12);
    boom.connect(filter).connect(volume).connect(ctx.destination);boom.start(now);boom.stop(now+1.13);
    boom.onended=()=>{boom.disconnect();filter.disconnect();volume.disconnect();};
    return;
  }
  if(kind==='warning'){
    const tone=ctx.createOscillator(), volume=ctx.createGain();
    tone.type='triangle';tone.frequency.setValueAtTime(870,now);tone.frequency.setValueAtTime(1130,now+.13);
    volume.gain.setValueAtTime(.001,now);
    for(const delay of [0,.13,.26]){
      volume.gain.setValueAtTime(.001,now+delay);
      volume.gain.linearRampToValueAtTime(.09,now+delay+.02);
      volume.gain.exponentialRampToValueAtTime(.001,now+delay+.10);
    }
    tone.connect(volume).connect(ctx.destination);tone.start(now);tone.stop(now+.38);return;
  }
  if(kind==='missile'){
    const motor=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), envelope=ctx.createGain();
    motor.buffer=audio.wave;filter.type='bandpass';filter.Q.value=.78;
    filter.frequency.setValueAtTime(760,now+.17);filter.frequency.exponentialRampToValueAtTime(165,now+.82);
    envelope.gain.setValueAtTime(.001,now);envelope.gain.linearRampToValueAtTime(.18,now+.24);
    envelope.gain.exponentialRampToValueAtTime(.001,now+.91);
    motor.connect(filter).connect(envelope).connect(ctx.destination);motor.start(now+.15);motor.stop(now+.92);
    motor.onended=()=>{motor.disconnect();filter.disconnect();envelope.disconnect();};
    return;
  }
  const duration=kind==='gun'?.045:.16;
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type=kind==='gun'?'triangle':'sawtooth';
  osc.frequency.setValueAtTime(kind==='gun'?130:90,now);
  osc.frequency.exponentialRampToValueAtTime(38,now+duration);
  gain.gain.setValueAtTime(kind==='gun'?.027:.055,now);gain.gain.exponentialRampToValueAtTime(.001,now+duration);
  osc.connect(gain).connect(ctx.destination);osc.start();osc.stop(now+duration);
  osc.onended=()=>{osc.disconnect();gain.disconnect();};
}
function audioFrame(){
  if(!audio)return;
  const now=audio.ctx.currentTime, flying=mode!=='intro'&&flight.phase!=='crashed'&&!battle?.destruction;
  audio.engine.frequency.setTargetAtTime(42+flight.throttle*46+flight.speed*.22,now,.18);
  audio.band.frequency.setTargetAtTime(180+flight.speed*10+flight.throttle*250,now,.18);
  audio.gain.gain.setTargetAtTime(flying?.014+flight.speed*.00045+flight.throttle*.027:0,now,.14);
}
function resize(){
  const viewport=window.visualViewport;
  viewWidth=document.documentElement.clientWidth||innerWidth;
  viewHeight=Math.max(1,Math.round(viewport&&viewport.scale<=1?viewport.height:innerHeight));
  // Some phone browsers present a desktop-width page, then shrink it to the screen.
  const viewportScale=viewport?.scale||1;
  const screenScale=mobile&&screen.width>0&&screen.width<=600?viewWidth/screen.width:1;
  const hudScale=clamp(Math.max(1,screenScale,1/viewportScale),1,3);
  const hudWidth=viewWidth/hudScale,hudHeight=viewHeight/hudScale;
  const touchLayout=mobile||hudWidth<=700||hudScale>1;
  portraitIntro=touchLayout&&hudWidth<670&&hudHeight>hudWidth;
  const {style,classList}=document.body;
  style.setProperty('--game-height',viewHeight+'px');
  style.setProperty('--hud-width',hudWidth+'px');
  style.setProperty('--hud-height',hudHeight+'px');
  style.setProperty('--hud-scale',String(hudScale));
  classList.toggle('touch-hud',touchLayout);
  classList.toggle('hud-compact',touchLayout&&hudWidth<=365);
  classList.toggle('hud-short',touchLayout&&hudHeight<=460);
  classList.toggle('hud-very-short',touchLayout&&hudHeight<=360);
  classList.toggle('hud-landscape',touchLayout&&hudWidth>=540&&hudHeight<=500&&hudWidth>hudHeight);
  classList.toggle('portrait-intro',portraitIntro);
  camera.aspect=viewWidth/viewHeight;
  const combatFov=2*Math.atan(Math.tan(15*Math.PI/180)/camera.aspect)*180/Math.PI;
  camera.fov=cockpit?cockpitFov:mode==='intro'&&portraitIntro?65:battle?Math.min(82,Math.max(57,combatFov)):57;
  camera.updateProjectionMatrix();
  if(cockpit)paintCockpit(el('cockpit-frame'),viewWidth,viewHeight,devicePixelRatio);
  effects.resize(viewWidth,viewHeight,devicePixelRatio);
  if(renderer){
    renderer.setPixelRatio(Math.min(devicePixelRatio,mobile?1.35:1.55)*pace.scale);
    renderer.setSize(viewWidth,viewHeight);
  }else{lite.resize(viewWidth,viewHeight,devicePixelRatio);}
}
function throttleAvailable(available){
  power.tabIndex=available?0:-1;
  power.setAttribute('aria-disabled',String(!available));
}
function keepPace(milliseconds){
  if(!renderer||document.hidden||milliseconds>250)return;
  pace.sum+=milliseconds;pace.count++;
  if(pace.count<50)return;
  const average=pace.sum/pace.count;pace.sum=pace.count=0;
  if(average>24&&pace.scale>.6){pace.scale=Math.max(.6,pace.scale*.85);resize();}
}
function updateThrottle(){
  const value=Math.round(flight.throttle*100), text=value+'%';
  if(power.getAttribute('aria-valuetext')===text)return;
  power.setAttribute('aria-valuenow',String(value));
  power.setAttribute('aria-valuetext',text);
  power.style.setProperty('--power',text);
  el('percent').textContent=text;
}
function resetTouch(){
  weapons.gun=false;weapons.missile=false;weapons.gunTap=false;weapons.missileTap=false;
  const pointer=touch.id;
  updateStick(0,0,0);
  touch.id=null;touch.brake=null;touch.press=null;touch.lastTap=null;
  if(pointer!==null&&stick.hasPointerCapture?.(pointer))stick.releasePointerCapture(pointer);
}
function setCockpit(value){
  const changed=cockpit!==value;
  cockpit=value;
  if(changed){
    chaseRollScreen=null;
    if(loaded)resize();
  }
  document.body.classList.toggle('cockpit',value);
  buttons.camera.title=value?'機外視点 (C)':'操縦席視点 (C)';
  buttons.camera.setAttribute('aria-pressed',String(value));
}
function syncCombatHud(){
  const active=!!battle, isCarrier=mode==='carrier';
  document.body.classList.toggle('combat',active);
  el('wave-label').textContent=isCarrier?'ENEMY':'WAVE';
  el('combat-view').hidden=!active;el('combat-info').hidden=!active;el('weapons').hidden=!active;
  buttons.brake.hidden=active||(mode!=='manual'&&!isCarrier);
  el('manual-help').textContent=active?'SPACE 機関銃　X ミサイル　矢印キー 操縦　W / S 推力':'W / S 推力　↑ 下降　↓ 上昇　← / → 旋回　SPACE ブレーキ';
  el('map-title').textContent=active?(isCarrier?'CARRIER / RADAR':'RADAR / 1.5 KM'):isCarrier?'CARRIER / 00':'COASTAL / 36';
  mapCanvas.setAttribute('aria-label',active?(isCarrier?'敵機と空母の位置を表示するレーダー':'敵機の位置を表示するレーダー'):isCarrier?'空母と機体の位置':'滑走路の位置と機首方位');
}
function begin(next){
  if(!loaded&&next!=='intro')return;
  keys.clear();resetTouch();setCockpit(false);elapsed=0;mode=next;maneuverNotice=null;
  const isCombat=next==='combat', isCarrier=next==='carrier', canPilot=isPiloting();
  flight=isCombat?initialCombatFlight(initialFlight()):isCarrier?initialCarrierFlight():initialFlight();
  renderWorld?.showCarrier(isCarrier);fx?.clear();
  chaseRollScreen=null;
  battle=isCombat?startCombat(flight):null;
  carrierLeg=isCarrier?'launch':null;
  document.body.classList.toggle('playing',next!=='intro');
  document.body.classList.toggle('piloting',canPilot);
  el('intro').hidden=next!=='intro';el('flight').hidden=next==='intro';
  buttons.camera.disabled=false;buttons.gun.disabled=false;buttons.missile.disabled=false;
  throttleAvailable(canPilot);stick.hidden=!canPilot;
  el('manual-help').hidden=next==='demo';
  syncCombatHud();
  updateThrottle();lastHud=0;resize();
  buttons.reset.title=isCarrier?'空母の甲板に戻る (R)':'滑走路に戻る (R)';
  if(next!=='intro')startAudio();
}
function radarFrame(){
  const center=72, scale=.0415, cos=Math.cos(flight.heading), sin=Math.sin(flight.heading);
  map.fillStyle='#14292f';map.fillRect(0,0,144,144);
  map.save();map.translate(center,center);
  map.strokeStyle='#78959080';map.lineWidth=1;
  for(const radius of [20,40,62]){map.beginPath();map.arc(0,0,radius,0,Math.PI*2);map.stroke();}
  map.beginPath();map.moveTo(0,0);map.lineTo(-25,-59);map.moveTo(0,0);map.lineTo(25,-59);map.stroke();
  map.fillStyle='#ffe0a3';map.beginPath();map.moveTo(0,-6);map.lineTo(4,5);map.lineTo(0,2.3);map.lineTo(-4,5);map.closePath();map.fill();
  for(const e of battle.enemies){
    if(e.hp<=0)continue;
    const dx=e.p.x-flight.x,dz=e.p.z-flight.z;
    const x=(dx*cos+dz*sin)*scale,z=(-dx*sin+dz*cos)*scale;
    const distance=Math.hypot(x,z), k=Math.min(1,61/Math.max(1,distance));
    map.fillStyle=battle.target===e.id?'#ffd88f':battle.guide===e?'#ffc3a3':'#ff8579';
    map.fillRect(x*k-2,z*k-2,4,4);
  }
  if(mode==='carrier'){
    const dx=carrierDeck.x-flight.x,dz=carrierDeck.z-flight.z;
    const x=(dx*cos+dz*sin)*scale,z=(-dx*sin+dz*cos)*scale;
    const k=Math.min(1,61/Math.max(1,Math.hypot(x,z)));
    map.strokeStyle='#8ce8dc';map.lineWidth=1.4;map.strokeRect(x*k-3,z*k-3,6,6);
  }
  if(battle.incoming&&!battle.result){
    const p=battle.incoming.p,dx=p.x-flight.x,dz=p.z-flight.z;
    const x=(dx*cos+dz*sin)*scale,z=(-dx*sin+dz*cos)*scale;
    const k=Math.min(1,61/Math.max(1,Math.hypot(x,z)));
    map.strokeStyle='#ff6154';map.lineWidth=1.5;map.beginPath();
    map.moveTo(x*k,z*k-5);map.lineTo(x*k+5,z*k);map.lineTo(x*k,z*k+5);map.lineTo(x*k-5,z*k);
    map.closePath();map.stroke();
  }
  map.restore();
}
function mapFrame(){
  if(battle){radarFrame();return;}
  const size=144, center=72, scale=.0304, isCarrier=mode==='carrier';
  const originX=isCarrier?carrierDeck.x:0,originZ=isCarrier?carrierDeck.z:0;
  map.clearRect(0,0,size,size);
  map.fillStyle='#183444';map.fillRect(0,0,size,size);
  map.strokeStyle='#8ba4a42b';map.lineWidth=.7;
  for(let v=0;v<=size;v+=18){map.beginPath();map.moveTo(v,0);map.lineTo(v,size);map.moveTo(0,v);map.lineTo(size,v);map.stroke();}
  map.save();map.translate(center,center);
  map.beginPath();
  for(let i=0;i<=100;i++){
    const theta=i/100*Math.PI*2;
    const z=Math.sin(theta)*1700,x=150+Math.cos(theta)*990+145*Math.sin(z/550);
    if(i===0)map.moveTo((x-originX)*scale,(z-originZ)*scale);else map.lineTo((x-originX)*scale,(z-originZ)*scale);
  }
  map.closePath();map.fillStyle='#677655';map.fill();map.strokeStyle='#b3ad7e';map.stroke();
  const surface=isCarrier?carrierDeck:runway;
  map.strokeStyle='#f2d7a4';map.lineWidth=isCarrier?4:2;map.beginPath();
  map.moveTo(0,-surface.halfLength*scale);map.lineTo(0,surface.halfLength*scale);map.stroke();
  const x=clamp((flight.x-originX)*scale,-64,64),z=clamp((flight.z-originZ)*scale,-64,64);
  map.translate(x,z);map.rotate(flight.heading);map.fillStyle='#ffda96';map.strokeStyle='#1b241e';map.lineWidth=1.25;
  map.beginPath();map.moveTo(0,-7);map.lineTo(5,5);map.lineTo(0,2.3);map.lineTo(-5,5);map.closePath();map.fill();map.stroke();map.restore();
  map.fillStyle='#e0d3b4';map.font='10px Helvetica';map.fillText('N',5,12);
}
function statusText(){
  if(battle?.result)return battle.result+'。「再開」で新しい作戦を開始。';
  if(battle?.incoming){
    const missile=battle.incoming;
    const range=Math.round(Math.hypot(missile.p.x-flight.x,missile.p.y-flight.y,missile.p.z-flight.z));
    const action=flight.maneuver?.action==='loop'?'ループ中':range>223?'もう少し引きつける':range>94?'今すぐ ↓ を2回タップ':'至近距離';
    return '⚠ ミサイル '+range+' m｜'+action;
  }
  if(battle?.evadeTime>0)return 'ミサイル回避｜追尾を振り切りました';
  if(flight.maneuver)return maneuverLabel(flight.maneuver.action)+'中';
  if(flight.phase==='air'&&!battle?.result&&maneuverNotice&&performance.now()<maneuverNotice.until)return maneuverNotice.text;
  if(battle){
    if(battle.enemies.every(e=>e.hp===0))return 'ウェーブクリア';
    if(battle.gunAssist&&battle.target===null)return '機銃補助｜機関銃を押し続けて射撃';
    if(battle.threat)return '後方に敵機｜旋回して射線から外れてください';
    if(battle.noticeTime>0)return battle.notice;
    if(flight.speed<55)return '速度低下｜推力を上げてください';
    if(battle.target!==null)return battle.ammo>0?'ロックオン｜ミサイル発射可能':'ミサイル残弾なし｜機関銃で迎撃';
    if(battle.tracking!==null)return '捕捉中｜敵機を照準内に維持';
    const enemy=battle.guide;
    if(enemy){
      const x=enemy.p.x-flight.x,y=enemy.p.y-flight.y,z=enemy.p.z-flight.z;
      const azimuth=Math.atan2(x,-z)-flight.heading;
      const bearing=Math.atan2(Math.sin(azimuth),Math.cos(azimuth));
      const range=Math.round(Math.hypot(x,y,z));
      const elevation=Math.atan2(y,Math.hypot(x,z))-flight.pitch;
      if(Math.abs(bearing)>.24){
        const side=bearing<0?'左':'右', region=Math.abs(bearing)>Math.PI*.5?'後方':'前方';
        return '敵機 '+side+region+' '+range+' m｜'+side+'へ旋回';
      }
      if(Math.abs(elevation)>.18)return '敵機 '+(elevation>0?'上方':'下方')+' '+range+' m｜機首を'+(elevation>0?'上げる':'下げる');
      return '敵機 正面 '+range+' m｜丸印を狙って射撃';
    }
    return 'レーダーで敵機の位置を確認';
  }
  if(mode==='carrier')return carrierStatus();
  if(flight.phase==='crashed')return '機体が地面に接触しました。「再開」で滑走路に戻れます。';
  if(flight.phase==='complete')return mode==='demo'?'デモ飛行完了｜「終了」から手動操縦を選べます。':'着陸成功｜滑走路上に停止しました。';
  if(flight.phase==='landing')return mode==='demo'?'デモ飛行｜着陸・減速中':'接地しました。推力を絞ってブレーキ。';
  if(mode==='demo')return flight.phase==='ground'?'デモ飛行｜離陸滑走':'デモ飛行｜海岸を旋回して滑走路へ';
  if(flight.phase==='ground'){
    if(flight.speed<4)return '左下のスロットルを右へ動かして滑走開始';
    return flight.speed<35?'滑走中｜速度を上げる':'右下の「↓ 上昇」を押し続けて離陸';
  }
  const altitude=flight.y-rideHeight(flight)-runway.level;
  if(Math.abs(flight.x)<130&&Math.abs(flight.z)>450&&altitude<90)
    return '進入｜滑走路と方位を合わせ、推力を絞ってゆっくり降下';
  if(altitude<40&&flight.speed<41)return '速度低下｜推力を上げる';
  return '飛行中｜滑走路 36 / 18 どちらからでも進入できます';
}
function carrierStatus(){
  const {phase,throttle,speed,x,y,z,heading,gear}=flight;
  if(phase==='crashed')return '発着失敗｜「再開」で空母の甲板へ';
  if(phase==='complete')return carrierLeg==='return'?'任務完了｜敵機を迎撃し、空母に着艦しました':'着艦成功｜再開して迎撃任務へ';
  if(phase==='landing')return '着艦ワイヤー捕捉｜甲板上で減速中';
  if(phase==='ground'){
    if(throttle<.8)return '空母から発艦｜推力を80%以上に上げる';
    return speed<31?'カタパルト加速｜「↓ 上昇」を押し続ける':'「↓ 上昇」を押し続けて発艦';
  }
  if(carrierLeg==='launch'){
    const height=Math.max(0,Math.round((y-carrierDeck.level-rideHeight(flight))*3.28084));
    return '発艦成功｜甲板上 '+height+' ft / 300 ft まで上昇して迎撃';
  }
  const dx=carrierDeck.x-x,dz=z-carrierDeck.z;
  const range=Math.hypot(dx,dz);
  if(dz>130&&dz<1000&&Math.abs(dx)<110&&Math.cos(heading)>.92){
    const aboveDeck=y-carrierDeck.level-rideHeight(flight);
    const feet=Math.max(0,Math.round(aboveDeck*3.28084));
    const glideHeight=(dz-70)*.055;
    const steer=Math.abs(dx)>9?'中央線へ'+(dx>0?'右':'左'):'方位000°を維持';
    const descent=aboveDeck>glideHeight+4?'高度を下げる':aboveDeck<glideHeight-4?'降下を緩める':'そのまま降下';
    const tip=speed>78?'推力を絞る':speed<47?'推力を上げる':gear<.8&&aboveDeck<45?'脚の展開を待つ':descent;
    return '着艦進入 '+Math.round(dz-130)+' m｜甲板上 '+feet+' ft｜'+steer+'・'+tip;
  }
  const bearing=Math.round(Math.atan2(dx,dz)*180/Math.PI);
  const hdg=String((bearing+360)%360).padStart(3,'0');
  return '帰投｜空母 '+Math.round(range)+' m / 方位 '+hdg+'°｜艦尾から方位000°で進入';
}
function hud(time){
  if(time-lastHud<.12)return;
  lastHud=time;
  const height=Math.max(0,flight.y-rideHeight(flight)-groundAt(flight.x,flight.z));
  el('speed').textContent=String(Math.round(flight.speed*1.94384)).padStart(3,'0');
  el('status').classList.toggle('missile-alert',!!battle?.incoming&&!battle.result);
  el('gear-state').textContent=flight.gear>=.985?'GEAR DOWN':flight.gear<=.015?'GEAR UP':'GEAR MOVING';
  el('altitude').textContent=String(Math.round(height*3.28084)).padStart(4,'0');
  const degree=Math.round(flight.heading*180/Math.PI);
  el('heading').textContent=String((degree%360+360)%360).padStart(3,'0');
  const text=statusText();
  if(text!==lastText){el('status').textContent=text;lastText=text;}
  updateThrottle();
  if(battle){
    el('wave').textContent=mode==='carrier'
      ?battle.enemies.filter(e=>e.hp>0).length+' / '+battle.enemies.length
      :battle.wave+' / '+battle.waves;
    el('score').textContent=String(battle.score).padStart(4,'0');
    el('shield').textContent=battle.shield+'%';
    el('ammo').textContent=battle.ammo;
    buttons.missile.classList.toggle('locked',battle.target!==null&&battle.ammo>0);
    buttons.gun.classList.toggle('assisted',battle.gunAssist&&!battle.result);
  }
  mapFrame();
}
function updateCarrierMission(){
  if(carrierLeg==='launch'&&flight.phase==='air'&&flight.y-carrierDeck.level-rideHeight(flight)>=interceptHeight){
    battle=startCombat(flight,{waves:1,initialEnemies:8,awaitMissiles:true});
    carrierLeg='intercept';
  }else if(carrierLeg==='intercept'&&battle.victory){
    battle=null;
    carrierLeg='return';
    maneuverNotice=null;
  }else return;
  syncCombatHud();resize();
}
function controls(dt){
  if(battle?.destruction){advanceCombat(battle,flight,{},dt,groundAt);return;}
  if(keys.has('KeyW'))flight.throttle=clamp(flight.throttle+dt*.67,0,1);
  if(keys.has('KeyS'))flight.throttle=clamp(flight.throttle-dt*.67,0,1);
  const pitch=clamp(Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp'))+touch.y,-1,1);
  const roll=clamp(Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'))+touch.x,-1,1);
  const braking=!battle&&(mode==='manual'||mode==='carrier')&&(keys.has('Space')||touch.brake!==null);
  const maneuver=flight.maneuver;
  advance(flight,{pitch,roll,braking,combat:!!battle},dt,groundAt,mode==='carrier'?carrierDeck:runway);
  if(flight.phase!=='air')chaseRollScreen=null;
  else if(maneuver?.chase&&chaseRollScreen!==null){
    // The lateral travel and bank use the same maneuver progress.
    const {from,to}=maneuver.chase;
    chaseRollScreen=from+(to-from)*maneuver.angle/(2*Math.PI);
  }
  if(battle){
    advanceCombat(battle,flight,{gun:keys.has('Space')||weapons.gun||weapons.gunTap,
      missile:keys.has('KeyX')||weapons.missile||weapons.missileTap},dt,groundAt);
    weapons.gunTap=false;weapons.missileTap=false;
    for(const event of battle.events){
      weaponAudio(event);
      if(event==='destroyed'){
        setCockpit(false);
        resetTouch();
        buttons.camera.disabled=true;buttons.gun.disabled=true;buttons.missile.disabled=true;throttleAvailable(false);
      }
    }
    battle.events.length=0;
  }
  if(mode==='carrier')updateCarrierMission();
}
function visual(shadow,time,dt){
  const displayed=mode==='intro'?showcase:flight;
  const {x,y,z,heading,pitch,bank,phase}=displayed;
  const terrainHeight=groundAt(x,z);
  const lift=y-terrainHeight-rideHeight(displayed);
  modelPosition.set(x,y,z);
  airframe.position.copy(modelPosition);
  airframe.rotation.set(pitch,-heading,-bank,'YXZ');
  airframe.visible=!cockpit&&!battle?.destruction;
  hardware.update(displayed,time,dt);
  shadow.position.set(x+Math.min(28,lift*.21),terrainHeight+.11,z+Math.min(24,lift*.20));
  shadow.rotation.z=heading;shadow.material.opacity=clamp(1-lift/105,0,.77);
  headingRotation.setFromAxisAngle(yAxis,-heading);
  if(mode==='intro'){
    const angle=.52+.10*Math.sin(time*.24);
    const fitDistance=5.75/(Math.tan(camera.fov*Math.PI/360)*camera.aspect);
    const distance=portraitIntro?Math.max(16,fitDistance):11.6;
    eye.set(distance*Math.sin(angle),portraitIntro?distance*.25:4,-distance*Math.cos(angle)).applyQuaternion(headingRotation).add(modelPosition);
    focus.set(portraitIntro?.9:3.25,portraitIntro?-distance*.14:.42,.19).applyQuaternion(headingRotation).add(modelPosition);
    camera.position.copy(eye);camera.up.set(0,1,0);camera.lookAt(focus);
  }else if(cockpit){
    eye.set(...cockpitEye).applyQuaternion(airframe.quaternion).add(modelPosition);
    if(phase==='ground'||phase==='landing')eye.y+=Math.sin(time*31)*Math.min(.035,flight.speed*.0007);
    camera.position.copy(eye);camera.quaternion.copy(airframe.quaternion);
  }else{
    const grounded=phase==='ground'||phase==='landing'||phase==='complete';
    const chaseX=battle&&camera.aspect<.8?1.55:grounded?2.8:4.8;
    const framingDistance=4.7/(Math.tan(camera.fov*Math.PI/360)*camera.aspect*.87);
    desired.set(chaseX,grounded?3.7:5.4,Math.max(grounded?13.5:15.6,framingDistance)).applyQuaternion(headingRotation).add(modelPosition);
    if(camera.position.distanceTo(desired)>29||battle?.destruction?.age<.08)camera.position.copy(desired);
    camera.position.lerp(desired,1-Math.exp(-5.6*dt));
    if(phase==='air'&&isPiloting()){
      // Follow across the new flight line immediately so the camera cannot swing back as it catches up.
      const rightX=Math.cos(heading),rightZ=Math.sin(heading);
      const correction=(desired.x-camera.position.x)*rightX+(desired.z-camera.position.z)*rightZ;
      camera.position.x+=rightX*correction;
      camera.position.z+=rightZ*correction;
    }
    focus.set(0,grounded?.70:1.18,grounded?-9:-10.5).applyQuaternion(headingRotation).add(modelPosition);
    camera.up.set(0,1,0);camera.lookAt(focus);
    if(chaseRollScreen!==null){
      camera.updateMatrixWorld();
      const local=chaseProjection.copy(modelPosition).applyMatrix4(camera.matrixWorldInverse);
      if(local.z<0){
        const bearing=Math.atan2(local.x,-local.z);
        const screenAngle=Math.atan(chaseRollScreen/camera.projectionMatrix.elements[0]);
        camera.rotateY(screenAngle-bearing);
      }
    }
  }
  if(renderer){
    fx.update(camera,viewHeight,displayed,battle,airframe,time,dt);
    renderWorld.update(camera,time,modelPosition,lift);renderer.render(scene,camera);
  }
  else lite.render(camera,airframe,displayed,time,mode==='carrier',terrainHeight);
  if(battle)effects.render(camera,flight,battle);
}
function updateStick(x,y,radius){
  touch.x=x;touch.y=y;
  stick.classList.toggle('active',x!==0||y!==0);
  stick.style.setProperty('--stick-x',x*radius+'px');
  stick.style.setProperty('--stick-y',y*radius+'px');
}
function steer(event){
  const rect=stick.getBoundingClientRect(), radius=rect.width*.28;
  if(radius<=0)return;
  const x=(event.clientX-rect.left-rect.width/2)/radius;
  const y=(event.clientY-rect.top-rect.height/2)/radius;
  const length=Math.hypot(x,y);
  // Small movements near the center stay neutral; the labeled rim gives full input.
  const strength=clamp((length-.09)/.91,0,1);
  updateStick(length?x/length*strength:0,length?y/length*strength:0,stick.clientWidth*.28);
}
function tapDirection(event){
  const rect=stick.getBoundingClientRect();
  const x=event.clientX-rect.left-rect.width*.5,y=event.clientY-rect.top-rect.height*.5;
  if(Math.max(Math.abs(x),Math.abs(y))<rect.width*.18)return null;
  if(Math.abs(x)>Math.abs(y))return x<0?'left':'right';
  return y>0?'loop':null;
}
function maneuverLabel(action){
  return {loop:'ループ',left:'左ロール',right:'右ロール'}[action];
}
function triggerManeuver(action){
  if(!action||flight.phase!=='air'||flight.maneuver||battle?.result)return;
  if(startManeuver(flight,action,groundAt)){
    if(action!=='loop'&&!cockpit){
      if(chaseRollScreen===null){
        camera.updateMatrixWorld();
        chaseRollScreen=clamp(chaseProjection.copy(modelPosition).project(camera).x,-.52,.52);
      }
      const side=action==='right'?1:-1;
      const from=chaseRollScreen;
      flight.maneuver.chase={from,to:clamp(from+side*.69,-.52,.52)};
    }
    maneuverNotice={text:maneuverLabel(action)+'完了',until:performance.now()+(action==='loop'?6400:2800)};
  }else{
    maneuverNotice={text:action==='loop'?'ループには速度と高度が必要です':'ロールには高度が必要です',
      until:performance.now()+1800};
  }
}
function releaseStick(event){
  if(event.pointerId!==touch.id)return;
  const press=touch.press;
  touch.id=null;touch.press=null;
  updateStick(0,0,0);
  const tap=event.type==='pointerup'&&press?.direction&&!press.dragged
    &&event.timeStamp-press.time<=240&&Math.hypot(event.clientX-press.x,event.clientY-press.y)<=12;
  const previous=touch.lastTap;
  touch.lastTap=tap?{direction:press.direction,time:event.timeStamp}:null;
  if(!tap||previous?.direction!==press.direction||event.timeStamp-previous.time>410)return;
  touch.lastTap=null;
  triggerManeuver(press.direction);
}
function buttonEvents(){
  buttons.combat.onclick=()=>begin('combat');buttons.start.onclick=()=>begin('manual');buttons.carrier.onclick=()=>begin('carrier');buttons.demo.onclick=()=>begin('demo');
  buttons.camera.onclick=()=>{if(!battle?.destruction)setCockpit(!cockpit);};buttons.reset.onclick=()=>begin(mode);buttons.home.onclick=()=>begin('intro');
  const track=power.querySelector('.power-track');
  let throttlePointer=null;
  function dragThrottle(event){
    const {left,width}=track.getBoundingClientRect();
    flight.throttle=clamp((event.clientX-left)/width,0,1);
    updateThrottle();
  }
  power.addEventListener('pointerdown',event=>{
    if(event.button!==0||power.tabIndex<0||throttlePointer!==null)return;
    event.preventDefault();
    throttlePointer=event.pointerId;
    power.setPointerCapture(event.pointerId);
    dragThrottle(event);
  });
  power.addEventListener('pointermove',event=>{
    if(power.tabIndex>=0&&event.pointerId===throttlePointer)dragThrottle(event);
  });
  power.addEventListener('lostpointercapture',event=>{
    if(event.pointerId===throttlePointer)throttlePointer=null;
  });
  power.addEventListener('keydown',event=>{
    if(power.tabIndex<0)return;
    const adjustments={ArrowLeft:-.05,ArrowDown:-.05,ArrowRight:.05,ArrowUp:.05,PageDown:-.1,PageUp:.1};
    const delta=adjustments[event.code];
    if(delta===undefined&&event.code!=='Home'&&event.code!=='End')return;
    event.preventDefault();
    event.stopPropagation();
    flight.throttle=delta!==undefined?clamp(flight.throttle+delta,0,1):Number(event.code==='End');
    updateThrottle();
  });
  window.addEventListener('keydown',event=>{
    if(mode==='intro')return;
    if(event.target instanceof HTMLButtonElement&&event.code==='Space'&&!battle)return;
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyW','KeyS','KeyX'].includes(event.code)){event.preventDefault();keys.add(event.code);}
    if(event.repeat)return;
    if(event.code==='KeyC'&&!battle?.destruction)setCockpit(!cockpit);
    if(event.code==='KeyR')begin(mode);
    if(event.code==='Escape')begin('intro');
  });
  window.addEventListener('keyup',event=>keys.delete(event.code));
  window.addEventListener('blur',()=>{keys.clear();resetTouch();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){keys.clear();resetTouch();}
  });
  for(const name of ['contextmenu','selectstart']){
    document.addEventListener(name,event=>{
      if(event.target.closest?.('#intro button,#flight :is(button,#stick,#power)'))event.preventDefault();
    });
  }
  stick.addEventListener('pointerdown',event=>{
    if(!isPiloting()||touch.id!==null||event.button!==0)return;
    event.preventDefault();
    touch.id=event.pointerId;
    touch.press={direction:tapDirection(event),x:event.clientX,y:event.clientY,time:event.timeStamp,dragged:false};
    steer(event);
    // Window listeners also cover embedded browsers where capture is unavailable.
    try{stick.setPointerCapture?.(event.pointerId);}catch(error){
      if(error.name!=='NotFoundError')throw error;
    }
  });
  window.addEventListener('pointermove',event=>{
    if(event.pointerId!==touch.id)return;
    if(Math.hypot(event.clientX-touch.press.x,event.clientY-touch.press.y)>12)touch.press.dragged=true;
    steer(event);
  });
  window.addEventListener('pointerup',releaseStick);
  window.addEventListener('pointercancel',releaseStick);
  stick.addEventListener('lostpointercapture',releaseStick);
  stick.addEventListener('dblclick',event=>{
    if(event.sourceCapabilities?.firesTouchEvents)return;
    touch.lastTap=null;
    triggerManeuver(tapDirection(event));
  });
  for(const name of ['gun','missile']){
    const button=buttons[name];
    button.onpointerdown=event=>{
      if(event.button!==0)return;
      event.preventDefault();
      weapons[name]=true;weapons[name+'Tap']=true;button.setPointerCapture(event.pointerId);
    };
    button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>{weapons[name]=false;};
    button.onclick=event=>{if(event.detail===0)weapons[name+'Tap']=true;};
  }
  buttons.brake.onpointerdown=event=>{
    if(event.button!==0||touch.brake!==null)return;
    event.preventDefault();
    touch.brake=event.pointerId;
    buttons.brake.setPointerCapture(event.pointerId);
  };
  buttons.brake.onpointerup=buttons.brake.onpointercancel=buttons.brake.onlostpointercapture=event=>{
    if(event.pointerId===touch.brake)touch.brake=null;
  };
}
async function setup(){
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{antialias:true,powerPreference:'high-performance'});
  if(context){
    renderer=new T.WebGLRenderer({canvas,context,antialias:true});
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.03;
    el('view').append(canvas);
    const [{createWorld},{createCombatFx}]=await loadScenery();
    renderWorld=createWorld(scene,renderer);
    fx=createCombatFx(scene);effects.markersOnly();
    scene.add(airframe);
  }else{
    lite=await createLite(hardware.group);
    el('view').append(lite.canvas);
    el('display-mode').textContent='LIGHT DISPLAY';
  }
  const shadow=addShadow();
  resize();window.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('resize',resize);
  buttonEvents();
  if(renderer){
    const [model,occlusion,outline]=await Promise.all([
      new GLTFLoader().loadAsync('./models/personal-jet-stl.glb'),
      loadJetOcclusion('./models/jet-surface-ao.bin'),
      fetch('./models/personal-jet-stl-lite.json').then(r=>r.ok?r.json():null).catch(()=>null)
    ]);
    const finish=jetFinishMaterial();
    finish.roughness=.44;finish.clearcoat=.26;
    model.scene.traverse(object=>{
      if(!object.isMesh)return;
      if(object.geometry.attributes.position.count!==occlusion.length)throw Error('Airframe shading does not match the model');
      object.geometry.setAttribute('jetOcclusion',new T.Uint8BufferAttribute(occlusion,1,true));
      object.material=finish;
    });
    airframe.add(model.scene);
    if(outline){
      // 影は軽い方の機体モデルで落とす。
      const shape=new T.BufferGeometry();
      shape.setAttribute('position',new T.Float32BufferAttribute(outline.p.flat(),3));shape.setIndex(outline.i.flat());
      const caster=new T.Mesh(shape,new T.MeshBasicMaterial({colorWrite:false,depthWrite:false,side:T.DoubleSide}));
      caster.castShadow=true;airframe.add(caster);
    }
  }
  let last=performance.now(), accumulator=0;
  const started=last;
  function tick(milliseconds){
    const time=milliseconds/1000, dt=clamp((milliseconds-last)/1000,0,.25);last=milliseconds;
    if(mode==='demo'){
      elapsed=Math.min(demoDuration,elapsed+dt);flight=demoFlight(elapsed);
    }else if(isPiloting()){
      accumulator+=dt;
      while(accumulator>=1/90){controls(1/90);accumulator-=1/90;}
    }
    if(mode!=='intro')hud(time);
    audioFrame();
    visual(shadow,time,dt||.016);
    if(milliseconds-started>4000)keepPace(dt*1000);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  loaded=true;buttons.combat.disabled=false;buttons.start.disabled=false;buttons.carrier.disabled=false;buttons.demo.disabled=false;el('load').textContent='';
}
setup().catch(error=>{
  console.error(error);
  el('load').textContent='ゲームを読み込めませんでした。ページを再読み込みしてください。';
});
