// Shortest horizontal route around the tower's expanded footprint.
(function(root){
  'use strict';
  function around(start,end,box){
    if(!box)return [end];
    const b={minX:box.minX-5,maxX:box.maxX+5,minZ:box.minZ-5,maxZ:box.maxZ+5};
    const inside=p=>p.x>b.minX&&p.x<b.maxX&&p.z>b.minZ&&p.z<b.maxZ;
    const prefix=[];
    if(inside(start)){
      const exits=[{x:b.minX,z:start.z},{x:b.maxX,z:start.z},{x:start.x,z:b.minZ},{x:start.x,z:b.maxZ}];
      exits.sort((a,c)=>Math.hypot(a.x-start.x,a.z-start.z)-Math.hypot(c.x-start.x,c.z-start.z));
      start=exits[0];prefix.push(start);
    }
    // Endpoints on the boundary are safe; an interior destination needs its own approach.
    if(inside(end))return [end];
    const blocked=(a,c)=>{
      let lo=0,hi=1;
      for(const axis of ['x','z']){
        const min=(axis==='x'?b.minX:b.minZ)+.001,max=(axis==='x'?b.maxX:b.maxZ)-.001;
        const delta=c[axis]-a[axis];
        if(Math.abs(delta)<1e-8){if(a[axis]<=min||a[axis]>=max)return false;continue;}
        const t1=(min-a[axis])/delta,t2=(max-a[axis])/delta;
        lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));
        if(lo>=hi)return false;
      }
      return hi>0&&lo<1;
    };
    const nodes=[start,end,{x:b.minX,z:b.minZ},{x:b.minX,z:b.maxZ},{x:b.maxX,z:b.minZ},{x:b.maxX,z:b.maxZ}];
    const dist=nodes.map(()=>Infinity),prev=[],seen=new Set();dist[0]=0;
    for(let step=0;step<nodes.length;step++){
      let u=-1;for(let i=0;i<nodes.length;i++)if(!seen.has(i)&&(u<0||dist[i]<dist[u]))u=i;
      if(u===1||!Number.isFinite(dist[u]))break;seen.add(u);
      for(let v=0;v<nodes.length;v++)if(!seen.has(v)&&!blocked(nodes[u],nodes[v])){
        const cost=dist[u]+Math.hypot(nodes[u].x-nodes[v].x,nodes[u].z-nodes[v].z);
        if(cost<dist[v]){dist[v]=cost;prev[v]=u;}
      }
    }
    const path=[];for(let v=1;v!==0&&v!==undefined;v=prev[v])path.unshift(nodes[v]);
    return prefix.concat(path);
  }
  root.STUDIO_ROUTE=around;
  if(typeof module!=='undefined')module.exports=around;
})(typeof window!=='undefined'?window:globalThis);
