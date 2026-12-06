import './style.css';

const $ = (id) => document.getElementById(id);
let vocalBuffer = null, beatBuffer = null, renderedBlob = null, preset = 'rap';
const presets = {
  rap:   { hp: 85, presence: 2.2, body: -1.2, comp: 3.5, reverb: .10, delay: .055, vocalRatio: 1.35 },
  trap:  { hp: 95, presence: 2.8, body: -1.5, comp: 4.5, reverb: .13, delay: .085, vocalRatio: 1.3 },
  drill: { hp: 90, presence: 2.5, body: -1.8, comp: 4.2, reverb: .07, delay: .045, vocalRatio: 1.4 },
  soft:  { hp: 75, presence: 1.2, body: -.5, comp: 2.5, reverb: .20, delay: .11, vocalRatio: 1.25 }
};
let audioContext;
const context = () => audioContext || (audioContext = new (window.AudioContext || window.webkitAudioContext)());

async function loadTrack(input, kind) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const buffer = await context().decodeAudioData(await file.arrayBuffer());
    if (kind === 'vocal') vocalBuffer = buffer; else beatBuffer = buffer;
    $(kind + 'Name').textContent = file.name.length > 23 ? file.name.slice(0,20)+'…' : file.name;
    $(kind + 'Info').textContent = buffer.duration.toFixed(1)+' сек · '+buffer.numberOfChannels+' ch';
    $('message').textContent = 'Дорожка загружена. '+(vocalBuffer && beatBuffer ? 'Можно собирать микс.' : 'Добавь вторую дорожку.');
    $('mix').disabled = !(vocalBuffer && beatBuffer);
    $('result').classList.add('hidden');
  } catch (e) {
    $('message').textContent = 'Не удалось прочитать файл. Попробуй WAV или MP3.';
  }
}
$('vocal').addEventListener('change', e => loadTrack(e.target,'vocal'));
$('beat').addEventListener('change', e => loadTrack(e.target,'beat'));
document.querySelectorAll('.preset').forEach(btn => btn.addEventListener('click', () => {
  preset = btn.dataset.preset;
  document.querySelectorAll('.preset').forEach(x => x.classList.toggle('active', x===btn));
}));
$('amount').addEventListener('input', e => $('amountValue').textContent = e.target.value+'%');

