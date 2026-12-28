'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const output = byId('sample-output');
  const canvas = byId('source');
  const format = byId('format');
  const page = byId('page');
  const rows = [output.value, byId('next-page')?.textContent];
  const table = rows[0].includes('\t');
  const code = format.options[0].text === 'Python';
  const status = byId('status');
  const original = byId('copy').textContent;
  function show() {
    const raw = rows[page?.selectedIndex || 0];
    const lines = raw.split('\n');
    const data = lines.map(s => s.split('\t'));
    const md = cells => '| ' + cells.join(' | ') + ' |';
    const markdown = table ? [md(data[0]), md(data[0].map(() => '---')), ...data.slice(1).map(md)].join('\n')
      : code ? '```python\n' + raw + '\n```' : raw;
    output.value = [raw, markdown][format.selectedIndex];
    status.textContent = '';
    byId('copy').textContent = format.selectedIndex ? 'Copy Markdown' : original;
    if (page) byId('filename').textContent = 'Invoice scan · page ' + (page.selectedIndex + 1);
    const ctx = canvas.getContext('2d');
    const paper = page || (!table && !code);
    ctx.fillStyle = paper ? '#fffdf7' : '#101e3b';
    ctx.fillRect(0,0,1200,540);
    ctx.textBaseline = 'middle';
    data.forEach((cells,i) => {
      const y = code ? 75 + i*78 : 91 + i*119;
      ctx.font = code ? '36px monospace' : table && !i ? 'bold 50px sans-serif' : '48px sans-serif';
      ctx.fillStyle = paper ? '#162242' : code && (i===0 || i===5) ? '#7ce2cf' : table && !i ? '#96bfff' : '#fff';
      cells.forEach((value,j) => ctx.fillText(value,[52,500,825][j],y,table ? 319 : 1096));
      if (table && i<3) {
        ctx.fillStyle = paper ? '#d5d8dc' : '#42567b';
        ctx.fillRect(52,y+56,1095,2);
      }
    });
  }
  byId('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = 'Copied. Paste with ⌘V.';
    } catch {
      output.focus();
      output.select();
      status.textContent = 'Selected. Press ⌘C to copy.';
    }
  });
  byId('save').addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = 'Copyshape-' + byId('filename').textContent.replace(/\.png$/,'').replace(/[^a-z0-9]+/gi,'-') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  });
  format.addEventListener('change',show);
  page?.addEventListener('change',show);
  show();
})();
