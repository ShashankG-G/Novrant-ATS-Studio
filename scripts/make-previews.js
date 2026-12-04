'use strict';
/** Renders one preview image per layout (from a fictional sample persona) for the template gallery. Output: app/renderer/img/tpl-<layout>.webp */
const fs = require('fs'); const path = require('path'); const os = require('os'); const { execFileSync } = require('child_process');
const { extractFile } = require('../engine/extract'); const { idealText } = require('../engine/sim'); const R = require('../engine/rebuild'); const render = require('../engine/render'); const TPL = require('../engine/templates'); const { writePersonas } = require('../tests/fixtures/personas');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')); const list = await writePersonas(tmp); const src = list.find((p) => /data-sci/.test(p.id || p.file)) || list[0];
  const model = R.buildModel(idealText(await extractFile(src.file))); console.log('persona:', model.name);
  const layouts = Object.keys(TPL.LAYOUTS); const palettes = Object.keys(TPL.PALETTES); const out = path.join(__dirname, '..', 'app', 'renderer', 'img'); fs.mkdirSync(out, { recursive: true });
  for (let i = 0; i < layouts.length; i++) {
    const id = `${layouts[i]}-${palettes[i % palettes.length]}`; const w = await render.writeAll(model, tmp, 'pv' + i, { template: id, country: 'standard', personal: {} });
    execFileSync('pdftoppm', ['-r', '70', '-f', '1', '-l', '1', '-png', '-singlefile', w.files.pdf, path.join(tmp, 'pg' + i)]);
    execFileSync('python3', ['-c', `from PIL import Image;im=Image.open('${path.join(tmp, 'pg' + i)}.png').convert('RGB');im=im.crop((0,0,im.width,int(im.height*0.56)));im.save('${path.join(out, 'tpl-' + layouts[i])}.webp','WEBP',quality=78,method=6)`]); console.log('ok', id);
  }
})().catch((e) => { console.error(e); process.exit(1); });
