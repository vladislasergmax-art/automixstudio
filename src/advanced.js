// Advanced production tools: vocal diagnostics, multitrack editor, reference analysis,
// spectrum visualizer and persistent project storage. Audio is processed locally.
const $ = id => document.getElementById(id);
const app = document.querySelector('.app');
const mixButton = $('mix');

const panel = document.createElement('section');
panel.className = 'panel advanced-panel';
panel.innerHTML = `
  <div class="section-head"><div><p class="eyebrow">07 / VOCAL DOCTOR</p><h3>Диагностика записи</h3></div><button id="doctorRun" class="small-button">Проверить</button></div>
  <div id="doctorSummary" class="hint">Проверь вокал и бит: покажу измеряемые проблемы и рекомендации.</div>
  <div class="section-head" style="margin-top:22px"><div><p class="eyebrow">08 / MULTITRACK</p><h3>Многодорожечная студия</h3></div><label class="small-button file-button">＋ Добавить дорожки<input id="multiFiles" type="file" accept="audio/*" multiple></label></div>
  <div id="multiTracks" class="multi-tracks"><p class="hint">Добавь дополнительные вокалы, даблы и адлибы. У каждой дорожки будет собственная громкость, панорама и задержка старта.</p></div>
  <div class="editor-actions"><button id="renderMulti" class="secondary" disabled>Свести дорожки в WAV</button><button id="saveProject" class="secondary">Сохранить проект</button><button id="loadProject" class="secondary">Восстановить проект</button></div>
  <div class="section-head" style="margin-top:24px"><div><p class="eyebrow">09 / SPECTRUM</p><h3>Спектроанализатор</h3></div><button id="refreshSpectrum" class="small-button">Обновить</button></div>
  <canvas id="spectrumCanvas" width="900" height="230" class="spectrum-canvas"></canvas>
  <div class="section-head" style="margin-top:24px"><div><p class="eyebrow">10 / REFERENCE MATCH</p><h3>Сравнение с референсом</h3></div><span class="pill">ANALYSIS</span></div>
  <div id="referenceMatch" class="hint">Загрузи референс выше и нажми «Анализировать» в Mix Doctor, чтобы получить сравнение.</div>
`;
mixButton.before(panel);

const style = document.createElement('style');
style.textContent = `
.file-button{position:relative;overflow:hidden;cursor:pointer}.file-button input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.multi-tracks{display:grid;gap:9px}.multi-track{display:grid;grid-template-columns:minmax(0,1fr) 1fr 1fr;gap:8px;align-items:center;padding:11px;background:#24202d;border-radius:11px}.multi-track strong{font-size:11px;overflow-wrap:anywhere}.multi-track small{display:block;color:#9b93a8;font-size:9px}.multi-track input[type=range]{min-width:0}.multi-track button{background:#392b3b;color:#f2c5d0;border:0;border-radius:7px;padding:7px}.editor-actions{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}.editor-actions .secondary{font-size:10px;padding:11px}.spectrum-canvas{display:block;width:100%;height:auto;background:#111018;border:1px solid #ffffff14;border-radius:12px}.advanced-panel .hint{line-height:1.6}@media(max-width:520px){.multi-track{grid-template-columns:1fr 1fr;}.multi-track strong{grid-column:span 2}.editor-actions{grid-template-columns:1fr}.advanced-panel .section-head{align-items:flex-start}}
`;
document.head.append(style);

