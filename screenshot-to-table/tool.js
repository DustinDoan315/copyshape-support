import {layout,columns,exportGrid} from './grid.js';

const root=document.getElementById('converter');
const el=name=>document.getElementById('st-'+name);
const src=el('source');
const padding=24;
let active, sequence=0, base, cuts, dirty=false, adjusting=false, phase='start';

function sample() {
  const ctx=el('sample').getContext('2d');
  const entries=[['Item','Units','Price','Total'],['Notebook','12','4.50','54.00'],['Markers','8','3.25','26.00'],['Folders','10','2.00','20.00']];
  ctx.fillStyle='#112140'; ctx.fillRect(0,0,1200,502);
  entries.forEach((row,i)=>{
    const y=68+i*121;
    ctx.fillStyle=i?'#ffffff':'#9fc8ff';
    ctx.font=(i?'':'bold ')+'48px Arial, sans-serif';
    row.forEach((s,j)=>ctx.fillText(s,[54,466,728,968][j],y+16));
    if (i<3) {ctx.fillStyle='#394967';ctx.fillRect(54,y+60,1092,2)}
  });
}

function message(text='',error=false) {
  el('message').textContent=text;
  el('message').classList.toggle('st-error',error);
  el('manual').hidden=true;
}
function show(view) {
  phase=view;
  root.classList.toggle('st-done',view==='result');
  for(const name of ['start','progress','result']) el(name).hidden=name!==view;
  el('lang').disabled=view!=='start';
  message();
}
function clear() {
  sequence++;
  active?.terminate();active=null;
  dirty=false;adjusting=false;base=null;cuts=null;
  src.width=src.height=1;
  el('table').replaceChildren();el('lines').replaceChildren();
  el('manual').value='';el('file').value='';
  show('start');
}
function resetPage(){
  if(dirty && !confirm('Discard your edits and start a new image?')) return;
  clear();el('pick').focus({preventScroll:true});root.scrollIntoView({block:'start'});
}

// Normalize light and dark bands separately, then remove long grid rules.
function prepare() {
  const factor=Math.min(3,Math.max(1,1610/src.width),3000/src.width,4400/src.height,
    Math.sqrt(8200000/(src.width*src.height)));
  const w=Math.round(src.width*factor), h=Math.round(src.height*factor);
  const canvas=document.createElement('canvas');
  canvas.width=w+2*padding;canvas.height=h+2*padding;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingQuality='high';ctx.drawImage(src,padding,padding,w,h);
  const frame=ctx.getImageData(padding,padding,w,h);
  const pixels=frame.data;
  const gray=new Uint8ClampedArray(w*h);
  for(let y=0;y<h;y++){
    const line=w*y;
    let sum=0;
    for(let i=line;i<line+w;i++){
      gray[i]=(pixels[4*i]*3+pixels[4*i+1]*6+pixels[4*i+2])/10;
      sum+=gray[i];
    }
    const dark=sum/w<127;
    for(let i=line;i<line+w;i++){
      const v=dark?255-gray[i]:gray[i];
      gray[i]=(v-130)*1.42+130;
    }
  }
  // Mark continuous vertical and horizontal strokes before erasing either.
  const mask=new Uint8Array(w*h);
  function rules(count,length,step,interval) {
    const limit=Math.max(22,length*.48);
    for(let j=0;j<count;j++) {
      let start=0;
      for(let k=0;k<=length;k++) {
        if(k<length && gray[j*interval+k*step]<195) continue;
        if(k-start>=limit) for(let p=start;p<k;p++)mask[j*interval+p*step]=1;
        start=k+1;
      }
    }
  }
  rules(h,w,1,w);rules(w,h,w,1);
  for(let i=0;i<w*h;i++) pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=mask[i]?255:gray[i];
  ctx.putImageData(frame,padding,padding);
  return {canvas,w};
}
function toPNG(canvas) {
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not read the image. Try a smaller crop.')),'image/png'));
}

