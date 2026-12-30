import {clamp, runway} from './physics.js';
// 島の高さ。飛行・着陸・地図の計算に使うので、見た目の変更とは分けて保つ。
const mix = (a,b,t)=>a+(b-a)*t;
export const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
export function rawHeight(x,z){
  const c=x-150-145*Math.sin(z/550);
  const land=1-(c/1090)**2-(z/1740)**2+.095*Math.sin(x/125+z/229)+.058*Math.sin(z/93-x/268)+.06*Math.cos(z/252);
  const island = Math.max(-20, 46*land-5);
  const ridge=135*Math.exp(-(((x-740)/320)**2+((z+190)/810)**2))*(.78+.18*Math.sin(z/215)+.08*Math.cos(x/82+z/114));
  const apr=1-smooth(.83,1.28,Math.max(Math.abs(x-75)/275,Math.abs(z)/795));
  return mix(island+ridge,runway.level,apr);
}
export const heightAt=(x,z)=>Math.max(0,rawHeight(x,z));
