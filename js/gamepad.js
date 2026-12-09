(function(root){
  'use strict';

  const deadzone=.18;
  // Standard Gamepad order: south, east, west, north, then d-pad at 12–15.
  const faceActions=['jump','flight','map','waterExit'];
  const idle=Object.freeze({moveX:0,moveZ:0,lookX:0,lookY:0,moving:false,actions:Object.freeze([])});

  function stick(x,y){
    const length=Math.hypot(x,y);
    if(!Number.isFinite(length)||length<=deadzone) return [0,0];
    const gain=(Math.min(1,length)-deadzone)/((1-deadzone)*length);
    return [x*gain,y*gain];
  }

  function create(read=()=>root.navigator?.getGamepads?.()){
    let index=null, buttons=0, waitForNeutral=false, unavailable=false;
    return function update(enabled){
      if(!enabled){waitForNeutral=true;buttons=0;return idle;}
      if(unavailable) return idle;
      let pads;
      try{pads=read();}catch{unavailable=true;return idle;}
      const standard=pad=>pad?.connected&&pad.mapping==='standard'&&pad.axes.length>=4&&pad.buttons.length>=16;
      const previous=pads?.[index];
      const pad=standard(previous)?previous:Array.prototype.find.call(pads||[],standard);
      if(index!==null&&index!==pad?.index){waitForNeutral=true;buttons=0;}
      index=pad?.index??null;
      if(!pad) return idle;

      const [leftX,leftY]=stick(pad.axes[0],pad.axes[1]);
      const [lookX,lookY]=stick(pad.axes[2],pad.axes[3]);
      const pressed=i=>Number(pad.buttons[i].pressed);
      const moveX=leftX+pressed(15)-pressed(14),moveZ=leftY+pressed(13)-pressed(12);
      const moving=!!(moveX||moveZ||lookX||lookY);
      const next=pressed(0)|(pressed(1)<<1)|(pressed(2)<<2)|(pressed(3)<<3);
      if(waitForNeutral){
        waitForNeutral=moving||!!next;
        return idle;
      }
      const justPressed=next&~buttons;
      buttons=next;
      return {moveX,moveZ,lookX,lookY,moving,actions:faceActions.filter((_,i)=>justPressed&(1<<i))};
    };
  }

  const api={create,idle};
  if(typeof module==='object'&&module.exports) module.exports=api;
  else root.StudioGamepad=api;
})(globalThis);
