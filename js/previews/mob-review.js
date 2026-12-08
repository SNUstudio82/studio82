/* Optional local rehearsal controls. The exhibition itself has no test overlay. */
(function(root){
  root.StudioMobReview=function(options){
    if(new URLSearchParams(location.search).get('review')!=='mob')return null;
    const panel=document.createElement('aside');panel.id='mob-review';
    panel.style.cssText='position:fixed;top:48px;left:12px;z-index:80;max-width:290px;padding:10px;background:#fffffff0;color:#111;font:12px/1.6 sans-serif';
    panel.innerHTML='<div>mob · 반응 확인</div><div style="display:flex;gap:5px;flex-wrap:wrap"><button data-case="walk">걸어서 접근</button><button data-case="sky">비행 접근</button><button data-case="away">멀어지기</button><button data-case="manual">직접 조종</button></div><label><input type="checkbox" checked> 전체 보기</label><output style="display:block;white-space:pre-line" aria-live="off"></output>';
    document.body.append(panel);
    const output=panel.querySelector('output'),overview=panel.querySelector('input');
    let scenario=null,elapsed=0,lastUpdate=0;
    panel.addEventListener('pointerdown',e=>e.stopPropagation());
    panel.addEventListener('click',e=>{
      const name=e.target.dataset.case;if(!name)return;
      scenario=name==='manual'?null:name;elapsed=0;options.prepare();
      if(!scenario){options.manual();return;}
      step(0);
    });
    function step(dt){
      if(!scenario)return;elapsed+=dt;
      const mount=options.anchor;
      const z=scenario==='away'?mount.z+25:mount.z+Math.max(7,18-elapsed*1.8);
      options.place({x:mount.x,z,height:scenario==='sky'?5:0,mode:scenario==='sky'?'flying':'ground',moving:scenario!=='away'&&elapsed<11/1.8});
    }
    function update(now,dt){
      if(overview.checked)options.overview();
      if(now-lastUpdate<350)return;lastUpdate=now;
      const s=root.STUDIO_MOB?.stats();if(!s)return;
      const c=s.counts;
      output.textContent=`인물 ${s.population}명 · 사건 ${s.kind||'없음'} · ${s.time.toFixed(1)}초\n주목 대기 ${c.noticing} · 응시 ${c.gazing} · 모임 ${c.gathering}\n회피 ${c.avoiding} · 관망 ${c.watching} · 이탈 ${c.departing}\n누적 이탈 ${s.departures} · A ${s.groundEntries}회 / B ${s.skyEntries}회\n군집 계산 ${s.updateMilliseconds.toFixed(1)}ms · 화면 ${(1/Math.max(.001,dt)).toFixed(0)}fps · ${s.renderer}`;
    }
    return {step,update,get active(){return !!scenario;}};
  };
})(window);
