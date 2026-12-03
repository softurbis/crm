// contenido.js → Word editable (A4). Mismo texto que el PDF.
const fs = require('fs'), path = require('path')
const D = require(require.resolve('docx', { paths: ['C:/Claude/Projects/Sistema CRM/crm', process.cwd()] }))
const C = require('./contenido.js')
const FN = 'Segoe UI', VERDE = '3B4A32', OSC = '22301D', SALV = '8C9B7A'
const ANCHO = 9978   // A4 (11906) menos 17 mm por lado
const png = n => fs.readFileSync(path.join(__dirname, 'img', n + '.png'))
const dim = b => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) })
const MM = 360 / 25.4 * 0.2645833 * 1 // (no se usa: las imágenes van en px a 96 ppp)
const imagen = (n, mm) => { const b = png(n), d = dim(b), w = Math.round(mm / 25.4 * 96); return new D.ImageRun({ type: 'png', data: b, transformation: { width: w, height: Math.round(w * d.h / d.w) }, altText: { name: n, title: n, description: 'Pantalla de ejemplo: ' + n } }) }
const runs = (s, o = {}) => String(s).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(x => x.startsWith('**') ? new D.TextRun({ text: x.slice(2, -2), bold: true, ...o }) : new D.TextRun({ text: x, ...o }))
const P = (s, o = {}, r = {}) => new D.Paragraph({ spacing: { after: 120, line: 288 }, ...o, children: runs(s, r) })
const vineta = l => l.map(x => new D.Paragraph({ numbering: { reference: 'v', level: 0 }, spacing: { after: 60, line: 276 }, children: runs(x) }))
const SIN = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
const sinBordes = { top: SIN, bottom: SIN, left: SIN, right: SIN, insideHorizontal: SIN, insideVertical: SIN }
const celda = (ch, w, o = {}) => new D.TableCell({ width: { size: w, type: D.WidthType.DXA }, margins: { top: 80, bottom: 80, left: 140, right: 140 }, children: ch, ...o })
const tabla = (cols, rows, o = {}) => new D.Table({ width: { size: cols.reduce((a, b) => a + b), type: D.WidthType.DXA }, columnWidths: cols, rows, ...o })
const fondo = c => ({ shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: c } })
const aire = (n = 80) => new D.Paragraph({ spacing: { before: 0, after: n, line: 120, lineRule: D.LineRuleType.EXACT }, children: [] })
let n = 0, nPasos = 0
function bloque(b) {
  switch (b.t) {
    case 'h1': n++; return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: !!b.salto, border: { bottom: { style: D.BorderStyle.SINGLE, size: 10, color: 'CFDAC3', space: 4 } }, children: [new D.TextRun({ text: String(n).padStart(2, '0') + '  ', color: SALV, size: 28 }), new D.TextRun({ text: b.x })] })]
    case 'h2': return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs(b.x) })]
    case 'p': return [P(b.x)]
    case 'lista': return vineta(b.l)
    case 'nota': { const ok = b.tipo === 'ok'; const bd = { style: D.BorderStyle.SINGLE, size: 24, color: ok ? '5B9A43' : 'D9A441', space: 8 }; return [new D.Paragraph({ spacing: { before: 160, after: 160, line: 276 }, indent: { left: 160, right: 100 }, border: { left: bd }, ...fondo(ok ? 'E3F1DA' : 'FDF2DD'), children: runs(b.x) })] }
    case 'dos': { const w = ANCHO / 2; return [tabla([w, w], [new D.TableRow({ cantSplit: true, children: [[b.a, 'E9EFE1'], [b.b, 'FDF2DD']].map(([x, c]) => celda([P(x.h, { spacing: { after: 80 } }, { bold: true, color: VERDE, size: 23 }), ...vineta(x.l)], w, { ...fondo(c), margins: { top: 140, bottom: 100, left: 200, right: 160 } })) })], { borders: sinBordes }), aire(120)] }
    case 'img': return [new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { before: 100, after: 160 }, children: [imagen(b.img, Math.min(b.ancho, 168))] })]
    case 'tabla': { const cols = b.anchos.map(a => Math.round(ANCHO * a / 100)); cols[cols.length - 1] = ANCHO - cols.slice(0, -1).reduce((x, y) => x + y, 0); const l = { style: D.BorderStyle.SINGLE, size: 4, color: 'DBE3D1' }
      return [tabla(cols, [new D.TableRow({ tableHeader: true, cantSplit: true, children: b.cab.map((c, i) => celda([P(c, { spacing: { after: 0 } }, { bold: true, color: 'FFFFFF' })], cols[i], fondo(VERDE))) }),
        ...b.filas.map((r, k) => new D.TableRow({ cantSplit: true, children: r.map((c, i) => celda([P(c, { spacing: { after: 0, line: 264 } })], cols[i], k % 2 ? fondo('F6F9F2') : {})) }))],
      { borders: { top: l, bottom: l, left: SIN, right: SIN, insideHorizontal: l, insideVertical: SIN } }), aire(140)] }
    case 'lado': { const wi = Math.round((b.ancho + 4) / 25.4 * 1440), wt = ANCHO - wi; let tx
      if (b.pasos) { nPasos++; tx = b.pasos.map(x => new D.Paragraph({ numbering: { reference: 'pasos', level: 0, instance: nPasos }, spacing: { after: 140, line: 276 }, children: runs(x) })) }
      else tx = b.partes.flatMap(p => [new D.Paragraph({ heading: D.HeadingLevel.HEADING_3, children: runs(p.h) }), ...(p.x ? [P(p.x)] : []), ...(p.l ? vineta(p.l) : [])])
      return [tabla([wt, wi], [new D.TableRow({ cantSplit: true, children: [celda(tx, wt, { margins: { top: 40, bottom: 40, left: 0, right: 200 } }), celda([new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [imagen(b.img, b.ancho)] })], wi, { margins: { top: 40, bottom: 40, left: 0, right: 0 } })] })], { borders: sinBordes }), aire(120)] }
    case 'hoja': { const w = ANCHO / 2, par = []; for (let i = 0; i < b.items.length; i += 2) par.push(b.items.slice(i, i + 2))
      return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: true, children: runs(b.x) }),
        tabla([w, w], par.map(f => new D.TableRow({ cantSplit: true, children: f.map(([a, c]) => celda([P(a, { spacing: { after: 20 } }, { bold: true, size: 28, color: OSC }), P(c, { spacing: { after: 0 } })], w, fondo('E9EFE1'))) })), { borders: { ...sinBordes, insideHorizontal: { style: D.BorderStyle.SINGLE, size: 24, color: 'FFFFFF' }, insideVertical: { style: D.BorderStyle.SINGLE, size: 24, color: 'FFFFFF' } } }),
        new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs('Responde así') }),
        ...b.frases.map(x => new D.Paragraph({ numbering: { reference: 'v', level: 0 }, spacing: { after: 60 }, children: [new D.TextRun({ text: x, bold: true, size: 24 })] })),
        P(b.pie, { spacing: { before: 240, after: 120 } }), P('@UrbisAgenteBot', {}, { bold: true, size: 30, color: VERDE })] }
  }
}
const N0 = { style: D.BorderStyle.NONE, size: 0, color: 'auto' }
const port = [
  new D.Paragraph({ spacing: { before: 3000, after: 120 }, children: [new D.TextRun({ text: C.manual, size: 26, color: SALV })] }),
  new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: runs(C.titulo) }),
  P('Cómo el asistente de Urbis te acompaña de las 7:30 de la mañana a las 6 de la tarde, y qué responderle.', { spacing: { after: 4200, line: 312 } }, { size: 28, color: '4C5844' }),
  new D.Paragraph({ border: { top: { style: D.BorderStyle.SINGLE, size: 8, color: 'CFDAC3', space: 10 } }, children: [new D.TextRun({ text: [C.edicion, C.capitulo, C.fecha].join('   ·   '), color: VERDE })] }),
  new D.Paragraph({ children: [new D.PageBreak()] }),
]
const h = (size, before, after, color) => ({ run: { font: FN, size, bold: true, color }, paragraph: { spacing: { before, after }, keepNext: true } })
const doc = new D.Document({
  creator: 'Urbis Group', title: C.titulo, description: C.manual,
  styles: { default: { document: { run: { font: FN, size: 22, color: '222B1D' } }, title: h(84, 0, 200, OSC), heading1: h(40, 240, 200, OSC), heading2: h(28, 280, 100, VERDE), heading3: h(23, 140, 40, VERDE) } },
  numbering: { config: [
    { reference: 'v', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '•', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] },
    { reference: 'pasos', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 440 } }, run: { bold: true, color: VERDE, size: 26 } } }] }] },
  sections: [{
    properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1080, bottom: 1020, left: 964, right: 964 } } },
    footers: { first: new D.Footer({ children: [new D.Paragraph({ children: [] })] }), default: new D.Footer({ children: [new D.Paragraph({ children: [new D.TextRun({ text: 'Urbis Group · ' + C.titulo + ' · ' + C.edicion, size: 16, color: '7D8B72' }), new D.TextRun({ size: 16, color: '7D8B72', children: [new D.PositionalTab({ alignment: D.PositionalTabAlignment.RIGHT, relativeTo: D.PositionalTabRelativeTo.MARGIN, leader: D.PositionalTabLeader.NONE }), D.PageNumber.CURRENT] })] })] }) },
    children: [...port, ...C.bloques.flatMap(bloque)],
  }],
})
const out = 'C:/Claude/Projects/Sistema CRM/crm/docs/manual-seguimiento/PILOTO-Tu-dia-por-Telegram.docx'
D.Packer.toBuffer(doc).then(b => { fs.writeFileSync(out, b); console.log('docx', Math.round(b.length / 1024), 'KB') })
