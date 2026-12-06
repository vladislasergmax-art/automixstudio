import './style.css';
import './advanced.js';

const $ = id => document.getElementById(id);
let vocalBuffer=null, beatBuffer=null, referenceBuffer=null, renderedBlob=null, originalBlob=null, preset='rap', detectedKey='C';
let lastReport=null;
const notes=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const scales={minor:[0,2,3,5,7,8,10],major:[0,2,4,5,7,9,11]};
const presets={
 rap:{hp:82,presence:2.1,body:-1.1,comp:3.5,reverb:.075,delay:.055,vocalRatio:1.32},
 trap:{hp:95,presence:2.7,body:-1.5,comp:4.4,reverb:.10,delay:.085,vocalRatio:1.3},
 drill:{hp:90,presence:2.4,body:-1.7,comp:4.1,reverb:.055,delay:.045,vocalRatio:1.38},
 soft:{hp:72,presence:1.2,body:-.4,comp:2.4,reverb:.16,delay:.11,vocalRatio:1.25}
};
let audioContext;
const ctx=()=>audioContext||(audioContext=new(window.AudioContext||window.webkitAudioContext)());

function fmtDb(v){return (20*Math.log10(Math.max(v,.000001))).toFixed(1)+' dB';}
function analyzeBuffer(buffer){
 const ch=buffer.numberOfChannels, len=buffer.length, rate=buffer.sampleRate;
 let sum=0,count=0,pk=0,clip=0,centroidSum=0,centroidCount=0;
 const mono=new Float32Array(Math.min(len,rate*30));
 const stride=Math.max(1,Math.floor(len/mono.length));
 for(let i=0;i<mono.length;i++){
  let s=0;for(let c=0;c<ch;c++){const v=buffer.getChannelData(c)[i*stride]||0;s+=v/ch;}
  mono[i]=s;sum+=s*s;count++;pk=Math.max(pk,Math.abs(s));if(Math.abs(s)>.999)clip++;
 }
 const rms=Math.sqrt(sum/Math.max(1,count));
 // Approximate spectral centroid from short FFT windows.
 for(let start=0;start+1024<mono.length;start+=8192){
  let weighted=0,total=0;
  for(let k=1;k<512;k++){
   let re=0,im=0;
   for(let n=0;n<1024;n+=4){const a=2*Math.PI*k*n/1024;const v=mono[start+n];re+=v*Math.cos(a);im-=v*Math.sin(a);}
   const mag=Math.hypot(re,im);const hz=k*rate/1024;weighted+=hz*mag;total+=mag;
  }
  if(total){centroidSum+=weighted/total;centroidCount++;}
 }
 return {rms,peak:pk,crest:pk/Math.max(rms,.00001),clip,clipPct:clip/Math.max(1,count)*100,centroid:centroidSum/Math.max(1,centroidCount),duration:buffer.duration,channels:ch,sampleRate:rate,mono};
}
function fft(re,im){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let size=2;size<=n;size<<=1){const angle=-2*Math.PI/size,wr0=Math.cos(angle),wi0=Math.sin(angle);for(let start=0;start<n;start+=size){let wr=1,wi=0;for(let j=0;j<size/2;j++){const even=start+j,odd=even+size/2;const tr=wr*re[odd]-wi*im[odd],ti=wr*im[odd]+wi*re[odd];re[odd]=re[even]-tr;im[odd]=im[even]-ti;re[even]+=tr;im[even]+=ti;const next=wr*wr0-wi*wi0;wi=wr*wi0+wi*wr0;wr=next;}}}
}
function detectKey(buffer){
 const data=buffer.getChannelData(0), size=4096, hop=2048, chroma=new Array(12).fill(0), frames=Math.min(80,Math.floor((data.length-size)/hop));
 if(frames<2)return 'C';
 for(let f=0;f<frames;f++){
  const re=new Float64Array(size),im=new Float64Array(size),off=f*hop;
  for(let n=0;n<size;n++){const w=.5-.5*Math.cos(2*Math.PI*n/(size-1));re[n]=data[off+n]*w;}
  fft(re,im);
  for(let k=2;k<size/2;k++){const hz=k*buffer.sampleRate/size;if(hz<55||hz>1600)continue;const midi=Math.round(69+12*Math.log2(hz/440));chroma[(midi%12+12)%12]+=Math.hypot(re[k],im[k]);}
 }
 let best=0;for(let i=1;i<12;i++)if(chroma[i]>chroma[best])best=i;
 return notes[best];
}
function reportBuffer(b){
 const a=analyzeBuffer(b);
 return {rms:a.rms,peak:a.peak,crest:a.crest,clipPct:a.clipPct,centroid:a.centroid,duration:a.duration,channels:a.channels};
}
async function loadTrack(input,kind){
 const file=input.files?.[0];if(!file)return;
 try{
  const b=await ctx().decodeAudioData(await file.arrayBuffer());
  if(kind==='vocal'){vocalBuffer=b;window.autoMixVocalBuffer=b;}else if(kind==='beat')beatBuffer=b;else referenceBuffer=b;
  if(kind==='reference'){$('referenceName').textContent=file.name;$('referenceReport').textContent='Референс загружен. Нажми «Анализировать», чтобы сравнить тональный баланс и громкость.';}
  else{
   $(kind+'Name').textContent=file.name.length>25?file.name.slice(0,22)+'…':file.name;
   $(kind+'Info').textContent=b.duration.toFixed(1)+' сек · '+b.numberOfChannels+' ch · '+Math.round(b.sampleRate/1000)+' kHz';
  }
  $('mix').disabled=!(vocalBuffer&&beatBuffer);$('analyze').disabled=!(vocalBuffer&&beatBuffer);$('result').classList.add('hidden');
  $('message').textContent=vocalBuffer&&beatBuffer?'Обе дорожки готовы. Запусти анализ или сразу собери микс.':'Дорожка загружена. Добавь вторую.';
 }catch(e){console.error(e);$('message').textContent='Не удалось прочитать файл. Попробуй WAV или MP3.';}
}
$('vocal').addEventListener('change',e=>loadTrack(e.target,'vocal'));
$('beat').addEventListener('change',e=>loadTrack(e.target,'beat'));
$('reference').addEventListener('change',e=>loadTrack(e.target,'reference'));
document.querySelectorAll('.preset').forEach(b=>b.addEventListener('click',()=>{preset=b.dataset.preset;document.querySelectorAll('.preset').forEach(x=>x.classList.toggle('active',x===b));}));
function bindRange(id,out,format=v=>v+'%'){ $(id).addEventListener('input',e=>$(out).textContent=format(e.target.value));}
bindRange('amount','amountValue');bindRange('tuneStrength','tuneStrengthValue');bindRange('tuneSpeed','tuneSpeedValue');bindRange('noiseGate','noiseGateValue',v=>v+' dB');

