window.createIndividualRelationEngine=function(options={}){const defaults={population:24,zoom:1,receivers:30,doubtShare:45,followStrength:1,direction:0};const enabled=['bond','company','exit','explore','influence','doubt','remote','size'];const controls={};for(const [k,v] of Object.entries(defaults))controls[k]={value:String(v),checked:false};for(const k of enabled)controls[k]={checked:true,value:'1'};for(const k of ['guidance','mouse','dots','trails','links','followCamera'])controls[k]={checked:false,value:'0'};const draw=()=>{};

'use strict';
const $=id=>controls[id]||(controls[id]={value:'0',checked:false,style:{},setAttribute(){}}),TAU=Math.PI*2,DT=1/60,W=1000,H=620,RANGE=77;
const appearance={blur:.8,particle:'#000000',text:'#000000'};

let agents=[],t=0,seed=41,rngState=41,acc=0,last=null,selected=-1,paused=false,departures=0;
let signals=[],signalMode="inspect",signalSequence=0;
let cameraX=0,cameraY=0,cueAt=0;
let flow={angle:0,coherence:0,x:0,y:0};
let motionScale=1;
const isReceiver=a=>((Math.imul(a.id+1,2654435761)>>>0)/4294967296)*100<Number($("receivers").value);
function directionCue(){cueAt=t;draw()}
function view(){const z=Number($("zoom").value);return {z,left:cameraX+W/2-W/(2*z),top:cameraY+H/2-H/(2*z)}}
function centerCamera(){cameraX=agents.reduce((s,a)=>s+a.x,0)/agents.length-W/2;cameraY=agents.reduce((s,a)=>s+a.y,0)/agents.length-H/2;}
const pointer={x:0,y:0,active:false,movedAt:-100};
let stepFlags=null;const on=id=>stepFlags?stepFlags[id]:$(id).checked,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function rand(){rngState=(Math.imul(rngState,1664525)+1013904223)>>>0;return rngState/4294967296}
function reset(){cameraX=0;cameraY=0;cueAt=0;rngState=seed;t=0;acc=0;departures=0;selected=-1;pointer.active=false;signals=[];signalSequence=0;const raw=Number($('population').value),n=Number.isFinite(raw)?clamp(Math.round(raw),3,1500):1500;$('population').value=String(n);$('preset').value=[3,5,10,24,48,80,100,200,300,500,1000,1500].includes(n)?String(n):'custom';agents=Array.from({length:n},(_,id)=>{let clusters=Math.min(6,Math.max(1,Math.ceil(n/8))),cluster=id%clusters,cx=clusters===1?500:180+(cluster%3)*310,cy=clusters===1?310:175+Math.floor(cluster/3)*270,a=rand()*TAU,d=15+rand()*Math.min(115,60+n*.25);const cols=Math.ceil(Math.sqrt(n*W/H)),rows=Math.ceil(n/cols);return {pace:.55+1.05*((Math.imul(id+1,2246822519)^Math.imul(seed,3266489917))>>>0)/4294967296,turnRate:0,influence:0,influenceTime:0,influencePattern:null,attentions:[],signalReady:false,exemptUntil:0,spaceOpen:false,spaceAngle:0,spaceBoost:1,patience:1+rand()*4,id,x:n>500?25+(id%cols+.2+rand()*.6)*(W-50)/cols:cx+Math.cos(a)*d,y:n>500?25+(Math.floor(id/cols)+.2+rand()*.6)*(H-50)/rows:cy+Math.sin(a)*d,vx:0,vy:0,r:7,angle:rand()*TAU,phase:rand()*TAU,mode:'social',age:0,tenure:0,count:1,partner:-1,pulse:'waiting',pulseAge:0,nearTime:0,crowded:0,path:[],visualSpeed:0,leaveGroup:[],heading:0}});initializeIntent();for(let k=0;k<8;k++)collide();draw()}
// Uniform spatial bins avoid all-pairs searches at 1,500 agents.
function startDoubt(a){a.doubting=true;a.doubtUntil=t+4+rand()*6;const base=flow.coherence>.2?flow.angle:a.angle;a.doubtAngle=base+(rand()<.5?-1:1)*(70+rand()*85)*Math.PI/180;a.remoteUntil=0;}
function initializeIntent(){flow={angle:0,coherence:0,x:0,y:0};for(const a of agents){a.doubting=false;a.doubtMix=0;a.doubtUntil=0;a.doubtAngle=a.angle;a.remoteUntil=0;a.remoteAngle=a.angle;a.nextRemote=t+3+rand()*20;}const shuffled=agents.slice();for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}if($('doubt').checked)for(const a of shuffled.slice(0,Math.round(agents.length*Number($('doubtShare').value)/100)))startDoubt(a);}
function updateIntent(snapshot,near){let x=0,y=0,n=0,cx=0,cy=0;for(let i=0;i<agents.length;i++){const a=agents[i],v=snapshot[i],speed=Math.hypot(v.vx,v.vy);cx+=a.x;cy+=a.y;if(speed>1){x+=v.vx/speed;y+=v.vy/speed;n++;}}flow={angle:Math.atan2(y,x),coherence:n?Math.hypot(x,y)/n:0,x:cx/agents.length,y:cy/agents.length};
 const target=$('doubt').checked?Math.round(agents.length*Number($('doubtShare').value)/100):0;let current=agents.filter(a=>a.doubting).length;
 for(const a of agents){if(current<=target)break;if(a.doubting){a.doubting=false;current--;}}
 while(current<target){const pool=agents.filter(a=>!a.doubting),a=pool[Math.floor(rand()*pool.length)];startDoubt(a);current++;}
 const expired=agents.filter(a=>a.doubting&&t>=a.doubtUntil);for(const a of expired){const pool=agents.filter(b=>!b.doubting&&b!==a);if(pool.length){a.doubting=false;startDoubt(pool[Math.floor(rand()*pool.length)]);}else a.doubtUntil=t+5;}
 for(const a of agents){a.doubtMix+=((a.doubting?1:0)-a.doubtMix)*DT/1.8;if(!$('remote').checked)a.remoteUntil=0;
 if(t>=a.nextRemote){a.nextRemote=t+12+rand()*16;const far=Math.hypot(a.x-flow.x,a.y-flow.y)>220||near[a.id].length<3;if($('remote').checked&&!a.doubting&&a.mode==='social'&&far&&flow.coherence>.2&&rand()<.35){a.remoteAngle=flow.angle;a.remoteUntil=t+2+rand()*3;}}
 }}
