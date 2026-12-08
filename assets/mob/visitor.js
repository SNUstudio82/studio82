/* The exhibition's walking/flying 8 is one persistent, moving event. */
(function(root){
  'use strict';
  function create(world, options={}){
    const enter=options.enter??16,exit=options.exit??20,unit=options.unit??.014;
    const anchor=options.anchor??{x:0,z:0};
    let active=false,kind=null,episode=0,input=null,lastEngine=null;
    let lastKind=null,lastSwitch=-Infinity;
    const statistics={entries:0,groundEntries:0,skyEntries:0};
    function tick(actor){
      const engine=world.engine,t=engine.t;
      if(lastEngine!==engine.agents){lastEngine=engine.agents;active=false;kind=null;lastKind=null;lastSwitch=-Infinity;}
      input=actor;
      const valid=actor&&Number.isFinite(actor.x)&&Number.isFinite(actor.z)&&Number.isFinite(actor.height);
      const height=valid?Math.max(0,actor.height):0;
      const range=valid?Math.hypot(actor.x-anchor.x,actor.z-anchor.z,height*.65):Infinity;
      const visible=valid&&actor.present!==false;
      const nextActive=visible&&range<(active?exit:enter);
      const airborne=valid&&(['flying','landing'].includes(actor.mode)||(actor.mode==='falling'&&height>2));
      const nextKind=nextActive?(airborne?'B':'A'):null;
      const changed=nextActive&&(!active||nextKind!==kind);
      if(changed){
        episode++;statistics.entries++;statistics[nextKind==='A'?'groundEntries':'skyEntries']++;
        lastSwitch=t;lastKind=nextKind;
      }
      if(active&&!nextActive){
        for(const a of engine.agents)for(const q of a.attentions)if(q.source==='visitor')q.endAt=t+(q.kind==='B'?2.2:1.2);
      }
      active=nextActive;kind=nextKind;
      if(!active)return;
      const x=500+(actor.x-anchor.x)/unit,y=310+(actor.z-anchor.z)/unit;
      for(const f of world.figures){
        const a=engine.agents[f.id];
        let q=a.attentions.find(q=>q.source==='visitor'&&q.episode===episode);
        if(!q){
          // Mode changes replace only this visitor's previous event, not other A/B cues.
          a.attentions=a.attentions.filter(q=>q.source!=='visitor');
          const distance=Math.hypot(a.x-x,a.y-y)*unit;
          const lag=nextKind==='B'?.04+f.traits.response*.22+Math.min(.6,distance*.028):.18+f.traits.response*.8+Math.min(1.1,distance*.055);
          const reactAt=t+lag;
          q={id:1000000+episode,source:'visitor',episode,kind,x,y,ready:false,reactAt,
            endAt:reactAt+4,exemptUntil:kind==='A'?reactAt+10:0,
            comfort:f.traits.space+15,gazeDuration:.35+f.traits.response*.45,
            watchAfter:1.5+f.traits.response*.7,safeDistance:180+f.traits.space,
            strength:kind==='B'?1.2:1};
          a.attentions.push(q);
        }
        q.x=x;q.y=y;q.endAt=Math.max(t+1.5,q.reactAt+1.5);
      }
    }
    function snapshot(){
      const engine=world.engine,counts={noticing:0,gazing:0,gathering:0,avoiding:0,watching:0,departing:0};
      for(const a of engine.agents){
        if(a.mode==='leaving'){counts.departing++;continue;}
        const q=a.attentions.find(q=>q.source==='visitor');if(!q)continue;
        const age=engine.t-q.reactAt;
        if(!q.ready)counts.noticing++;
        else if(q.kind==='A')counts[age<q.gazeDuration?'gazing':'gathering']++;
        else counts[age<q.watchAfter||Math.hypot(a.x-q.x,a.y-q.y)<q.safeDistance?'avoiding':'watching']++;
      }
      return {active,kind,episode,elapsed:engine.t-lastSwitch,lastKind,counts,...statistics};
    }
    return {tick,snapshot,get actor(){return input;},get active(){return active;},get kind(){return kind;}};
  }
  root.MobVisitor={create};
})(typeof window!=='undefined'?window:globalThis);
