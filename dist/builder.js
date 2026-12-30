// 箱や筒を色つきで積み上げ、最後に1つの形にまとめる。描画の回数を増やさずに細部を足すため。
import * as T from 'three';
import {mergeGeometries} from './vendor/BufferGeometryUtils.js';
export function builder(){
  const parts=[],m=new T.Matrix4(),q=new T.Quaternion(),e=new T.Euler();
  const api={
    add(geometry,color,x=0,y=0,z=0,rx=0,ry=0,rz=0){
      const g=geometry.index?geometry.toNonIndexed():geometry;g.deleteAttribute('uv');
      if(color!==null){
        const c=new T.Color(color),n=g.attributes.position.count,a=new Float32Array(n*3);
        for(let i=0;i<n;i++)a.set([c.r,c.g,c.b],i*3);
        g.setAttribute('color',new T.BufferAttribute(a,3));
      }
      g.applyMatrix4(m.compose(new T.Vector3(x,y,z),q.setFromEuler(e.set(rx,ry,rz)),new T.Vector3(1,1,1)));
      parts.push(g);return api;
    },
    box(x,y,z,w,h,l,color,ry=0,rx=0,rz=0){return api.add(new T.BoxGeometry(w,h,l),color,x,y,z,rx,ry,rz);},
    tube(x,y,z,r1,r2,len,color,axis='y',sides=10){
      return api.add(new T.CylinderGeometry(r1,r2,len,sides),color,x,y,z,axis==='z'?Math.PI/2:0,0,axis==='x'?Math.PI/2:0);
    },
    build(material){
      const g=mergeGeometries(parts);parts.forEach(p=>p.dispose());
      const mesh=new T.Mesh(g,material);mesh.castShadow=mesh.receiveShadow=true;return mesh;
    }
  };
  return api;
}