function spatialPairs(radius,visit){const bins=new Map();for(const a of agents){const x=Math.floor(a.x/radius),y=Math.floor(a.y/radius);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const bucket=bins.get((x+dx)+','+(y+dy));if(bucket)for(const b of bucket)visit(b,a)}const key=x+','+y;let bucket=bins.get(key);if(!bucket){bucket=[];bins.set(key,bucket)}bucket.push(a)}}
function collide(){const span=Math.max(34,...agents.map(a=>a.r*2+1));spatialPairs(span,(a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,limit=a.r+b.r+1,d2=dx*dx+dy*dy;if(d2>=limit*limit)return;const d=Math.sqrt(d2),over=Math.min(.8,(limit-d)*.4),nx=d>.0001?dx/d:1,ny=d>.0001?dy/d:0;const ma=a.externalHold?0:1/(1+Math.max(0,a.r-7)*.2),mb=b.externalHold?0:1/(1+Math.max(0,b.r-7)*.2),sum=ma+mb;if(!sum)return;const wa=ma/sum,wb=mb/sum;a.x-=nx*over*wa;a.y-=ny*over*wa;b.x+=nx*over*wb;b.y+=ny*over*wb;const v=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(v<0){a.vx+=v*nx*wa;a.vy+=v*ny*wa;b.vx-=v*nx*wb;b.vy-=v*ny*wb}});} 
function findOpenSpace(a,neighbors){
 const crowded=neighbors.reduce((sum,b)=>sum+((b.x-a.x)**2+(b.y-a.y)**2<32*32?1:0),0);
 let best=null;
 for(let i=0;i<8;i++){const angle=a.angle+i*TAU/8,x=a.x+Math.cos(angle)*42,y=a.y+Math.sin(angle)*42;
 let occupancy=0;for(const b of neighbors){const d2=(b.x-x)**2+(b.y-y)**2;if(d2<26*26)occupancy+=1-d2/(26*26)}
 const score=occupancy+.12*(1-Math.cos(angle-a.angle));if(!best||score<best.score)best={angle,score,occupancy};
 }
 return {angle:best?best.angle:a.angle,open:!!best&&best.occupancy<.7&&(crowded===0||best.occupancy<crowded*.65)};
}
function emitSignal(kind,x,y,strength=1,options={}){strength=clamp(Number.isFinite(strength)?strength:1,.35,2.4);if(!Number.isFinite(x)||!Number.isFinite(y))return;signalSequence++;const signal={id:signalSequence,kind,x,y,born:t,strength};signals.push(signal);pointer.active=false;
 for(const a of agents){if(Math.hypot(a.x-x,a.y-y)<=220){const jitter=(((a.id+1)*2654435761+signalSequence*1013904223)>>>0)/4294967296,delay=options.source==='microphone'?(kind==='B'?.03+jitter*.17:.12+jitter*.5):.3+jitter*1.7;a.attentions.push({id:signal.id,kind,x,y,strength,ready:false,reactAt:t+delay,endAt:t+delay+(kind==='A'?10:6)})}}}