function buildDiagnostics(v,b,ref){
 const issues=[];
 if(v.clipPct>.05)issues.push('Вокал клиппирует: в записи есть перегруз. Лучше перезаписать с меньшим уровнем.');
 if(v.crest<2.2)issues.push('Вокал очень плотный по динамике. Проверь, не пережата ли исходная запись.');
 if(v.centroid<1300)issues.push('Вокал может звучать глухо: проверь разборчивость и верхнюю середину.');
 if(v.rms<.025)issues.push('Вокал записан тихо. Автоусиление поднимет уровень, но не восстановит потерянное качество.');
 if(b.clipPct>.05)issues.push('В бите обнаружены пики около цифрового максимума.');
 if(b.rms>.25)issues.push('Бит очень громкий. Автоматический баланс уменьшит его уровень.');
 if(Math.abs(v.duration-b.duration)>Math.max(8,v.duration*.18))issues.push('Длительность вокала и бита заметно различается — проверь начало и конец дорожек.');
 if(ref){
  const delta=fmtDb(v.rms)-fmtDb(ref.rms);
  issues.push('Референс проанализирован. При сведении будет учтён приблизительный баланс громкости и яркости; точное копирование мастеринга не выполняется.');
 }
 if(!issues.length)issues.push('Критичных проблем по базовым измерениям не найдено. Это не гарантирует идеальную запись — послушай микс.');
 return issues;
}
$('analyze').addEventListener('click',()=>{
 if(!vocalBuffer||!beatBuffer)return;
 $('message').textContent='Анализирую файлы…';
 const v=reportBuffer(vocalBuffer),b=reportBuffer(beatBuffer),ref=referenceBuffer?reportBuffer(referenceBuffer):null;
 detectedKey=detectKey(beatBuffer);
 if($('keySelect').value==='auto')$('detectedKey').textContent=detectedKey+' · ориентировочно';
 const render=(title,x)=>'<div class="metric"><small>'+title+'</small><b>'+fmtDb(x.rms)+'</b><span>Peak '+fmtDb(x.peak)+' · '+x.duration.toFixed(1)+' s</span><em>Центроид '+Math.round(x.centroid)+' Hz</em></div>';
 $('analysis').innerHTML=render('Вокал',v)+render('Бит',b)+'<div class="metric"><small>Тональность бита</small><b>'+detectedKey+'</b><span>Автооценка по спектру</span><em>Проверь на слух</em></div>';
 $('diagnostics').innerHTML=buildDiagnostics(v,b,ref).map(x=>'<li>'+x+'</li>').join('');
 if(ref){const d=(20*Math.log10(Math.max(v.rms,.00001)))-(20*Math.log10(Math.max(ref.rms,.00001)));$('referenceReport').textContent='Референс: '+fmtDb(ref.rms)+' RMS · '+Math.round(ref.centroid)+' Hz спектральный центроид. Вокал отличается по RMS примерно на '+d.toFixed(1)+' dB.';}
 lastReport={v,b,ref,key:detectedKey};$('message').textContent='Анализ завершён. Рекомендации показаны ниже.';
});

