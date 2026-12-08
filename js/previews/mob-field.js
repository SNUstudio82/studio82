/* mob: actual bodies on the exhibition ground, animated in one instanced draw. */
(function(root){
  'use strict';
  const UNIT=.014, BODY=UNIT/.035, FIXED=1/60;
  function create(opts){
    const T=opts.T,work=opts.work,anchor={x:work.x,z:work.z};
    const world=root.IndividualCrowd.create(work.population||500,73),engine=world.engine;
    engine.setMotionScale(work.motionScale??1);
    const visitor=root.MobVisitor.create(world,{anchor,unit:UNIT,enter:16,exit:20});
    const group=new T.Group();group.name='mob-field';group.userData.height=2.2;
    const source=root.INDIVIDUAL_ASSETS.light;
    const asset=root.IndividualCrowd.meshSource(source);
    const normal=new T.Vector3(0,1,0),lastSafe=[];
    let accumulator=0,near=true,frameCount=0,updateMilliseconds=0,actor=null;
    const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
    const gpu=opts.renderer.capabilities.vertexTextures!==false;
    let mesh,geometry,material,framesTexture=null,attributes={},cpuPositions=null;
    const drawCount=world.figures.length;
    function decode(s){const bytes=Uint8Array.from(atob(s),c=>c.charCodeAt(0));return new Float32Array(bytes.buffer);}
    const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
    if(gpu){
      const clips=[...source.clips.idle,...source.clips.walk,...source.clips.run];
      const textureData=new Float32Array(asset.count*clips.length*4);
      clips.forEach((encoded,f)=>{
        const frame=decode(encoded);for(let i=0;i<asset.count;i++){
          const j=(f*asset.count+i)*4;textureData[j]=frame[i*6];textureData[j+1]=frame[i*6+1];textureData[j+2]=frame[i*6+2];textureData[j+3]=1;
        }
      });
      framesTexture=new T.DataTexture(textureData,asset.count,clips.length,T.RGBAFormat,T.FloatType);
      framesTexture.minFilter=framesTexture.magFilter=T.NearestFilter;framesTexture.generateMipmaps=false;framesTexture.needsUpdate=true;
      geometry=new T.InstancedBufferGeometry();geometry.instanceCount=drawCount;
      geometry.setIndex(new T.BufferAttribute(asset.indices,1));
      const positions=new Float32Array(asset.count*3),lookup=new Float32Array(asset.count),weights=new Float32Array(asset.count*3);
      for(let i=0;i<asset.count;i++){
        const x=asset.neutral[i*6],z=asset.neutral[i*6+2];
        positions.set(asset.neutral.slice(i*6,i*6+3),i*3);lookup[i]=(i+.5)/asset.count;
        weights[i*3]=smooth(.215,.345,Math.abs(x))*smooth(.43,.65,z)*(1-smooth(1.17,1.30,z));
        weights[i*3+1]=smooth(1.17,1.30,z);weights[i*3+2]=Math.sign(x);
      }
      geometry.setAttribute('position',new T.BufferAttribute(positions,3));
      geometry.setAttribute('lookup',new T.BufferAttribute(lookup,1));
      geometry.setAttribute('bodyWeights',new T.BufferAttribute(weights,3));
      for(const [name,size] of [['origin',3],['attitude',4],['groundSlope',2],['proportionA',4],['proportionB',3]]){
        const attribute=new T.InstancedBufferAttribute(new Float32Array(drawCount*size),size);
        attribute.setUsage(name.startsWith('proportion')?T.StaticDrawUsage:T.DynamicDrawUsage);
        attributes[name]=attribute;geometry.setAttribute(name,attribute);
      }
      for(const f of world.figures){
        const t=f.traits;
        attributes.proportionA.setXYZW(f.id,t.scale,t.width,t.legs,t.torso);
        attributes.proportionB.setXYZ(f.id,t.arms,t.head,0);
      }
      material=new T.ShaderMaterial({
        uniforms:{frames:{value:framesTexture},frameRows:{value:clips.length},bodyScale:{value:BODY},
          fogColor:{value:opts.scene.fog.color},fogDensity:{value:opts.scene.fog.density}},
        vertexShader:`
          uniform sampler2D frames;uniform float frameRows,bodyScale;
          attribute float lookup;attribute vec3 bodyWeights,origin,proportionB;
          attribute vec4 attitude,proportionA;attribute vec2 groundSlope;
          varying float fogDepth;
          vec3 frameAt(float row){return texture2D(frames,vec2(lookup,(row+.5)/frameRows)).xyz;}
          vec3 cycleAt(float start,float count,float phase){float x=fract(phase)*count;float i=floor(x);return mix(frameAt(start+i),frameAt(start+mod(i+1.,count)),fract(x));}
          float heightAt(float z,float legs,float torso){return z*legs+max(0.,z-.70)*(torso-legs)+max(0.,z-1.18)*(1.-torso);}
          void main(){
            float phase=attitude.x,run=attitude.y,moving=attitude.z,angle=attitude.w;
            vec3 p=mix(frameAt(0.),mix(cycleAt(1.,36.,phase),cycleAt(37.,12.,phase),run),moving);
            float scale=proportionA.x,width=proportionA.y,legs=proportionA.z,torso=proportionA.w;
            float arms=proportionB.x,head=proportionB.y,arm=bodyWeights.x,hw=bodyWeights.y;
            float breadth=mix(width,.75+width*.25,hw);
            p.x*=breadth;p.y*=sqrt(breadth);p.z=heightAt(p.z,legs,torso);
            float change=(arms-1.)*arm;
            p.x+=(p.x-bodyWeights.z*.15*width)*change;p.y*=1.+change;
            p.z+=(p.z-heightAt(1.10,legs,torso))*change;
            float hc=(head-1.)*hw;p.xy*=1.+hc;p.z+=(p.z-heightAt(1.33,legs,torso))*hc;
            if(arm>.01&&p.z<.08)p.z=.08*exp((p.z-.08)/.12);
            p.z=max(0.,p.z);p*=scale*bodyScale;
            float c=cos(angle),s=sin(angle);vec2 planar=mat2(c,s,-s,c)*p.xy;
            vec3 local=origin+vec3(planar.x,p.z+dot(groundSlope,planar),planar.y);
            vec4 mvPosition=modelViewMatrix*vec4(local,1.);fogDepth=-mvPosition.z;
            gl_Position=projectionMatrix*mvPosition;
          }`,
        fragmentShader:`precision highp float;uniform vec3 fogColor;uniform float fogDensity;varying float fogDepth;
          void main(){float fog=1.-exp(-fogDensity*fogDensity*fogDepth*fogDepth);gl_FragColor=vec4(mix(vec3(.005),fogColor,fog),1.);
          #include <colorspace_fragment>
          }`,
        side:T.DoubleSide,toneMapped:false
      });
      mesh=new T.Mesh(geometry,material);
    }else{
      // A small compatibility fallback. It has the same bodies and rules, sampled at 15 fps.
      geometry=new T.BufferGeometry();cpuPositions=new Float32Array(drawCount*asset.count*3);
      const indices=new Uint32Array(drawCount*asset.indices.length);
      for(let n=0;n<drawCount;n++)for(let j=0;j<asset.indices.length;j++)indices[n*asset.indices.length+j]=n*asset.count+asset.indices[j];
      geometry.setIndex(new T.BufferAttribute(indices,1));
      geometry.setAttribute('position',new T.BufferAttribute(cpuPositions,3).setUsage(T.DynamicDrawUsage));
      material=new T.MeshBasicMaterial({color:0x111111,side:T.DoubleSide});mesh=new T.Mesh(geometry,material);
    }
    mesh.name='mob-'+drawCount+'-individual-bodies';mesh.frustumCulled=false;mesh.userData.preview=work.id;group.add(mesh);
    function terrain(id){
      const a=engine.agents[id];let x=anchor.x+(a.x-500)*UNIT,z=anchor.z+(a.y-310)*UNIT;
      let y=opts.groundAt(x,z,normal);
      const safe=Number.isFinite(y)&&!opts.waterAt?.(x,z,y);
      if(!safe){
        const back=lastSafe[id]||{x:anchor.x,z:anchor.z};
        x=back.x;z=back.z;a.x=500+(x-anchor.x)/UNIT;a.y=310+(z-anchor.z)/UNIT;
        a.vx*=.2;a.vy*=.2;a.angle=Math.atan2(anchor.z-z,anchor.x-x);
        y=opts.groundAt(x,z,normal);
      }else lastSafe[id]={x,z};
      return {x:x-anchor.x,z:z-anchor.z,y:(Number.isFinite(y)?y:work.y)-work.y+.008,
        sx:clamp(-normal.x/Math.max(.2,normal.y),-.7,.7),sz:clamp(-normal.z/Math.max(.2,normal.y),-.7,.7)};
    }
    const scratch=new Float32Array(asset.neutral.length);
    function upload(){
      for(const f of world.figures){
        const p=terrain(f.id),angle=f.angle+Math.PI/2;
        if(gpu){attributes.origin.setXYZ(f.id,p.x,p.y,p.z);attributes.attitude.setXYZW(f.id,f.phase,f.run,f.moving,angle);attributes.groundSlope.setXY(f.id,p.sx,p.sz);}
        else{
          asset.pose(f,1,scratch);const c=Math.cos(angle),s=Math.sin(angle);
          for(let i=0;i<asset.count;i++){
            const x=(c*scratch[i*6]-s*scratch[i*6+1])*BODY,z=(s*scratch[i*6]+c*scratch[i*6+1])*BODY,k=(f.id*asset.count+i)*3;
            cpuPositions[k]=p.x+x;cpuPositions[k+1]=p.y+scratch[i*6+2]*BODY+p.sx*x+p.sz*z;cpuPositions[k+2]=p.z+z;
          }
        }
      }
      if(gpu)for(const key of ['origin','attitude','groundSlope'])attributes[key].needsUpdate=true;
      else geometry.attributes.position.needsUpdate=true;
    }
    upload();let lastUpload=0;
    function update(now,dt,nextActor,hidden){
      if(hidden){accumulator=0;return;}
      actor=nextActor;
      const distance=actor?Math.hypot(actor.x-anchor.x,actor.z-anchor.z):Infinity;
      near=distance<60;
      // Keep the visible work alive when approached; distant works keep their last pose.
      if(!near){accumulator=0;visitor.tick(null);return;}
      const before=performance.now();accumulator=Math.min(accumulator+dt,4*FIXED);
      while(accumulator>=FIXED){visitor.tick(actor);world.step();accumulator-=FIXED;}
      if(gpu||now-lastUpload>1000/15){upload();lastUpload=now;}
      updateMilliseconds+=(performance.now()-before-updateMilliseconds)*.05;frameCount++;
    }
    const api={group,world,visitor,anchor,unit:UNIT,update,
      stats(){return {...visitor.snapshot(),population:drawCount,departures:engine.departures,time:engine.t,
        renderer:gpu?'instanced':'cpu',motionScale:engine.motionScale,updateMilliseconds,frames:frameCount,near,
        minDistance:actor?Math.min(...engine.agents.map(a=>Math.hypot(anchor.x+(a.x-500)*UNIT-actor.x,anchor.z+(a.y-310)*UNIT-actor.z))):null};},
      dispose(){geometry.dispose();material.dispose();framesTexture?.dispose();group.remove(mesh);}
    };
    root.STUDIO_MOB=api;return api;
  }
  root.StudioPreview=root.StudioPreview||{};root.StudioPreview.createMobField=create;
})(window);