const tracks = [];
const dbPromise = new Promise((resolve,reject)=>{
  const req=indexedDB.open('automix-studio-projects',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('projects');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
async function storeProject(key,value){
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
}
async function readProject(key){
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{const req=db.transaction('projects').objectStore('projects').get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
function safeName(name){return name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function drawTracks(){
  const root=$('multiTracks');root.innerHTML='';
  if(!tracks.length){root.innerHTML='<p class="hint">Дополнительных дорожек пока нет.</p>';$('renderMulti').disabled=true;return;}
  tracks.forEach((t,i)=>{
    const row=document.createElement('div');row.className='multi-track';
    row.innerHTML='<div><strong>'+safeName(t.name)+'</strong><small>'+t.buffer.duration.toFixed(1)+' сек · '+t.buffer.numberOfChannels+' ch</small></div><label><small>Громкость</small><input aria-label="Громкость '+i+'" data-field="gain" data-index="'+i+'" type="range" min="0" max="150" value="'+Math.round(t.gain*100)+'"></label><label><small>Панорама</small><input aria-label="Панорама '+i+'" data-field="pan" data-index="'+i+'" type="range" min="-100" max="100" value="'+Math.round(t.pan*100)+'"></label><label><small>Старт, мс</small><input aria-label="Старт '+i+'" data-field="start" data-index="'+i+'" type="range" min="0" max="10000" step="50" value="'+Math.round(t.start*1000)+'"></label><label><small>Mute</small><input aria-label="Mute '+i+'" data-field="muted" data-index="'+i+'" type="checkbox" '+(t.muted?'checked':'')+'></label><button data-remove="'+i+'" aria-label="Удалить дорожку">×</button>';
    root.append(row);
  });
  $('renderMulti').disabled=false;
}
$('multiFiles').addEventListener('change',async e=>{
  for(const file of [...e.target.files]){
    try{const buffer=await new (window.AudioContext||window.webkitAudioContext)().decodeAudioData(await file.arrayBuffer());tracks.push({name:file.name,buffer,gain:1,pan:0,start:0});}
    catch(err){console.warn('Track decode failed',file.name,err);}
  }
  drawTracks();e.target.value='';
});
$('multiTracks').addEventListener('input',e=>{
  const i=Number(e.target.dataset.index),field=e.target.dataset.field;
  if(tracks[i]&&field){if(field==='muted')tracks[i].muted=e.target.checked;else tracks[i][field]=Number(e.target.value)/(field==='start'?1000:100);}
});
$('multiTracks').addEventListener('click',e=>{
  if(e.target.dataset.remove!==undefined){tracks.splice(Number(e.target.dataset.remove),1);drawTracks();}
});
$('renderMulti').addEventListener('click',async()=>{
  if(!tracks.length)return;
  const btn=$('renderMulti');btn.disabled=true;btn.textContent='Рендерю…';
  try{
    const rate=Math.max(...tracks.map(t=>t.buffer.sampleRate)),duration=Math.max(...tracks.map(t=>t.start+t.buffer.duration));
    const off=new OfflineAudioContext(2,Math.ceil(rate*duration),rate);
    const master=off.createDynamicsCompressor();master.threshold.value=-6;master.ratio.value=3;master.connect(off.destination);
    tracks.forEach(t=>{
      const src=off.createBufferSource();src.buffer=t.buffer;
      const gain=off.createGain();gain.gain.value=t.gain;
      const pan=off.createStereoPanner();pan.pan.value=t.pan;
      src.connect(gain);gain.connect(pan);pan.connect(master);src.start(t.start);
    });
    const result=await off.startRendering(),blob=wav(result),url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download='automix-multitrack.wav';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    btn.textContent='Готово — WAV сохранён';
  }catch(err){console.error(err);btn.textContent='Ошибка рендера';}
  finally{setTimeout(()=>{btn.disabled=false;btn.textContent='Свести дорожки в WAV';},2200);}
});
function wav(buffer){
  const ch=buffer.numberOfChannels,n=buffer.length,rate=buffer.sampleRate,out=new ArrayBuffer(44+n*ch*2),v=new DataView(out);
  const str=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,36+n*ch*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,ch,true);v.setUint32(24,rate,true);v.setUint32(28,rate*ch*2,true);v.setUint16(32,ch*2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,n*ch*2,true);
  let p=44;for(let i=0;i<n;i++)for(let c=0;c<ch;c++){const s=Math.max(-1,Math.min(1,buffer.getChannelData(c)[i]));v.setInt16(p,s<0?s*32768:s*32767,true);p+=2;}
  return new Blob([out],{type:'audio/wav'});
}
$('saveProject').addEventListener('click',async()=>{
  try{
    const payload={version:1,savedAt:new Date().toISOString(),preset:document.querySelector('.preset.active')?.dataset.preset||'rap',amount:$('amount').value,tracks:tracks.map(t=>({name:t.name,gain:t.gain,pan:t.pan,start:t.start,channels:Array.from({length:t.buffer.numberOfChannels},(_,c)=>Array.from(t.buffer.getChannelData(c))),sampleRate:t.buffer.sampleRate,muted:t.muted}))};
    await storeProject('latest',payload);$('doctorSummary').textContent='Проект сохранён локально на этом устройстве. Дополнительные аудиодорожки сохранены в хранилище приложения.';
  }catch(err){console.error(err);$('doctorSummary').textContent='Не удалось сохранить проект: возможно, не хватает места в хранилище.';}
});
$('loadProject').addEventListener('click',async()=>{
  try{
    const p=await readProject('latest');if(!p){$('doctorSummary').textContent='Сохранённый проект не найден на этом устройстве.';return;}
    tracks.length=0;
    p.tracks.forEach(t=>{const b=new (window.AudioContext||window.webkitAudioContext)().createBuffer(t.channels.length,t.channels[0].length,t.sampleRate);t.channels.forEach((data,c)=>b.copyToChannel(Float32Array.from(data),c));tracks.push({name:t.name,buffer:b,gain:t.gain,pan:t.pan,start:t.start||0,muted:!!t.muted});});
    $('amount').value=p.amount;$('amountValue').textContent=p.amount+'%';document.querySelectorAll('.preset').forEach(b=>b.classList.toggle('active',b.dataset.preset===p.preset));
    drawTracks();$('doctorSummary').textContent='Проект восстановлен из локального хранилища.';
  }catch(err){console.error(err);$('doctorSummary').textContent='Не удалось восстановить проект.';}
});
function drawSpectrum(buffer){
  const canvas=$('spectrumCanvas'),c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;c.clearRect(0,0,w,h);c.fillStyle='#111018';c.fillRect(0,0,w,h);
  if(!buffer){c.fillStyle='#a49bad';c.font='18px sans-serif';c.fillText('Загрузи вокал и нажми «Обновить»',24,50);return;}
  const data=buffer.getChannelData(0),N=2048,step=Math.max(1,Math.floor(data.length/N)),bins=128,vals=new Float32Array(bins);
  for(let k=1;k<bins;k++){let re=0,im=0;for(let n=0;n<N;n+=4){const x=data[n*step]||0,angle=2*Math.PI*k*n/N;re+=x*Math.cos(angle);im-=x*Math.sin(angle);}vals[k]=Math.log1p(Math.hypot(re,im));}
  const max=Math.max(...vals)||1;c.strokeStyle='#40364f';c.lineWidth=1;
  for(let y=1;y<5;y++){c.beginPath();c.moveTo(0,y*h/5);c.lineTo(w,y*h/5);c.stroke();}
  c.beginPath();c.moveTo(0,h-12);
  for(let k=1;k<bins;k++){const x=k/(bins-1)*w,y=h-12-(vals[k]/max)*(h-30);c.lineTo(x,y);}
  c.strokeStyle='#b99aff';c.lineWidth=3;c.stroke();
  c.fillStyle='#a49bad';c.font='13px sans-serif';c.fillText('Низкие частоты',12,h-2);c.fillText('Высокие частоты',w-145,h-2);
}
$('refreshSpectrum').addEventListener('click',()=>drawSpectrum(window.autoMixVocalBuffer||null));
drawSpectrum(null);
const oldAnalyze=$('analyze');
oldAnalyze.addEventListener('click',()=>{
  setTimeout(()=>{
    const text=$('diagnostics').innerText;
    $('doctorSummary').textContent=text||'Анализ завершён. Послушай запись и проверь рекомендации.';
    const vocal=window.autoMixVocalBuffer;
    drawSpectrum(vocal||null);
    const report=$('analysis').innerText;
    $('referenceMatch').textContent=$('referenceReport').textContent||report;
  },50);
});
$('doctorRun').addEventListener('click',()=>{
  if(!$('analyze').disabled){$('analyze').click();$('doctorSummary').textContent='Проверка выполнена. Смотри результаты диагностики выше.';}
  else $('doctorSummary').textContent='Сначала загрузи основной вокал и бит.';
});