function makeImpulse(c,seconds=.9){
 const len=Math.floor(c.sampleRate*seconds),buf=c.createBuffer(2,len,c.sampleRate);
 for(let ch=0;ch<2;ch++){const d=buf.getChannelData(ch);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.7);}
 return buf;
}
function applyGate(buffer,thresholdDb,enabled){
 if(!enabled)return buffer;
 const threshold=Math.pow(10,thresholdDb/20),out=ctx().createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);
 for(let ch=0;ch<buffer.numberOfChannels;ch++){
  const src=buffer.getChannelData(ch),dst=out.getChannelData(ch);let env=0;
  for(let i=0;i<src.length;i++){const a=Math.abs(src[i]);env=env*.995+a*.005;const target=env<threshold?Math.min(1,env/Math.max(threshold,.00001)):1;dst[i]=src[i]*target;}
 }
 return out;
}
function pitchAt(data,center,rate){
 const win=256,minLag=Math.floor(rate/420),maxLag=Math.min(440,Math.floor(rate/75));
 if(center<win||center+win+maxLag>=data.length)return null;
 let bestLag=0,best=-1;
 for(let lag=minLag;lag<=maxLag;lag+=2){
  let corr=0,e1=0,e2=0;
  for(let i=0;i<win;i+=4){const a=data[center-win/2+i],b=data[center-win/2+i+lag];corr+=a*b;e1+=a*a;e2+=b*b;}
  const score=corr/Math.sqrt(Math.max(1e-12,e1*e2));if(score>best){best=score;bestLag=lag;}
 }
 if(best<.62||!bestLag)return null;
 return {hz:rate/bestLag,confidence:best};
}
function targetNote(hz,key,scale){
 const midi=69+12*Math.log2(hz/440),base=notes.indexOf(key),pc=((Math.round(midi)%12)+12)%12;
 const allowed=scales[scale].map(x=>(base+x)%12);
 let best=midi,bestDist=99;
 for(let n=Math.round(midi)-12;n<=Math.round(midi)+12;n++){
  if(allowed.includes((n%12+12)%12)&&Math.abs(n-midi)<bestDist){best=n;bestDist=Math.abs(n-midi);}
 }
 return 440*Math.pow(2,(best-69)/12);
}
function tuneBuffer(buffer,key,scale,strength,speed){
 if(strength<=0)return buffer;
 // Lightweight granular pitch correction prototype; preserve approximate timing with overlapping Hann grains.
 const out=ctx().createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);
 const hop=1024,grain=2048,half=grain/2;
 for(let ch=0;ch<buffer.numberOfChannels;ch++){
  const src=buffer.getChannelData(ch),dst=out.getChannelData(ch),weight=new Float32Array(buffer.length);
  for(let center=half;center<buffer.length-half;center+=hop){
   const pitch=pitchAt(src,center,buffer.sampleRate);let ratio=1;
   if(pitch){const target=targetNote(pitch.hz,key,scale);const correction=Math.pow(pitch.hz/target,strength);ratio=Math.max(.85,Math.min(1.18,correction));}
   const smooth=1+(ratio-1)*(0.35+speed*.65);
   for(let j=-half;j<half;j++){
    const outIndex=center+j,read=center+j*smooth;
    if(outIndex<0||outIndex>=buffer.length||read<0||read>=src.length-1)continue;
    const i=Math.floor(read),frac=read-i,sample=src[i]*(1-frac)+src[i+1]*frac;
    const w=.5+.5*Math.cos(Math.PI*j/half);
    dst[outIndex]+=sample*w;weight[outIndex]+=w;
   }
  }
  for(let i=0;i<dst.length;i++){if(weight[i]>.0001)dst[i]/=weight[i];else dst[i]=src[i];}
 }
 return out;
}
function connectVocal(c,buffer,dest,cfg,amount,opts,gainValue){
 const source=c.createBufferSource();source.buffer=buffer;
 const gain=c.createGain();gain.gain.value=gainValue;source.connect(gain);
 let node=gain;
 if(opts.autoEq){
  const hp=c.createBiquadFilter();hp.type='highpass';hp.frequency.value=cfg.hp;node.connect(hp);node=hp;
  const mud=c.createBiquadFilter();mud.type='peaking';mud.frequency.value=280;mud.Q.value=1;mud.gain.value=cfg.body*amount;node.connect(mud);node=mud;
  const pres=c.createBiquadFilter();pres.type='peaking';pres.frequency.value=3900;pres.Q.value=1;pres.gain.value=cfg.presence*amount;node.connect(pres);node=pres;
  if(opts.clarity){const air=c.createBiquadFilter();air.type='highshelf';air.frequency.value=8500;air.gain.value=1.2*amount;node.connect(air);node=air;}
 }
 if(opts.deEsser){const de=c.createBiquadFilter();de.type='highshelf';de.frequency.value=7200;de.gain.value=-2.5*amount;node.connect(de);node=de;}
 if(opts.smartComp||opts.leveling){const comp=c.createDynamicsCompressor();comp.threshold.value=-23;comp.knee.value=16;comp.ratio.value=opts.smartComp?3.5+amount*2:2.2;comp.attack.value=.006;comp.release.value=.14;node.connect(comp);node=comp;}
 const dry=c.createGain();dry.gain.value=1;node.connect(dry);dry.connect(dest);
 if(opts.autoReverb||opts.atmosphere){const verb=c.createConvolver();verb.buffer=makeImpulse(c,opts.atmosphere?1.8:.8);const wet=c.createGain();wet.gain.value=(cfg.reverb+(opts.atmosphere?.13:0))*amount;node.connect(verb);verb.connect(wet);wet.connect(dest);}
 if(opts.autoDelay||opts.adlibFx){const delay=c.createDelay(1);delay.delayTime.value=opts.adlibFx?.16:cfg.delay;const fb=c.createGain();fb.gain.value=opts.adlibFx?.24:.13;const wet=c.createGain();wet.gain.value=(opts.adlibFx?.2:.11)*amount;node.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(wet);wet.connect(dest);}
 if(opts.doubler||opts.widener||opts.panAdlibs){
  const splitter=c.createChannelSplitter(2),merger=c.createChannelMerger(2),delay=c.createDelay(.1),pan=c.createStereoPanner(),wet=c.createGain();
  delay.delayTime.value=.018;wet.gain.value=opts.doubler?.28:.18;
  node.connect(delay);delay.connect(pan);pan.pan.value=opts.panAdlibs?.8:.55;pan.connect(wet);wet.connect(dest);
 }
 source.start(0);
}
function connectBeat(c,buffer,dest,opts,gainValue){
 const src=c.createBufferSource();src.buffer=buffer;const gain=c.createGain();gain.gain.value=gainValue;src.connect(gain);
 const hp=c.createBiquadFilter();hp.type='highpass';hp.frequency.value=28;gain.connect(hp);hp.connect(dest);src.start(0);
}
function encodeWav(buffer){
 const channels=buffer.numberOfChannels,rate=buffer.sampleRate,frames=buffer.length;
 const out=new ArrayBuffer(44+frames*channels*2),view=new DataView(out);
 const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i));};
 write(0,'RIFF');view.setUint32(4,36+frames*channels*2,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true);view.setUint32(24,rate,true);view.setUint32(28,rate*channels*2,true);view.setUint16(32,channels*2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,frames*channels*2,true);
 const data=Array.from({length:channels},(_,ch)=>buffer.getChannelData(ch));let off=44;
 for(let i=0;i<frames;i++)for(let ch=0;ch<channels;ch++){const s=Math.max(-1,Math.min(1,data[ch][i]));view.setInt16(off,s<0?s*32768:s*32767,true);off+=2;}
 return new Blob([out],{type:'audio/wav'});
}
function readOptions(){
 return {
  autoGain:$('autoGain').checked,autoEq:$('autoEq').checked,smartComp:$('smartComp').checked,
  autoReverb:$('autoReverb').checked,autoDelay:$('autoDelay').checked,mastering:$('mastering').checked,
  noiseClean:$('noiseClean').checked,deEsser:$('deEsser').checked,clarity:$('clarity').checked,
  breathControl:$('breathControl').checked,doubler:$('doubler').checked,widener:$('widener').checked,
  leveling:$('leveling').checked,adlibFx:$('adlibFx').checked,alignDoubles:$('alignDoubles').checked,
  panAdlibs:$('panAdlibs').checked,punchMode:$('punchMode').checked,atmosphere:$('atmosphere').checked
 };
}
$('mix').addEventListener('click',async()=>{
 const btn=$('mix');btn.disabled=true;btn.textContent='АНАЛИЗИРУЮ И СВОДЮ…';$('message').textContent='Подготавливаю дорожки и строю цепочки обработки.';
 try{
  const cfg={...presets[preset]},amount=Number($('amount').value)/100,opts=readOptions();
  const v=analyzeBuffer(vocalBuffer),b=analyzeBuffer(beatBuffer);
  let key=$('keySelect').value==='auto'?detectKey(beatBuffer):$('keySelect').value;
  if(referenceBuffer){const refStats=analyzeBuffer(referenceBuffer);cfg.presence+=Math.max(-1.2,Math.min(1.2,(refStats.centroid-v.centroid)/1800));}
  const tuneMode=$('tuneMode').value;
  detectedKey=key;$('detectedKey').textContent=key+' · ориентировочно';
  let vocal=opts.noiseClean||opts.breathControl||opts.punchMode?applyGate(vocalBuffer,Number($('noiseGate').value),true):vocalBuffer;
  let tuneStrength=Number($('tuneStrength').value)/100;let tuneSpeed=Number($('tuneSpeed').value)/100;
  if(tuneMode==='natural'){tuneStrength*=.7;tuneSpeed=Math.min(tuneSpeed,.35);}else if(tuneMode==='hard'){tuneStrength=Math.min(1,tuneStrength*1.25);tuneSpeed=Math.max(.85,tuneSpeed);}
  if(tuneStrength>0){$('message').textContent='Пробую экспериментальную коррекцию высоты тона…';vocal=tuneBuffer(vocal,key,$('scaleSelect').value,tuneStrength,tuneSpeed);}
  const targetV=b.rms*cfg.vocalRatio;
  const vg=opts.autoGain?Math.min(2.6,Math.max(.35,targetV/Math.max(v.rms,.0001))):1;
  const bg=opts.autoGain?Math.min(1.7,Math.max(.3,.17/Math.max(b.rms,.0001))):1;
  const duration=Math.max(vocal.duration,beatBuffer.duration),rate=Math.max(vocal.sampleRate,beatBuffer.sampleRate);
  const offline=new OfflineAudioContext(2,Math.ceil(duration*rate),rate);
  const dryContext=new OfflineAudioContext(2,Math.ceil(duration*rate),rate);const dryV=dryContext.createBufferSource();dryV.buffer=vocalBuffer;const dryB=dryContext.createBufferSource();dryB.buffer=beatBuffer;const dryVG=dryContext.createGain();dryVG.gain.value=.72;const dryBG=dryContext.createGain();dryBG.gain.value=.48;dryV.connect(dryVG);dryVG.connect(dryContext.destination);dryB.connect(dryBG);dryBG.connect(dryContext.destination);dryV.start(0);dryB.start(0);const dryResult=await dryContext.startRendering();originalBlob=encodeWav(dryResult);
  const master=offline.createDynamicsCompressor();master.threshold.value=opts.mastering?-8:-4;master.knee.value=opts.mastering?8:4;master.ratio.value=opts.mastering?4:2.5;master.attack.value=.004;master.release.value=.2;
  const out=offline.createGain();out.gain.value=opts.mastering?.9:.82;master.connect(out);out.connect(offline.destination);
  connectBeat(offline,beatBuffer,master,opts,bg);
  connectVocal(offline,vocal,master,cfg,amount,opts,vg);
  $('message').textContent='Рендерю аудио… это может занять время на длинных файлах.';
  const result=await offline.startRendering();
  let max=0;for(let ch=0;ch<result.numberOfChannels;ch++){const d=result.getChannelData(ch);for(let i=0;i<d.length;i+=4)max=Math.max(max,Math.abs(d[i]));}
  const ceiling=opts.mastering?.89:.96;if(max>ceiling){const scale=ceiling/max;for(let ch=0;ch<result.numberOfChannels;ch++){const d=result.getChannelData(ch);for(let i=0;i<d.length;i++)d[i]*=scale;}}
  renderedBlob=encodeWav(result);const url=URL.createObjectURL(renderedBlob);$('player').src=url;$('player').dataset.mixUrl=url;$('player').dataset.originalUrl=URL.createObjectURL(originalBlob);$('compare').disabled=false;$('compare').textContent='Сравнить с оригиналом';$('result').classList.remove('hidden');
  $('message').textContent='Готово. Прослушай микс и сравни с исходниками: это автоматическая обработка, не гарантия студийного качества.';
 }catch(e){console.error(e);$('message').textContent='Ошибка обработки. Попробуй более короткие WAV/MP3 файлы.';}
 finally{btn.disabled=!(vocalBuffer&&beatBuffer);btn.textContent='✦ СОБРАТЬ МОЙ МИКС';}
});
$('download').addEventListener('click',()=>{if(!renderedBlob)return;const a=document.createElement('a');const u=URL.createObjectURL(renderedBlob);a.href=u;a.download='automix-studio-mix.wav';a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);});
$('compare').addEventListener('click',()=>{const player=$('player');if(!player.dataset.originalUrl)return;const showingOriginal=player.dataset.mode==='original';player.src=showingOriginal?player.dataset.mixUrl:player.dataset.originalUrl;player.dataset.mode=showingOriginal?'mix':'original';$('compare').textContent=showingOriginal?'Сравнить с оригиналом':'Вернуться к миксу';player.play();});
