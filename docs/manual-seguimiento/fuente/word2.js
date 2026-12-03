// node word2.js <edicion> → Word editable (A4) con los mismos textos e imágenes que el PDF
const fs = require('fs'), path = require('path')
const D = require(require.resolve('docx', { paths: ['C:/Claude/Projects/Sistema CRM/crm', process.cwd()] }))
const E = require('./ediciones.js').edicion(process.argv[2])
const FN = 'Segoe UI', VERDE = '3B4A32', OSC = '22301D', SALV = '8C9B7A', NAR = 'D2602A'
const ANCHO = 9978
const jpg = n => fs.readFileSync(path.join(__dirname, 'jpg2', n + '.jpg'))
const dim = n => { const b = fs.readFileSync(path.join(__dirname, 'img2', n + '.png')); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } }
const imagen = (n, mm, maxH = 190) => { const d = dim(n), m = Math.min(mm, maxH * d.w / d.h), w = Math.round(m / 25.4 * 96); return new D.ImageRun({ type: 'jpg', data: jpg(n), transformation: { width: w, height: Math.round(w * d.h / d.w) }, altText: { name: n, title: n, description: 'Pantalla de ejemplo: ' + n } }) }
const runs = (s, o = {}) => String(s).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(x => x.startsWith('**') ? new D.TextRun({ text: x.slice(2, -2), bold: true, ...o }) : new D.TextRun({ text: x, ...o }))
const P = (s, o = {}, r = {}) => new D.Paragraph({ spacing: { after: 120, line: 276 }, ...o, children: runs(s, r) })
const vineta = l => l.map(x => new D.Paragraph({ numbering: { reference: 'v', level: 0 }, spacing: { after: 60, line: 268 }, children: runs(x) }))
const SIN = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
const sinB = { top: SIN, bottom: SIN, left: SIN, right: SIN, insideHorizontal: SIN, insideVertical: SIN }
const celda = (ch, w, o = {}) => new D.TableCell({ width: { size: w, type: D.WidthType.DXA }, margins: { top: 80, bottom: 80, left: 140, right: 140 }, children: ch, ...o })
const tabla = (cols, rows, o = {}) => new D.Table({ width: { size: cols.reduce((a, b) => a + b), type: D.WidthType.DXA }, columnWidths: cols, rows, ...o })
const fondo = c => ({ shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: c } })
const aire = (n = 80) => new D.Paragraph({ spacing: { before: 0, after: n, line: 120, lineRule: D.LineRuleType.EXACT }, children: [] })
let nPasos = 0
const pasos = l => { nPasos++; return l.map(x => new D.Paragraph({ numbering: { reference: 'pasos', level: 0, instance: nPasos }, spacing: { after: 110, line: 268 }, children: runs(x) })) }
const unaClave = ([n, x]) => new D.Paragraph({ spacing: { after: 70, line: 264 }, indent: { left: 440, hanging: 440 }, tabStops: [{ type: D.TabStopType.LEFT, position: 440 }], children: [new D.TextRun({ text: ' ' + n + ' ', bold: true, color: 'FFFFFF', size: 18, shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: NAR } }), new D.TextRun({ text: '\t' }), ...runs(x)] })
function bloque(b) {
  switch (b.t) {
    case 'h2': return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs(b.x) })]
    case 'p': return [P(b.x)]
    case 'lista': return vineta(b.l)
    case 'pasos': return pasos(b.l)
    case 'clave': { const m = Math.ceil(b.l.length / 2), w = ANCHO / 2; const cel = l => celda(l.length ? l.map(unaClave) : [aire(10)], w, { margins: { top: 20, bottom: 20, left: 0, right: 160 } }); return [tabla([w, w], [new D.TableRow({ cantSplit: true, children: [cel(b.l.slice(0, m)), cel(b.l.slice(m))] })], { borders: sinB }), aire(100)] }
    case 'nota': { const ok = b.tipo === 'ok'; const bd = { style: D.BorderStyle.SINGLE, size: 24, color: ok ? '5B9A43' : 'D9A441', space: 8 }; return [new D.Paragraph({ keepLines: true, spacing: { before: 140, after: 140, line: 268 }, indent: { left: 160, right: 100 }, border: { left: bd }, ...fondo(ok ? 'E3F1DA' : 'FDF2DD'), children: runs(b.x) })] }
    case 'dos': { const w = ANCHO / 2; return [tabla([w, w], [new D.TableRow({ cantSplit: true, children: [[b.a, 'E9EFE1'], [b.b, 'FDF2DD']].map(([x, c]) => celda([P(x.h, { spacing: { after: 80 } }, { bold: true, color: VERDE, size: 23 }), ...vineta(x.l)], w, { ...fondo(c), margins: { top: 140, bottom: 100, left: 200, right: 160 } })) })], { borders: sinB }), aire(120)] }
    case 'img': return [new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { before: 80, after: 140 }, children: [imagen(b.img, Math.min(b.ancho, 168))] })]
    case 'trio': { const n = b.imgs.length, w = Math.floor(ANCHO / n); return [tabla(Array(n).fill(w), [new D.TableRow({ cantSplit: true, children: b.imgs.map((x, i) => celda([new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [imagen(x, n === 2 ? 68 : 52, 88)] }), P(b.pies[i], { alignment: D.AlignmentType.CENTER, spacing: { before: 40, after: 0 } }, { size: 18, color: '4C5844' })], w, { margins: { top: 40, bottom: 40, left: 60, right: 60 } })) })], { borders: sinB }), aire(100)] }
    case 'tabla': { const cols = b.anchos.map(a => Math.round(ANCHO * a / 100)); cols[cols.length - 1] = ANCHO - cols.slice(0, -1).reduce((x, y) => x + y, 0); const l = { style: D.BorderStyle.SINGLE, size: 4, color: 'DBE3D1' }
      return [tabla(cols, [new D.TableRow({ tableHeader: true, cantSplit: true, children: b.cab.map((c, i) => celda([P(c, { spacing: { after: 0 } }, { bold: true, color: 'FFFFFF', size: 20 })], cols[i], fondo(VERDE))) }),
        ...b.filas.map((r, k) => new D.TableRow({ cantSplit: true, children: r.map((c, i) => celda([P(c, { spacing: { after: 0, line: 256 } }, { size: 20 })], cols[i], { margins: { top: 60, bottom: 60, left: 120, right: 100 }, ...(k % 2 ? fondo('F6F9F2') : {}) })) }))],
      { borders: { top: l, bottom: l, left: SIN, right: SIN, insideHorizontal: l, insideVertical: SIN } }), aire(140)] }
    case 'lado': { const d = dim(b.img), mm = Math.min(b.ancho, 180 * d.w / d.h), wi = Math.round((mm + 4) / 25.4 * 1440), wt = ANCHO - wi
      const tx = b.pasos ? pasos(b.pasos) : b.clave ? b.clave.map(unaClave) : b.partes.flatMap(p => [new D.Paragraph({ heading: D.HeadingLevel.HEADING_3, children: runs(p.h) }), ...(p.x ? [P(p.x)] : []), ...(p.l ? vineta(p.l) : [])])
      return [tabla([wt, wi], [new D.TableRow({ cantSplit: true, children: [celda(tx, wt, { margins: { top: 40, bottom: 40, left: 0, right: 200 } }), celda([new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [imagen(b.img, mm, 180)] })], wi, { margins: { top: 40, bottom: 40, left: 0, right: 0 } })] })], { borders: sinB }), aire(120)] }
    case 'hoja': { const w = ANCHO / 2, par = []; for (let i = 0; i < b.items.length; i += 2) par.push(b.items.slice(i, i + 2)); const bl = { style: D.BorderStyle.SINGLE, size: 24, color: 'FFFFFF' }
      return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: true, children: runs(b.x) }), P(b.titulo, { spacing: { after: 160 } }, { bold: true, size: 40, color: OSC }),
        tabla([w, w], par.map(f => new D.TableRow({ cantSplit: true, children: f.map(([a, c]) => celda([P(a, { spacing: { after: 20 } }, { bold: true, size: 28, color: OSC }), P(c, { spacing: { after: 0 } })], w, fondo('E9EFE1'))) })), { borders: { ...sinB, insideHorizontal: bl, insideVertical: bl } }),
        new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs(b.sub) }),
        ...b.frases.map(x => new D.Paragraph({ numbering: { reference: 'v', level: 0 }, spacing: { after: 60 }, children: [new D.TextRun({ text: x, bold: true, size: 24 })] })),
        P(b.pie, { spacing: { before: 240, after: 120 } }), P('@UrbisAgenteBot', {}, { bold: true, size: 30, color: VERDE })] }
  }
  throw new Error('bloque ' + b.t)
}
const num = i => String(i + 1).padStart(2, '0')
const ficha = c => { if (!c.ficha) return []; const w = [3520, 3420, ANCHO - 6940]; const bl = { style: D.BorderStyle.SINGLE, size: 18, color: 'FFFFFF' }
  return [tabla(w, [new D.TableRow({ cantSplit: true, children: [['PARA QUÉ SIRVE', c.ficha.para], ['QUIÉN LO USA', c.ficha.quien], ['DÓNDE ESTÁ', c.ficha.donde]].map(([h, x], i) => celda([P(h, { spacing: { after: 20 } }, { bold: true, size: 16, color: VERDE }), P(x, { spacing: { after: 0, line: 252 } }, { size: 19 })], w[i], fondo('EEF3E8'))) })], { borders: { ...sinB, insideVertical: bl } }), aire(100)] }