async function convert(file) {
  if(phase!=='start')return;
  if(file && !['image/png','image/jpeg','image/webp'].includes(file.type)) return message('Choose a PNG, JPEG or WebP image. For PDFs, take a screenshot first.',true);
  if(file && file.size>15*1024*1024)return message('Choose an image smaller than 15 MB.',true);
  const id=++sequence;
  show('progress'); el('step').textContent='Preparing image…';
  if (root.getBoundingClientRect().top<0) root.scrollIntoView({block:'start'});
  let timer;
  function fail(text) {
    if(id!==sequence)return;
    clearTimeout(timer);clear();message(text,true);
  }
  try {
    const img=file?await createImageBitmap(file):el('sample');
    if(id!==sequence){img.close?.();return}
    const w=img.width,h=img.height;
    if(w<50 || h<18 || w/h>55 || h/w>25 || w*h>32000000){
      img.close?.();return fail('Choose a clear crop of one table, no larger than 32 megapixels.');
    }
    const ratio=Math.min(1,4200/w,5200/h,Math.sqrt(12000000/(w*h)));
    src.width=Math.round(w*ratio);src.height=Math.round(h*ratio);
    const ctx=src.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,src.width,src.height);ctx.drawImage(img,0,0,src.width,src.height);
    img.close?.();
    const prepared=prepare();
    const bytes=await (await toPNG(prepared.canvas)).arrayBuffer();
    if(id!==sequence)return;
    el('step').textContent='Loading local text reader…';
    const worker=new Worker(new URL('./ocr/read.js',import.meta.url));
    active=worker;
    timer=setTimeout(()=>fail('Recognition timed out. Check your connection and try a smaller crop.'),90000);
    const loadError='Could not load the reader. Check your connection and try a current version of Safari, Chrome or Firefox.';
    worker.onerror=()=>fail(loadError);
    worker.onmessage=({data})=>{
      if(id!==sequence)return;
      if(data.stage){el('step').textContent='Reading rows and columns…';return}
      clearTimeout(timer);worker.terminate();active=null;
      if(data.error)return fail(data.error==='load'?loadError:'Could not read the table. Try a sharper, smaller image.');
      try{
        base=layout(data.tsv,prepared.w,padding);
        if(base.rows.length*(base.cuts.length+1)>5000) throw Error('Too many cells. Try a smaller section of the table.');
        cuts=base.cuts.slice();
        show('result');render();
      }catch(e){fail(e.message)}
    };
    worker.postMessage({file:bytes,lang:el('lang').value},[bytes]);
  } catch { fail('Could not open this image. Try a PNG or JPEG screenshot in a current browser.'); }
}

