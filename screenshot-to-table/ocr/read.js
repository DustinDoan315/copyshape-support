'use strict';
// Each task gets an isolated worker. Only the engine and the selected language are fetched.
importScripts('tesseract-core-lstm.js');

async function language(name) {
  const response = await fetch(name === 'vie' ? 'vie.traineddata.gz' : 'eng.traineddata.gz');
  if (!response.ok) throw Error('Model unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

onmessage = async ({data}) => {
  let stage = 'load';
  try {
    const lang = data.lang === 'vie' ? 'vie' : 'eng';
    const [engine, model] = await Promise.all([TesseractCore(), language(lang)]);
    engine.FS.writeFile('/' + lang + '.traineddata', model);
    const api = new engine.TessBaseAPI();
    if (api.Init(null, lang, 1, undefined) !== 0) throw Error('Model failed');
    postMessage({stage:'reading'});
    stage = 'read';
    engine.FS.writeFile('/input', new Uint8Array(data.file));
    if (api.SetImageFile(1, 0)) throw Error('Unreadable');
    api.SetVariable('user_defined_dpi', '220');
    // A single text block keeps sparse numeric columns on the same line.
    api.SetVariable('tessedit_pageseg_mode', '6');
    api.Recognize(null);
    let tsv = api.GetTSVText();
    if (!/^5\t/m.test(tsv)) {
      api.SetVariable('tessedit_pageseg_mode', '11');
      api.SetImageFile(1, 0);
      api.Recognize(null);
      tsv = api.GetTSVText();
    }
    postMessage({tsv});
  } catch {
    postMessage({error:stage});
  }
};