const video = c => c.video ? [P('🎬 Video ' + c.video + ': ' + E.VIDEO[c.video], { spacing: { after: 140 } }, { bold: true, color: NAR, size: 20 })] : []
const cap = (c, i) => [new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: true, border: { bottom: { style: D.BorderStyle.SINGLE, size: 10, color: 'CFDAC3', space: 4 } }, children: [new D.TextRun({ text: num(i) + '  ' + c.t })] }), ...ficha(c), ...video(c), ...c.b.flatMap(bloque)]
const port = [
  new D.Paragraph({ spacing: { before: 2800, after: 120 }, children: [new D.TextRun({ text: 'URBIS GROUP · Urbis Control', size: 26, color: SALV })] }),
  new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: runs(E.titulo) }),
  P(E.sub, { spacing: { after: 300, line: 312 } }, { size: 28, color: '4C5844' }),
  P(E.edicion, { spacing: { after: 4000 } }, { bold: true, size: 34, color: NAR }),
  new D.Paragraph({ border: { top: { style: D.BorderStyle.SINGLE, size: 8, color: 'CFDAC3', space: 10 } }, children: [new D.TextRun({ text: E.nota + '   ·   ' + E.fecha, color: VERDE, size: 20 })] }),
  new D.Paragraph({ children: [new D.PageBreak()] }),
  P('Contenido', { spacing: { after: 160 } }, { bold: true, size: 40, color: OSC }),
  new D.TableOfContents('Contenido', { hyperlink: true, headingStyleRange: '1-1' }),
]
const h = (size, before, after, color) => ({ run: { font: FN, size, bold: true, color }, paragraph: { spacing: { before, after }, keepNext: true } })
const doc = new D.Document({
  creator: 'Urbis Group', title: E.titulo + ' — ' + E.edicion, description: E.sub,
  styles: { default: { document: { run: { font: FN, size: 21, color: '222B1D' } }, title: h(88, 0, 200, OSC), heading1: h(40, 0, 200, OSC), heading2: h(27, 260, 100, VERDE), heading3: h(22, 120, 40, VERDE) } },
  numbering: { config: [
    { reference: 'v', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '•', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] },
    { reference: 'pasos', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 440 } }, run: { bold: true, color: VERDE, size: 25 } } }] }] },
  sections: [{
    properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1020, bottom: 960, left: 964, right: 964 } } },
    footers: { first: new D.Footer({ children: [new D.Paragraph({ children: [] })] }), default: new D.Footer({ children: [new D.Paragraph({ children: [new D.TextRun({ text: 'Urbis Group · ' + E.titulo + ' · ' + E.edicion, size: 16, color: '7D8B72' }), new D.TextRun({ size: 16, color: '7D8B72', children: [new D.PositionalTab({ alignment: D.PositionalTabAlignment.RIGHT, relativeTo: D.PositionalTabRelativeTo.MARGIN, leader: D.PositionalTabLeader.NONE }), D.PageNumber.CURRENT] })] })] }) },
    children: [...port, ...E.caps.flatMap(cap), ...bloque(E.hoja)],
  }],
})
const out = path.join('C:/Claude/Projects/Sistema CRM/crm/docs/manual-seguimiento', E.archivo + '.docx')
D.Packer.toBuffer(doc).then(b => { fs.writeFileSync(out, b); console.log(E.archivo + '.docx', Math.round(b.length / 1024), 'KB') })