function openAdjust(enabled) {
  adjusting=enabled;
  el('photo').classList.toggle('editing',enabled);
  el('photo').style.width=(enabled?Math.min(1000,Math.max(680,src.width)):Math.min(1000,Math.max(420,215*src.width/src.height)))+'px';
  el('add').hidden=!enabled;
  el('adjust').setAttribute('aria-pressed',String(enabled));
  el('adjust').textContent=enabled?'Done adjusting':'Adjust columns';
  el('lines').replaceChildren();
  el('help').textContent=enabled?'Click the image to split. Click a line to remove it or focus it and use ← → to move it.':
    'Edit any cell. Check highlighted values against the image.';
  if (!enabled) return;
  cuts.forEach((cut,i)=>{
    const button=document.createElement('button');
    button.style.left=(100*cut)+'%';
    button.setAttribute('aria-label','Remove divider '+(i+1));
    button.onkeydown=e=>{
      if (!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const x=cut+(e.key==='ArrowLeft'?-.01:.01);
      if(x<=(cuts[i-1]??0)+.015 || x>=(cuts[i+1]??1)-.015)return;
      const next=cuts.slice();next[i]=x;changeCuts(next);
      el('lines').children[i].focus({preventScroll:true});
    };
    button.onclick=()=>changeCuts(cuts.filter((_,j)=>j!==i));
    el('lines').append(button);
  });
}
function changeCuts(next) {
  if(dirty && !confirm('Rebuilding the table will discard your cell edits. Continue?'))return;
  cuts=next;render();
}
function render() {
  dirty=false;message();
  const grid=columns(base.rows,cuts);
  const n=cuts.length+1;
  const t=el('table');t.replaceChildren();
  t.style.minWidth=(43+n*134)+'px';
  let uncertain=0;
  grid.forEach((row,i)=>{
    const tr=t.insertRow();
    const th=document.createElement('th');th.scope='row';th.textContent=i+1;tr.append(th);
    row.forEach(({text,uncertain:check},j)=>{
      const input=document.createElement('input');
      input.type='text';input.value=text;input.spellcheck=false;
      input.setAttribute('aria-label','Row '+(i+1)+', column '+(j+1));
      if(check){input.className='st-check';input.title='Check recognition';uncertain++}
      input.oninput=()=>{input.className='';input.title='';dirty=true;message()};
      input.onkeydown=e=>{
        if(e.key==='Enter'){
          e.preventDefault();
          t.rows[i+(e.shiftKey?-1:1)]?.cells[j+1].firstChild.focus();
        }
      };
      tr.insertCell().append(input);
    });
  });
  el('info').textContent=grid.length+(grid.length===1?' row':' rows')+' × '+n+(n===1?' column':' columns');
  el('preview').scrollTop=0;
  openAdjust(adjusting);
  if(!adjusting && !uncertain)el('help').textContent='Click any cell to edit. Check the numbers before exporting.';
  if(n===1)message('Only one column detected. Use Adjust columns to add a divider.');
}
function output(format) {
  return exportGrid([...el('table').rows].map(r=>[...r.querySelectorAll('input')].map(i=>i.value)),format);
}
async function copy(format) {
  const text=output(format);
  const id=sequence;
  try {
    await navigator.clipboard.writeText(text);
    if(id===sequence)message(format==='md'?'Markdown copied.':'Table copied. Paste into your spreadsheet.');
  } catch {
    if(id!==sequence)return;
    message('Select and copy the text below with ⌘C or Ctrl+C.');
    el('manual').value=text;el('manual').hidden=false;el('manual').select();
  }
}
el('csv').onclick=()=>{
  const url=URL.createObjectURL(new Blob(['\uFEFF',output('csv')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.download='Copyshape-table.csv';a.href=url;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  message('CSV download requested.');
};
el('copy').onclick=()=>copy('tsv');
el('md').onclick=()=>copy('md');
el('undo').onclick=()=>changeCuts(base.cuts.slice());
el('adjust').onclick=()=>{
  message();openAdjust(!adjusting);
  if(adjusting)el('preview').scrollTo(0,0);
};
src.onclick=e=>{
  if(!adjusting)return;
  const bounds=src.getBoundingClientRect();
  const x=(e.clientX-bounds.left)/bounds.width;
  splitAt(x);
};
el('add').onclick=()=>{
  const edges=[0,...cuts,1];
  const gaps=edges.slice(1).map((end,i)=>({width:end-edges[i],mid:(end+edges[i])/2}));
  const widest=gaps.sort((a,b)=>b.width-a.width)[0];
  splitAt(widest.mid);
  const idx=cuts.indexOf(widest.mid);
  if(idx>=0)el('lines').children[idx].focus();
};
function splitAt(x) {
  if(cuts.length>=39 || (cuts.length+2)*base.rows.length>5000)return message('Column limit reached. Try a smaller table.',true);
  if(x<.01 || x>.99 || cuts.some(c=>Math.abs(c-x)<.018))return;
  changeCuts([...cuts,x].sort((a,b)=>a-b));
}
el('cancel').onclick=el('clear').onclick=resetPage;
el('pick').onclick=()=>el('file').click();
el('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)convert(f)};
el('try').onclick=()=>convert(null);
document.addEventListener('paste',e=>{
  if(phase!=='start' || e.target.closest('input,textarea,[contenteditable]'))return;
  const file=Array.from(e.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'));
  if(file){e.preventDefault();root.scrollIntoView({block:'start'});convert(file)}
});
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(phase==='start')root.classList.add('st-over');
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)root.classList.remove('st-over')});
document.addEventListener('drop',e=>{
  root.classList.remove('st-over');
  if(!e.dataTransfer.files.length)return;
  e.preventDefault();
  root.scrollIntoView({block:'start'});
  if(phase==='result')return message('Choose New image before replacing this table.');
  if(phase!=='start')return;
  if(e.dataTransfer.files.length!==1)return message('Choose one image at a time.',true);
  convert(e.dataTransfer.files[0]);
});
if(/Mac|iPhone|iPad/.test(navigator.platform))el('key').textContent='⌘V';
sample();
el('try').disabled=el('pick').disabled=false;
