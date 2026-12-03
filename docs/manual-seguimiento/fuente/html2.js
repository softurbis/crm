// node html2.js <edicion> [paginas.json] → <edicion>.html
const fs = require('fs'), path = require('path')
const { edicion } = require('./ediciones.js'), { LOGO } = require('./chat.js')
const E = edicion(process.argv[2]); const PAG = process.argv[3] ? JSON.parse(fs.readFileSync(path.join(__dirname, process.argv[3]))) : {}
const dim = n => { const b = fs.readFileSync(path.join(__dirname, 'img2', n + '.png')); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } }
const cache = {}
const jpg = n => cache[n] || (cache[n] = fs.readFileSync(path.join(__dirname, 'jpg2', n + '.jpg')).toString('base64'))
const img = (n, mm, maxH = 205) => { const d = dim(n); const w = Math.min(mm, maxH * d.w / d.h); return `<img src="data:image/jpeg;base64,${jpg(n)}" style="width:${w.toFixed(1)}mm">` }
const f = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(\d{1,2}:\d\d) ([ap])\. m\./g, '<span class="nw">$1 $2. m.</span>')
const lista = l => '<ul>' + l.map(x => `<li>${f(x)}</li>`).join('') + '</ul>'
const pasos = l => '<ol>' + l.map(x => `<li>${f(x)}</li>`).join('') + '</ol>'
const clave = (l, una) => `<div class="clave${una ? ' una' : ''}">${l.map(([n, x]) => `<div><i>${n}</i><span>${f(x)}</span></div>`).join('')}</div>`
function bloque(b) {
  switch (b.t) {
    case 'h2': return `<h2 class="${b.salto ? 'salto' : ''}">${f(b.x)}</h2>`
    case 'p': return `<p>${f(b.x)}</p>`
    case 'lista': return lista(b.l)
    case 'pasos': return pasos(b.l)
    case 'clave': return clave(b.l)
    case 'nota': return `<div class="nota ${b.tipo}">${f(b.x)}</div>`
    case 'dos': return `<div class="dos"><div class="cj a"><h3>${f(b.a.h)}</h3>${lista(b.a.l)}</div><div class="cj b"><h3>${f(b.b.h)}</h3>${lista(b.b.l)}</div></div>`
    case 'img': return `<div class="fig">${img(b.img, b.ancho)}</div>`
    case 'trio': return `<div class="trio">${b.imgs.map((n, i) => `<figure>${img(n, b.imgs.length === 2 ? 70 : 56, 92)}<figcaption>${f(b.pies[i])}</figcaption></figure>`).join('')}</div>`
    case 'tabla': return `<table><colgroup>${b.anchos.map(a => `<col style="width:${a}%">`).join('')}</colgroup><thead><tr>${b.cab.map(c => `<th>${f(c)}</th>`).join('')}</tr></thead><tbody>${b.filas.map(r => `<tr>${r.map(c => `<td>${f(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    case 'lado': {
      const tx = b.pasos ? pasos(b.pasos) : b.clave ? clave(b.clave, true) : b.partes.map(p => `<h3>${f(p.h)}</h3>${p.x ? `<p>${f(p.x)}</p>` : ''}${p.l ? lista(p.l) : ''}`).join('')
      return `<div class="lado"><div class="tx">${tx}</div>${img(b.img, b.ancho, b.alto || 200)}</div>`
    }
    case 'hoja': return `<section class="hoja"><div class="hcab"><span>${LOGO}</span><div><small>URBIS GROUP</small><b>${f(b.titulo)}</b></div></div><div class="hrel">${b.items.map(([a, c]) => `<div><b>${f(a)}</b><span>${f(c)}</span></div>`).join('')}</div><h4>${f(b.sub)}</h4><div class="hfr">${b.frases.map(x => `<span>${f(x)}</span>`).join('')}</div><p class="hpie">${f(b.pie)}</p><p class="hbot">@UrbisAgenteBot</p></section>`
  }
  throw new Error('bloque ' + b.t)
}
const ficha = c => c.ficha ? `<div class="ficha"><div><b class="ti">Para qué sirve</b>${f(c.ficha.para)}</div><div><b class="ti">Quién lo usa</b>${f(c.ficha.quien)}</div><div><b class="ti">Dónde está</b>${f(c.ficha.donde)}</div></div>` : ''
const video = c => c.video ? `<p class="vid">🎬 Video ${c.video}: ${E.VIDEO[c.video]}</p>` : ''
const num = i => String(i + 1).padStart(2, '0')
const cap = (c, i) => `<h1><i>${num(i)}</i><span>${f(c.t)}</span></h1>${ficha(c)}${video(c)}${c.b.map(bloque).join('\n')}`
const toc = `<section class="toc"><h1 class="t0"><span>Contenido</span></h1>${E.caps.map((c, i) => `<div><i>${num(i)}</i><span>${f(c.t)}</span><u></u><b>${PAG[i] || ''}</b></div>`).join('')}<div><i></i><span>${f(E.hoja.x)} (para imprimir o fijar)</span><u></u><b>${PAG.hoja || ''}</b></div></section>`
const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${E.titulo} — ${E.edicion}</title><style>${fs.readFileSync(path.join(__dirname, 'estilo.css'), 'utf8')}</style></head><body>
<div class="port">${LOGO.replace('0 0 100 100', '0 0 100 70')}<div><p class="m">URBIS GROUP · Urbis Control</p><h1>${E.titulo}</h1><p class="s">${E.sub}</p><span class="e">${E.edicion}</span></div><div class="pie"><span>${E.nota}</span><span style="white-space:nowrap">${E.fecha}</span></div></div>
${toc}
${E.caps.map(cap).join('\n')}
${bloque(E.hoja)}
</body></html>`
fs.writeFileSync(path.join(__dirname, E.clave + '.html'), html); console.log(E.caps.length, 'capítulos')
