// Derive rows from word baselines rather than relying on OCR block order.
export function layout(tsv, width, padding) {
  const words = [];
  for (const line of tsv.split('\n')) {
    const f = line.split('\t');
    if (f[0] !== '5') continue;
    const [x,y,w,h,confidence] = f.slice(6,11).map(Number);
    const text = f.slice(11).join(' ').trim();
    if (!text || !w || !h || (/^[|¦]$/.test(text) && w < h / 4)) continue;
    words.push({x, end:x+w, mid:x+w/2, y:y+h/2, h, text, confidence});
  }
  if (!words.length) throw Error('No readable text. Crop around the table and try a clearer screenshot.');
  if (words.length > 4500) throw Error('Too much text. Try a smaller section of the table.');
  words.sort((a,b)=>a.y-b.y);
  const rows = [];
  const height = words.map(w=>w.h).sort((a,b)=>a-b)[Math.floor(words.length/2)];
  for (const word of words) {
    let row = rows.at(-1);
    if (!row || word.y-row.y > Math.max(height*.58, word.h*.46)) {
      row = {y:word.y, words:[]};
      rows.push(row);
    }
    row.words.push(word);
    row.y += (word.y-row.y)/row.words.length;
  }

  // A gutter needs votes from distinct rows. Remove used gaps after each
  // split so a blank cell cannot create a series of artificial columns.
  let gaps = [];
  const ink = new Int32Array(width+padding*2+2);
  for (const {words} of rows) {
    words.sort((a,b)=>a.x-b.x);
    words.forEach((word,i)=>{
      ink[word.x]++; ink[word.end]--;
      const left = words[i-1]?.end;
      if (word.x-left > height*.88) gaps.push([left,word.x]);
    });
  }
  for (let x=1;x<ink.length;x++) ink[x]+=ink[x-1];
  const cuts = [];
  const quorum = Math.max(1,Math.ceil(rows.length*.44));
  while (gaps.length && cuts.length < 39) {
    const support = new Int32Array(ink.length);
    const margin = Math.floor(height*.21);
    for (const [a,b] of gaps) {
      support[a+margin]++; support[b-margin]--;
    }
    let n=0, best=quorum-1, start=-1, end=-1, run=-1;
    for (let x=0;x<support.length;x++) {
      n+=support[x];
      const score=n-ink[x]*2;
      if (score<quorum || score<best) {run=-1;continue}
      if (score>best || run<0) run=x;
      if (score>best || x-run>end-start || start<0) {
        best=score; start=run; end=x;
      }
    }
    if (start<0) break;
    const cut=(start+end)/2;
    cuts.push((cut-padding)/width);
    gaps=gaps.filter(([a,b])=>a>cut || b<cut);
  }
  for (const word of words) word.mid=(word.mid-padding)/width;
  return {rows:rows.map(r=>r.words),cuts:cuts.sort((a,b)=>a-b)};
}

export function columns(rows,cuts) {
  return rows.map(words=>{
    const cells = Array.from({length:cuts.length+1},()=>({text:'',uncertain:false}));
    for (const word of words) {
      let col=0;
      while (word.mid>cuts[col]) col++;
      const cell=cells[col];
      cell.text += (cell.text?' ':'') + word.text;
      cell.uncertain ||= word.confidence < 65;
    }
    return cells;
  });
}

// Ensure formula-like OCR strings remain text in spreadsheet apps.
export function exportGrid(values, format) {
  const rows=values.map(row=>row.map(v=>v.replace(/[\r\n\t]+/g,' ').trim()));
  if (format==='md') {
    const line=row=>'| '+row.map(s=>s.replace(/[\\|`*_<>]/g,'\\$&')).join(' | ')+' |';
    return [line(rows[0]),line(rows[0].map(()=>'---')),...rows.slice(1).map(line)].join('\n');
  }
  const safe = s => /^[=+@\-＝＋－＠]/u.test(s.normalize('NFKC').trimStart()) &&
    !/^[+-]?(?:\d[\d,.]*|\.\d+)%?$/.test(s) ? "'"+s : s;
  const csv = format==='csv';
  return rows.map(row=>row.map(value=>{
    const s=safe(value);
    if(csv) return '"'+s.replace(/"/g,'""')+'"';
    return s.startsWith('"') ? "'"+s : s;
  }).join(csv?',':'\t')).join(csv?'\r\n':'\n');
}