function clearSignal(){signals=[];for(const a of agents){a.attentions=[];a.signalReady=false;a.exemptUntil=0}}
function chooseSignal(kind){signalMode=kind;for(const [id,value] of [['signalInspect','inspect'],['signalA','A'],['signalB','B']])$(id).setAttribute('aria-pressed',String(kind===value));$('signalHint').textContent=kind==='inspect'?'관찰 · 개체를 눌러 상태 확인':kind+' 선택 · 화면을 눌러 신호를 추가하세요'}
function detectInfluence(neighbors){
 const bins=Array.from({length:24},()=>({n:0,x:0,y:0}));let left=0,right=0,leftSum=0,rightSum=0;
 for(const b of neighbors){const speed=Math.hypot(b.vx,b.vy);if(speed<1)continue;const index=Math.floor(((Math.atan2(b.vy,b.vx)+TAU)%TAU)/TAU*24),bin=bins[index];bin.n++;bin.x+=b.vx;bin.y+=b.vy;
 if(b.turnRate>.08){left++;leftSum+=b.turnRate}else if(b.turnRate<-.08){right++;rightSum+=b.turnRate}}
 let best={n:0,x:0,y:0};for(let i=0;i<24;i++){const group={n:0,x:0,y:0};for(let j=0;j<3;j++){const b=bins[(i+j)%24];group.n+=b.n;group.x+=b.x;group.y+=b.y}if(group.n>best.n)best=group}
 const direction=best.n>=3,rotation=Math.max(left,right)>=3;return direction||rotation?{direction,vx:direction?best.x/best.n:0,vy:direction?best.y/best.n:0,turn:rotation?clamp(left>=right?leftSum/left:rightSum/right,-.65,.65):0,count:Math.max(direction?best.n:0,rotation?Math.max(left,right):0)}:null;
}
function updateInfluence(a,pattern){a.influenceTime=pattern?a.influenceTime+DT:0;const goal=pattern&&a.influenceTime>.6?1:0;a.influence+=(goal-a.influence)*DT/(goal?3:2);if(a.influence<.0001)a.influence=0}
function step(){stepFlags=Object.fromEntries(['influence','explore','mouse','dots','bond','size','company','exit','trails','links'].map(id=>[id,$(id).checked]));t+=DT;signals=signals.filter(q=>t-q.born<12);for(const a of agents){a.attentions=a.attentions.filter(q=>t<q.endAt);for(const q of a.attentions){if(!q.ready&&t>=q.reactAt){q.ready=true;a.mode='social';a.age=0;a.crowded=0;if(q.kind==='A')a.exemptUntil=Math.max(a.exemptUntil,q.exemptUntil??q.endAt);if(a.partner>=0){agents[a.partner].partner=-1;a.partner=-1}}}a.signalReady=a.attentions.some(q=>q.ready)}const behaviorSnapshot=agents.map(a=>({vx:a.vx,vy:a.vy,turnRate:a.turnRate}));const previousPositions=agents.map(a=>({x:a.x,y:a.y}));const near=agents.map(()=>[]);spatialPairs(RANGE,(a,b)=>{const dx=a.x-b.x,dy=a.y-b.y;if(dx*dx+dy*dy<RANGE*RANGE){near[a.id].push(b);near[b.id].push(a)}});
 updateIntent(behaviorSnapshot,near);
 for(const a of agents){if(!on('influence')||a.mode!=='social'){a.influencePattern=null;updateInfluence(a,null)}else{if((Math.round(t/DT)+a.id)%12===0){const next=detectInfluence(near[a.id].map(b=>behaviorSnapshot[b.id])),old=a.influencePattern;
 if(next&&old&&((next.direction&&old.direction&&(next.vx*old.vx+next.vy*old.vy)<.7*Math.hypot(next.vx,next.vy)*Math.hypot(old.vx,old.vy))||next.turn*old.turn<0))a.influenceTime=0;a.influencePattern=next}updateInfluence(a,a.influencePattern)}}
 const sensing=on('mouse')&&pointer.active&&t-pointer.movedAt<.8;
 for(const a of agents){a.mouseDistance=sensing?Math.hypot(a.x-pointer.x,a.y-pointer.y):Infinity;a.mouseNear=a.mouseDistance<RANGE}
 for(const a of agents){a.age+=DT;a.count=near[a.id].length+1+(a.mouseNear?1:0);if(a.mode==='social'){if(near[a.id].some(b=>b.mode==='social'))a.tenure+=DT;else a.tenure=0}a.crowded=a.mode==='social'&&a.count>=5?a.crowded+DT:0;
 if(a.partner>=0&&(!on('bond')||a.mode!=='social'||agents[a.partner].mode!=='social'||Math.hypot(a.x-agents[a.partner].x,a.y-agents[a.partner].y)>180)){agents[a.partner].partner=-1;a.partner=-1}}
 if(on('bond'))for(const a of agents){if(a.mode!=='social'||a.partner>=0)continue;const b=near[a.id].filter(b=>b.mode==='social'&&b.partner<0).sort((b,c)=>Math.hypot(b.x-a.x,b.y-a.y)-Math.hypot(c.x-a.x,c.y-a.y)||b.id-c.id)[0];if(b){a.partner=b.id;b.partner=a.id}}
 // Local gatherings serialize departures; a long connected crowd is not one gathering.
 if(on('exit')){const locked=new Set();for(const a of agents)if(a.mode==='leaving')for(const id of a.leaveGroup)locked.add(id);
 const candidates=agents.filter(a=>a.mode==='social'&&t>=a.exemptUntil&&!a.attentions.some(q=>q.ready&&q.kind==='B')&&a.crowded>=a.patience&&near[a.id].filter(b=>b.mode==='social').length>=4).sort((a,b)=>b.tenure-a.tenure||a.id-b.id);
 for(const a of candidates){const local=[a,...near[a.id].filter(b=>b.mode==='social')];if(local.some(b=>locked.has(b.id)))continue;
 if(local.some(b=>b.tenure>a.tenure||(b.tenure===a.tenure&&b.id<a.id)))continue;
 const others=local.filter(b=>b!==a),cx=others.reduce((sum,b)=>sum+b.x,0)/others.length,cy=others.reduce((sum,b)=>sum+b.y,0)/others.length;
 const heading=Math.hypot(a.vx,a.vy)>1?Math.atan2(a.vy,a.vx):a.angle,side=(a.x-cx)*-Math.sin(heading)+(a.y-cy)*Math.cos(heading),sign=Math.abs(side)>.1?Math.sign(side):(a.id%2?1:-1);
 a.mode='leaving';a.age=0;a.heading=heading+sign*Math.PI*.36;a.leaveGroup=local.map(b=>b.id);a.exitX=a.x;a.exitY=a.y;for(const b of local)locked.add(b.id);departures++;if(a.partner>=0){agents[a.partner].partner=-1;a.partner=-1}
 }}
 for(const a of agents){a.pulseAge+=DT;const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
 if(!on('size')){a.r+=((a.baseRadius||7)-a.r)*DT*5;a.pulse='waiting';a.nearTime=0}
 else {a.nearTime=a.mode==='social'&&near[a.id].filter(b=>Math.hypot(b.x-a.x,b.y-a.y)<40).length>=2?a.nearTime+DT:0;
 if(a.pulse==='waiting'&&a.nearTime>a.patience){a.pulse='grow';a.pulseAge=0}
 if(a.pulse==='grow'){a.r=7+11*ease(a.pulseAge/(2.8+a.patience*.25));if(a.pulseAge>=2.8+a.patience*.25){a.pulse='shrink';a.pulseAge=0}}
 else if(a.pulse==='shrink'){a.r=18-12*ease(a.pulseAge/3);if(a.pulseAge>=3){a.pulse='rest';a.pulseAge=0}}
 else if(a.pulse==='rest'){a.r=6;if(a.pulseAge>a.patience){a.pulse='recover';a.pulseAge=0}}
 else if(a.pulse==='recover'){a.r=6+ease(a.pulseAge/1.8);if(a.pulseAge>=1.8){a.pulse='waiting';a.nearTime=0}}}
 if(on('explore')&&a.mode==='social'&&!a.attentions.length){if((Math.round(t/DT)+a.id)%30===0){const found=findOpenSpace(a,near[a.id]);a.spaceOpen=found.open;a.spaceAngle=found.angle}}else a.spaceOpen=false;
 a.spaceBoost+=((a.spaceOpen?1.4:1)-a.spaceBoost)*DT*2;
 if(a.spaceOpen){const turn=Math.atan2(Math.sin(a.spaceAngle-a.angle),Math.cos(a.spaceAngle-a.angle));a.angle+=turn*DT*1.2*(1-a.doubtMix)}
 if(a.externalHold){a.vx=0;a.vy=0;continue;}
 let fx=0,fy=0;
 if(a.mode==='leaving'){const ramp=clamp(a.age/3,0,1);fx=Math.cos(a.heading)*26*a.pace*ramp;fy=Math.sin(a.heading)*26*a.pace*ramp;const group=a.leaveGroup.filter(id=>id!==a.id).map(id=>agents[id]),cx=group.reduce((sum,b)=>sum+b.x,0)/Math.max(1,group.length),cy=group.reduce((sum,b)=>sum+b.y,0)/Math.max(1,group.length);if(a.age>3&&Math.hypot(a.x-cx,a.y-cy)>85||a.age>18){a.mode='rest';a.age=0;a.tenure=0}}
 else if(a.mode==='rest'){if(a.age>3.5){a.mode='social';a.age=0;a.tenure=0;a.angle=a.heading}}
 else {
 // Cues steer only the individual's heading; relational forces remain intact.
 if(on('influence')&&a.influencePattern?.direction){const p=a.influencePattern,mix=a.influence*Number($('followStrength').value)*(1-a.doubtMix),turn=Math.atan2(Math.sin(Math.atan2(p.vy,p.vx)-a.angle),Math.cos(Math.atan2(p.vy,p.vx)-a.angle));a.angle+=turn*mix*DT;}
 if($('guidance').checked&&isReceiver(a)&&t-cueAt<8){const delay=.3+1.7*((Math.imul(a.id+7,1013904223)>>>0)/4294967296),ramp=clamp((t-cueAt-delay)/2.5,0,1),angle=Number($('direction').value)*Math.PI/180,turn=Math.atan2(Math.sin(angle-a.angle),Math.cos(angle-a.angle));a.angle+=turn*ramp*DT*1.4*(1-a.doubtMix)*clamp((8-(t-cueAt))/2,0,1);}
 if(a.remoteUntil>t){const turn=Math.atan2(Math.sin(a.remoteAngle-a.angle),Math.cos(a.remoteAngle-a.angle));a.angle+=turn*DT*.65*(1-a.doubtMix);}
 if(a.doubtMix>.001){const turn=Math.atan2(Math.sin(a.doubtAngle-a.angle),Math.cos(a.doubtAngle-a.angle));a.angle+=turn*DT*1.2*a.doubtMix;}
 a.angle+=Math.sin(t*.28+a.phase)*DT*.25;if(on('influence')&&a.influencePattern)a.angle+=a.influencePattern.turn*a.influence*DT*.45*(1-a.doubtMix);let heading=a.angle;if(a.partner>=0){const b=agents[a.partner];heading=Math.atan2(Math.sin(a.angle)+Math.sin(b.angle)*(1-a.doubtMix),Math.cos(a.angle)+Math.cos(b.angle)*(1-a.doubtMix))}if(a.spaceOpen){const turn=Math.atan2(Math.sin(a.spaceAngle-heading),Math.cos(a.spaceAngle-heading));heading+=turn*.6*(1-a.doubtMix)}fx=Math.cos(heading)*25*a.pace*a.spaceBoost;fy=Math.sin(heading)*25*a.pace*a.spaceBoost;
 const desired=on('company')&&a.count>=3?52:27;
 for(const b of near[a.id]){const dx=b.x-a.x,dy=b.y-a.y,d=Math.max(1,Math.hypot(dx,dy));const f=(d-desired)*(d<desired?1.25:b.mode==='social'?.13:0);fx+=dx/d*f;fy+=dy/d*f}
 if(a.mouseNear){const dx=pointer.x-a.x,dy=pointer.y-a.y,d=Math.max(1,a.mouseDistance),weight=clamp((RANGE-d)/18,0,1)*clamp((.8-(t-pointer.movedAt))/.35,0,1),f=(d-desired)*(d<desired?1.5:.32)*weight;fx+=dx/d*f;fy+=dy/d*f}
 if(a.partner>=0){const b=agents[a.partner],dx=b.x-a.x,dy=b.y-a.y,d=Math.max(1,Math.hypot(dx,dy)),f=(d-desired)*.85;fx+=dx/d*f;fy+=dy/d*f;if(d>65&&(a.vx*dx+a.vy*dy)<0){fx-=Math.cos(heading)*15;fy-=Math.sin(heading)*15}}}
 // A gathering gets ten seconds of grace; afterwards its oldest member may leave.
 // A continuing visitor must not silently disable the original departure rule.
 const relevant=a.attentions.filter(q=>a.mode!=='leaving'||q.kind==='B');
 if(relevant.length){
  const active=relevant.filter(q=>q.ready);
  if(!active.length){fx*=.45;fy*=.45}
  else{
   let sx=0,sy=0,blend=0;
   for(const q of active){
    const dx=q.x-a.x,dy=q.y-a.y,d=Math.max(1,Math.hypot(dx,dy)),age=t-q.reactAt;
    let ramp=clamp(age/(q.kind==='A'?1.8:.7),0,1),drive=q.kind==='A'?clamp((d-24)*.18,0,14):-48*clamp(d/8,.2,1);
    let weight=(q.kind==='A'?.85:.9)*ramp;
    if(q.source==='visitor'){
     if(q.kind==='A'){
      const hold=q.gazeDuration??.55,comfort=Math.max(q.comfort??35,a.r+22);
      ramp=clamp((age-hold)/1.6,0,1);
      drive=clamp((d-comfort)*.22,-10,40)*(.8+.2*Math.sqrt(a.pace));
      weight=age<hold?1:.92;
     }else{
      const watchAfter=q.watchAfter??2.1,safe=q.safeDistance??180;
      ramp=clamp(age/.24,0,1);
      drive=age<watchAfter?-90:-clamp((safe-d)*.85,0,90);
      weight=age<watchAfter?.94:1;
     }
    }
    sx+=dx/d*drive*ramp*(q.strength??1);sy+=dy/d*drive*ramp*(q.strength??1);blend=Math.max(blend,weight);
   }
   fx=fx*(1-blend)+sx/active.length;fy=fy*(1-blend)+sy/active.length;
  }
 }

 if(a.relativeForce){fx+=a.relativeForce.x;fy+=a.relativeForce.y;}
 const forceSize=Math.hypot(fx,fy);const eventGain=Math.max(1,...a.attentions.filter(q=>q.ready).map(q=>q.strength??1));const forceLimit=(a.attentions.some(q=>q.ready&&q.kind==='B')?100:42*Math.max(1,a.pace)*a.spaceBoost)*eventGain;if(forceSize>forceLimit){fx*=forceLimit/forceSize;fy*=forceLimit/forceSize}
 // Speed up locomotion, keeping reaction delays and social timers in real seconds.
 a.vx+=(fx*motionScale-a.vx*2.7)*DT;a.vy+=(fy*motionScale-a.vy*2.7)*DT;const v=Math.hypot(a.vx,a.vy),speedLimit=24*a.pace*a.spaceBoost*eventGain*motionScale;if(v>speedLimit){a.vx*=speedLimit/v;a.vy*=speedLimit/v}a.x+=a.vx*DT;a.y+=a.vy*DT;
 }
 collide();for(const a of agents){const prior=behaviorSnapshot[a.id],oldSpeed=Math.hypot(prior.vx,prior.vy),newSpeed=Math.hypot(a.vx,a.vy),angleChange=Math.atan2(prior.vx*a.vy-prior.vy*a.vx,prior.vx*a.vx+prior.vy*a.vy),measured=oldSpeed>1&&newSpeed>1?clamp(angleChange/DT,-.65,.65):0;a.turnRate+=(measured-a.turnRate)*DT*2;const prev=previousPositions[a.id],speed=Math.hypot(a.x-prev.x,a.y-prev.y)/DT;a.visualSpeed+=(speed-a.visualSpeed)*.2;a.path.push([a.x,a.y]);if(a.path.length>36)a.path.shift()}if($('followCamera').checked){const cx=agents.reduce((s,a)=>s+a.x,0)/agents.length-W/2,cy=agents.reduce((s,a)=>s+a.y,0)/agents.length-H/2;cameraX+=(cx-cameraX)*DT*2;cameraY+=(cy-cameraY)*DT*2;}stepFlags=null;
}
reset();return {step,emitSignal,clearSignal,get agents(){return agents},get t(){return t},get signals(){return signals},get departures(){return departures},get flow(){return flow},get motionScale(){return motionScale},setMotionScale(v){motionScale=Number.isFinite(v)?clamp(v,.1,3):1},setFlag(id,v){$(id).checked=v},reset(n=24,newSeed=41){$('population').value=String(n);seed=newSeed;reset()},direction(degrees){$('direction').value=String(degrees);$('guidance').checked=true;directionCue()}};};