function rms(buffer) {
  let sum=0,count=0;
  for(let c=0;c<buffer.numberOfChannels;c++){const d=buffer.getChannelData(c);const step=Math.max(1,Math.floor(d.length/50000));for(let i=0;i<d.length;i+=step){sum+=d[i]*d[i];count++;}}
  return Math.sqrt(sum/Math.max(1,count));
}
function peak(buffer) {
  let p=0; for(let c=0;c<buffer.numberOfChannels;c++){const d=buffer.getChannelData(c);const step=Math.max(1,Math.floor(d.length/100000));for(let i=0;i<d.length;i+=step)p=Math.max(p,Math.abs(d[i]));} return p;
}
function makeImpulse(ctx, seconds=.8) {
  const len=Math.floor(ctx.sampleRate*seconds), impulse=ctx.createBuffer(2,len,ctx.sampleRate);
  for(let c=0;c<2;c++){const d=impulse.getChannelData(c);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.4);}
  return impulse;
}
function connectTrack(ctx, buffer, destination, cfg, amount, isVocal, gains) {
  const source=ctx.createBufferSource(); source.buffer=buffer;
  const gain=ctx.createGain(); gain.gain.value=gains;
  source.connect(gain);
  if(isVocal){
    const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=cfg.hp;gain.connect(hp);
    const mud=ctx.createBiquadFilter();mud.type='peaking';mud.frequency.value=280;mud.Q.value=1;mud.gain.value=cfg.body*amount;hp.connect(mud);
    const pres=ctx.createBiquadFilter();pres.type='peaking';pres.frequency.value=3800;pres.Q.value=1;pres.gain.value=cfg.presence*amount;mud.connect(pres);
    const comp=ctx.createDynamicsCompressor();comp.threshold.value=-24;comp.knee.value=18;comp.ratio.value=1+cfg.comp*amount;comp.attack.value=.008;comp.release.value=.13;pres.connect(comp);
    const dry=ctx.createGain();dry.gain.value=1;comp.connect(dry);dry.connect(destination);
    const verb=ctx.createConvolver();verb.buffer=makeImpulse(ctx);const wet=ctx.createGain();wet.gain.value=cfg.reverb*amount;comp.connect(verb);verb.connect(wet);wet.connect(destination);
    const delay=ctx.createDelay(1);delay.delayTime.value=cfg.delay;const fb=ctx.createGain();fb.gain.value=.16;const dg=ctx.createGain();dg.gain.value=.12*amount;comp.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(dg);dg.connect(destination);
  } else {
    const low=ctx.createBiquadFilter();low.type='highpass';low.frequency.value=28;gain.connect(low);low.connect(destination);
  }
  source.start(0);
}
function encodeWav(buffer) {
  const channels=buffer.numberOfChannels, rate=buffer.sampleRate, frames=buffer.length;
  const out=new ArrayBuffer(44+frames*channels*2), view=new DataView(out);
  const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i));};
  write(0,'RIFF');view.setUint32(4,36+frames*channels*2,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true);view.setUint32(24,rate,true);view.setUint32(28,rate*channels*2,true);view.setUint16(32,channels*2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,frames*channels*2,true);
  const data=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));let offset=44;
  for(let i=0;i<frames;i++)for(let c=0;c<channels;c++){let s=Math.max(-1,Math.min(1,data[c][i]));view.setInt16(offset,s<0?s*32768:s*32767,true);offset+=2;}
  return new Blob([out],{type:'audio/wav'});
}
$('mix').addEventListener('click', async () => {
  const btn=$('mix');btn.disabled=true;btn.textContent='АНАЛИЗИРУЮ И СВОДЮ…';$('message').textContent='Анализирую громкость и собираю баланс.';
  try {
    const cfg=presets[preset], amount=Number($('amount').value)/100;
    const vr=rms(vocalBuffer), br=rms(beatBuffer);
    const targetV=br*cfg.vocalRatio;
    const vocalGain=Math.min(3,Math.max(.35,targetV/Math.max(vr,.0001)));
    const beatGain=Math.min(2,Math.max(.35,.19/Math.max(br,.0001)));
    const duration=Math.max(vocalBuffer.duration,beatBuffer.duration);
    const sampleRate=Math.max(vocalBuffer.sampleRate,beatBuffer.sampleRate);
    const offline=new OfflineAudioContext(2,Math.ceil(duration*sampleRate),sampleRate);
    const master=offline.createDynamicsCompressor();master.threshold.value=-5;master.knee.value=4;master.ratio.value=5;master.attack.value=.003;master.release.value=.18;
    const out=offline.createGain();out.gain.value=.82;master.connect(out);out.connect(offline.destination);
    connectTrack(offline,beatBuffer,master,cfg,amount,false,beatGain);
    connectTrack(offline,vocalBuffer,master,cfg,amount,true,vocalGain);
    const result=await offline.startRendering();
    // Gentle safety normalization, with headroom retained.
    let max=0;for(let c=0;c<result.numberOfChannels;c++){const d=result.getChannelData(c);for(let i=0;i<d.length;i+=8)max=Math.max(max,Math.abs(d[i]));}
    if(max>.94){const scale=.94/max;for(let c=0;c<result.numberOfChannels;c++){const d=result.getChannelData(c);for(let i=0;i<d.length;i++)d[i]*=scale;}}
    renderedBlob=encodeWav(result);
    const url=URL.createObjectURL(renderedBlob);$('player').src=url;$('result').classList.remove('hidden');
    $('message').textContent='Готово. Это автоматический черновой микс — послушай результат перед публикацией.';
  } catch(e) { console.error(e); $('message').textContent='Ошибка обработки. Попробуй файлы WAV или MP3 меньшего размера.'; }
  finally {btn.disabled=!(vocalBuffer&&beatBuffer);btn.innerHTML='<span>✦</span> СОБРАТЬ МОЙ МИКС';}
});
$('download').addEventListener('click',()=>{if(!renderedBlob)return;const a=document.createElement('a');a.href=URL.createObjectURL(renderedBlob);a.download='automix-studio-mix.wav';a.click();URL.revokeObjectURL(a.href);});
