const fs=require('fs'),vm=require('vm'),assert=require('assert');
const dir=require('path').join(__dirname,'../assets/mob/');
const c={window:{},atob:s=>Buffer.from(s,'base64').toString('binary')};
for(const file of ['relations','individuals','visitor'])vm.runInNewContext(fs.readFileSync(dir+file+'.js','utf8'),c);
const create=c.window.IndividualCrowd.create;
function quiet(w){for(const k of ['bond','size','explore','influence','doubt','remote'])w.engine.setFlag(k,false);w.related=false;}
function fixture(n){const w=create(n,73);quiet(w);w.engine.agents.forEach((a,i)=>Object.assign(a,{x:500+(i%3)*19,y:310+Math.floor(i/3)*19,tenure:i===2?100:10-i,patience:.1,pace:.01}));return w;}
const four=fixture(4);for(let k=0;k<30;k++)four.step();assert.equal(four.engine.departures,0,'Four people must not trigger the five-person departure');
const five=fixture(5);for(let k=0;k<8;k++)five.step();const leaving=five.engine.agents.filter(a=>a.mode==='leaving');assert.equal(leaving.length,1);assert.equal(leaving[0].id,2,'The longest-staying person alone must leave');
const grace=fixture(5),vg=c.window.MobVisitor.create(grace);const actor={x:0,z:0,height:.3,mode:'ground'};
// Let this fixture notice A before its normal crowd-patience expires.
grace.engine.agents.forEach(a=>a.patience=5);
for(let k=0;k<180;k++){vg.tick(actor);grace.step();}
assert.equal(grace.engine.departures,0,'A must preserve its gathering grace period');
// Re-form the same small gathering after ten seconds without restarting its event.
for(let k=180;k<900;k++){
 grace.engine.agents.forEach((a,i)=>{if(a.mode==='social'){a.x=500+(i%3)*19;a.y=310+Math.floor(i/3)*19;}});
 vg.tick(actor);grace.step();
}
assert(grace.engine.departures>0,'A persistent A must allow departures again after its grace period');
function spacing(n){const w=create(n,99);quiet(w);w.engine.setFlag('exit',false);w.engine.agents.forEach((a,i)=>Object.assign(a,{x:i===1?540:500,y:i===2?350:310,vx:0,vy:0,pace:.001,angle:0}));w.step();return w.engine.agents[0].vx;}
assert(spacing(3)<0,'Three-person group should expand its preferred gap');
// Move the third person outside local range for the two-person case (population min is three).
const two=create(3,99);quiet(two);two.engine.setFlag('exit',false);two.engine.agents.forEach((a,i)=>Object.assign(a,{x:i===1?540:i===2?900:500,y:310,vx:0,vy:0,pace:.001,angle:0}));two.step();assert(two.engine.agents[0].vx>0,'Two people should prefer the smaller gap');
const influenced=create(4);quiet(influenced);influenced.engine.setFlag('influence',true);influenced.engine.setFlag('exit',false);
for(let k=0;k<240;k++){
 influenced.engine.agents.forEach((a,i)=>Object.assign(a,{x:500+i*15,y:310,vx:10,vy:0,angle:0}));influenced.step();
}
assert(influenced.engine.agents[0].influence>.4,'Three matching neighbours should gradually influence the fourth');
const open=create(3);quiet(open);open.engine.setFlag('explore',true);open.engine.agents.forEach((a,i)=>{a.x=100+i*450;a.y=310;});for(let k=0;k<180;k++)open.step();assert(open.engine.agents.every(a=>a.spaceBoost>1.3),'Empty space should increase pace');
const w=create(500),v=c.window.MobVisitor.create(w,{unit:.014});
const ground={x:2,z:2,height:.3,mode:'ground'},sky={...ground,height:5,mode:'flying'};
const measure=()=>w.engine.agents.map(a=>Math.hypot((a.x-500)*.014-ground.x,(a.y-310)*.014-ground.z)).sort((a,b)=>a-b)[250];
const initial=measure();for(let k=0;k<240;k++){v.tick(ground);w.step();}
assert.equal(w.engine.agents.filter(a=>a.attentions.some(q=>q.source==='visitor'&&q.ready)).length,500,'All 500 should notice the near visitor');
const delays=new Set(w.engine.agents.map(a=>a.attentions[0].reactAt.toFixed(3)));assert(delays.size>100,'Reactions must be staggered');
for(let k=240;k<600;k++){v.tick(ground);w.step();}
const gathered=measure();assert(gathered<initial,'A should gather towards the walking 8');
const beforeB=w.engine.agents.map(a=>({x:a.x,y:a.y,d:Math.hypot(a.x-(500+2/.014),a.y-(310+2/.014))}));
for(let k=0;k<150;k++){v.tick(sky);w.step();}
const away=w.engine.agents.filter((a,i)=>Math.hypot(a.x-(500+2/.014),a.y-(310+2/.014))>beforeB[i].d).length;
assert(away>400,'B should make the crowd retreat when 8 approaches in flight');
assert.equal(v.snapshot().skyEntries,1,'Hovering must not create repeated B events');
assert(w.engine.agents.every(a=>a.attentions.filter(q=>q.source==='visitor').length<=1),'A/B changes should not accumulate stale visitor cues');
v.tick({...ground,x:100});for(let k=0;k<200;k++)w.step();assert(!v.active);assert(w.engine.agents.every(a=>!a.attentions.some(q=>q.source==='visitor')),'Old focus must clear after leaving');
v.tick({...ground,mode:'jumping'});assert.equal(v.kind,'A','An ordinary ground jump is not a flight alarm');
const report={fourPeopleNoDeparture:true,fivePeopleOldestAlone:true,AGraceAndDeparture:true,twoVsThreeDistance:true,threeNeighbourInfluence:true,emptySpaceBoost:true,all500Respond:true,distinctDelays:delays.size,medianDistanceBeforeA:initial,medianDistanceAfterA:gathered,retreatedAfterB:away,onePersistentEvent:true,exitClearsEvent:true,jumpIsNotFlight:true};
console.log(report);
