// contenido.js → capitulo.html (Chrome lo imprime en PDF A4)
const fs = require('fs'), path = require('path')
const C = require('./contenido.js'), { LOGO, LOGO_C } = require('./chat.js')
const img = n => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'img', n + '.png')).toString('base64')
const f = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
const lista = l => '<ul>' + l.map(x => `<li>${f(x)}</li>`).join('') + '</ul>'
let nh = 0
const bloque = b => {
  switch (b.t) {
    case 'h1': return `<h1 class="${b.salto ? 'salto' : ''}"><i>${String(++nh).padStart(2, '0')}</i>${f(b.x)}</h1>`
    case 'h2': return `<h2>${f(b.x)}</h2>`
    case 'p': return `<p>${f(b.x)}</p>`
    case 'lista': return lista(b.l)
    case 'nota': return `<div class="nota ${b.tipo}">${f(b.x)}</div>`
    case 'dos': return `<div class="dos"><div class="cj a"><h3>${f(b.a.h)}</h3>${lista(b.a.l)}</div><div class="cj b"><h3>${f(b.b.h)}</h3>${lista(b.b.l)}</div></div>`
    case 'img': return `<div class="fig"><img src="${img(b.img)}" style="width:${b.ancho}mm"></div>`
    case 'tabla': return `<table><colgroup>${b.anchos.map(a => `<col style="width:${a}%">`).join('')}</colgroup><thead><tr>${b.cab.map(c => `<th>${f(c)}</th>`).join('')}</tr></thead><tbody>${b.filas.map(r => `<tr>${r.map(c => `<td>${f(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    case 'lado': return `<div class="lado"><div class="tx">${b.pasos ? '<ol>' + b.pasos.map(x => `<li>${f(x)}</li>`).join('') + '</ol>' : b.partes.map(p => `<h3>${f(p.h)}</h3>${p.x ? `<p>${f(p.x)}</p>` : ''}${p.l ? lista(p.l) : ''}`).join('')}</div><img src="${img(b.img)}" style="width:${b.ancho}mm"></div>`
    case 'hoja': return `<section class="hoja"><div class="hcab"><span>${LOGO}</span><div><small>URBIS GROUP</small><b>${f(b.titulo)}</b></div></div>
      <div class="hrel">${b.items.map(([a, c]) => `<div><b>${f(a)}</b><span>${f(c)}</span></div>`).join('')}</div>
      <h4>Responde así</h4><div class="hfr">${b.frases.map(x => `<span>${f(x)}</span>`).join('')}</div><p class="hpie">${f(b.pie)}</p><p class="hbot">@UrbisAgenteBot</p></section>`
  }
  throw new Error('bloque ' + b.t)
}
const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${C.titulo} — ${C.manual}</title><style>
@page{size:A4;margin:19mm 17mm 18mm}@page:first{margin:0}
*{box-sizing:border-box}body{margin:0;font-family:'Segoe UI','Segoe UI Emoji',sans-serif;font-size:11pt;line-height:1.5;color:#222b1d}
.port{width:210mm;height:296.5mm;background:radial-gradient(130mm 120mm at 50% 34%,#3a5030,#1f2c1a);color:#f4f7f0;display:flex;flex-direction:column;justify-content:space-between;padding:26mm 24mm 22mm;break-after:page}
.port svg{width:36mm;margin-left:-4mm}.port .m{font-size:13pt;letter-spacing:.5px;color:#c3d1b4;margin:0}.port h1{font-size:44pt;line-height:1.08;margin:5mm 0 6mm;font-weight:700;border:0;color:#fff;padding:0}
.port .s{font-size:14pt;color:#dbe5cf;max-width:125mm;line-height:1.5;margin:0}.port .pie{display:flex;justify-content:space-between;border-top:1px solid #5f7552;padding-top:5mm;font-size:11pt;color:#c3d1b4}
h1{font-size:20pt;line-height:1.2;margin:9mm 0 4mm;color:#22301d;font-weight:700;display:flex;gap:4mm;align-items:baseline;border-bottom:2px solid #cfdac3;padding-bottom:2.5mm;break-after:avoid}
h1 i{font-style:normal;color:#8C9B7A;font-size:14pt}h1.salto{break-before:page;margin-top:0}
h2{font-size:14pt;margin:7mm 0 2mm;color:#3B4A32;break-after:avoid}h3{font-size:11.5pt;margin:0 0 1mm;color:#3B4A32}p{margin:0 0 3mm}
ul{margin:0 0 3mm;padding-left:5.5mm}li{margin:0 0 1.2mm}ol{margin:0;padding:0;list-style:none;counter-reset:n}
ol li{counter-increment:n;position:relative;padding:0 0 4mm 12mm;min-height:11mm}ol li:before{content:counter(n);position:absolute;left:0;top:0;width:8mm;height:8mm;border-radius:50%;background:#3B4A32;color:#fff;font-weight:700;text-align:center;line-height:8mm;font-size:11pt}
.dos{display:grid;grid-template-columns:1fr 1fr;gap:5mm;margin:4mm 0}.cj{border-radius:3mm;padding:4.5mm 5mm 3mm}.cj.a{background:#e9efe1}.cj.b{background:#fdf2dd}.cj h3{margin-bottom:2mm}
.nota{border-radius:2.5mm;padding:3.2mm 4.5mm;margin:3.5mm 0;break-inside:avoid}.nota.ok{background:#e3f1da;border-left:1.6mm solid #5b9a43}.nota.aviso{background:#fdf2dd;border-left:1.6mm solid #d9a441}
table{width:100%;border-collapse:collapse;margin:3mm 0 4mm;font-size:10.5pt}thead{display:table-header-group}th{background:#3B4A32;color:#fff;text-align:left;padding:2.2mm 3mm;font-weight:600}td{padding:2.1mm 3mm;border-bottom:1px solid #dbe3d1;vertical-align:top}tr{break-inside:avoid}tbody tr:nth-child(even) td{background:#f6f9f2}
.lado{display:flex;gap:8mm;align-items:flex-start;margin:4mm 0 6mm;break-inside:avoid}.lado .tx{flex:1}.lado img{flex:none;border-radius:3mm}.lado h3{margin-top:3.5mm}.lado h3:first-child{margin-top:0}.lado p{margin-bottom:1.5mm}
.fig{text-align:center;margin:3mm 0 4mm;break-inside:avoid}
.hoja{break-before:page;background:#22301d;color:#f4f7f0;border-radius:6mm;padding:12mm 11mm 9mm;height:252mm;display:flex;flex-direction:column}
.hcab{display:flex;gap:6mm;align-items:center;margin-bottom:7mm}.hcab svg{width:21mm;margin-top:6mm}.hcab small{letter-spacing:2px;color:#b9c9a4;font-size:10pt;display:block}.hcab b{font-size:25pt;line-height:1.1}
.hrel{display:grid;grid-template-columns:1fr 1fr;gap:3.5mm}.hrel div{background:#33452b;border-radius:3mm;padding:4mm 5mm}.hrel b{display:block;font-size:15pt;color:#ffe2ad}.hrel span{font-size:12pt}
.hoja h4{font-size:15pt;margin:8mm 0 3.5mm;color:#b9c9a4}.hfr{display:flex;flex-wrap:wrap;gap:3mm}.hfr span{background:#d3efb9;color:#1c2418;border-radius:4mm 4mm 1mm 4mm;padding:2.6mm 5mm;font-size:13pt;font-weight:600}
.hpie{margin:auto 0 3mm;font-size:11.5pt;color:#dbe5cf;border-top:1px solid #5f7552;padding-top:5mm}.hbot{font-size:17pt;font-weight:700;margin:0;color:#ffe2ad}
</style></head><body>
<div class="port">${LOGO.replace('0 0 100 100', '0 0 100 70')}<div><p class="m">${C.manual}</p><h1>${C.titulo}</h1><p class="s">Cómo el asistente de Urbis te acompaña de las 7:30 de la mañana a las 6 de la tarde, y qué responderle.</p></div><div class="pie"><span>${C.edicion}</span><span>${C.capitulo}</span><span>${C.fecha}</span></div></div>
${C.bloques.map(bloque).join('\n')}
</body></html>`
fs.writeFileSync(path.join(__dirname, 'capitulo.html'), html)
