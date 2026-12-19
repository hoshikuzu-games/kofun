// ゲーム専用の短い効果音。ユーザー操作後に端末内で合成し、対戦通信とは独立させる。
(() => {
  const button = document.querySelector('[data-game-audio]');
  if (!button) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  let ctx, master, noise;
  const key = 'kofun:games:se';
  let enabled = true;
  function read() {
    try { enabled = (localStorage.getItem(key) ?? localStorage.getItem('kofun:sg:mute')) !== '1'; } catch {}
  }
  function update() {
    button.textContent = enabled ? 'SE オン' : 'SE オフ';
    button.setAttribute('aria-pressed', String(enabled));
    if (master) master.gain.value = enabled && !document.hidden ? .42 : 0;
  }
  function unlock() {
    if (!Audio || !enabled || document.hidden) return;
    try {
      if (!ctx) {
        ctx = new Audio();
        master = ctx.createGain();
        master.connect(ctx.destination);
        update();
        noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate*.18), ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
      }
      if(ctx.state!=='running') ctx.resume().catch(()=>{});
    } catch { /* 音声が使えない場合も対局は継続 */ }
  }
  function note(hz, end, seconds, level, delay=0, type='sine') {
    const start=ctx.currentTime+delay;
    const gain=ctx.createGain();
    let source;
    if(type==='noise') {
      source=ctx.createBufferSource();
      source.buffer=noise;
      const filter=ctx.createBiquadFilter();
      filter.type='bandpass'; filter.frequency.value=hz;
      source.connect(filter).connect(gain);
    } else {
      source=ctx.createOscillator();
      source.type=type;
      source.frequency.setValueAtTime(hz,start);
      source.frequency.exponentialRampToValueAtTime(end,start+seconds);
      source.connect(gain);
    }
    gain.gain.setValueAtTime(.0001,start);
    gain.gain.exponentialRampToValueAtTime(level,start+.003);
    gain.gain.exponentialRampToValueAtTime(.0001,start+seconds);
    gain.connect(master); source.start(start); source.stop(start+seconds+.004);
  }
  function sound(kind,n=1) {
    if (!enabled || !ctx || !master || !noise || document.hidden) return;
    try {
      const knock=(f,t,v)=>{
        note(f,f*.72,.061,v,t,'triangle');
        note(f*3,1,.035,v*.85,t,'noise');
      };
      switch(kind) {
        case 'select': note(610,880,.055,.13); break;
        case 'turn': note(360,720,.086,.17); break;
        case 'drop': note(310,94,.11,.24); break;
        case 'tile': knock(1280,0,.31); knock(730,.032,.18); break;
        case 'wood': knock(545,0,.31); break;
        case 'stone': knock(965,0,.23); break;
        case 'cup': [0,.046,.093].forEach((t,i)=>knock(760+i*158,t,.15)); break;
        case 'roll':
          [0,.084,.16,.24,.37,.445,.57,.63,.76].forEach((t,i)=>knock(430+Math.random()*550,t,(1-i*.075)*.25));
          break;
        case 'chain': {
          const f=370*Math.pow(2,Math.min(n-1,10)/6);
          [1,1.25,1.5].forEach((r,i)=>note(f*r*.8,f*r,.15,.2,.052*i));
          break;
        }
        case 'call': note(520,760,.13,.18); note(830,830,.22,.19,.08); break;
        case 'fail': note(295,146,.29,.22); break;
        case 'finish': [523,659,784,1047].forEach((f,i)=>note(f,f,.33,.17,i*.09)); break;
      }
    } catch { /* 描画と入力を優先 */ }
  }
  read(); update();
  button.hidden = !Audio;
  for (const event of ['pointerdown','touchend','keydown','click']) document.addEventListener(event,unlock,true);
  button.addEventListener('click',()=>{
    enabled=!enabled;
    try { localStorage.setItem(key,enabled?'0':'1'); } catch {}
    update(); unlock(); sound('turn');
  });
  document.addEventListener('visibilitychange',update);
  window.addEventListener('pageshow',()=>{read();update();});
  window.addEventListener('storage',e=>{if(e.key===key){read();update();}});
  document.addEventListener('click',e=>{
    if(e.target.closest('.hall a,.hall button,.arena form button,.arena [data-view],.arena [data-start],.arena [data-next],.arena [data-cat]')) sound('select');
  },true);
  window.kofunSE = {play:sound,get enabled(){return enabled;},get output(){return master;}};
})();
