// Saca el texto de un .docx IGUAL que el panel (src/lib/manualWord.js): cada fila de
// tabla en UNA línea. Sin jsdom (no está instalado): el HTML de mammoth se recorre con
// expresiones regulares, que para este HTML (p, h, ul/ol, table) alcanza.
//   node .claude/leer_manual.mjs "<entrada.docx>" "<salida.txt>"
import mammoth from 'mammoth'
import { writeFileSync } from 'node:fs'

const [entrada, salida] = process.argv.slice(2)
const texto = h => h
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
  .replace(/\s+/g, ' ').trim()

const { value: html } = await mammoth.convertToHtml({ path: entrada })
// un espacio después de cada párrafo: una celda con dos párrafos no pega las palabras
const h = html.replace(/<\/(p|li|h[1-6])>/g, '$& ')

const out = []
const bloques = /<(table|ul|ol|h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi
let m
while ((m = bloques.exec(h))) {
  const tag = m[1].toLowerCase(), dentro = m[2]
  if (tag === 'table') {
    out.push('')
    for (const tr of dentro.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
      const celdas = (tr.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(texto)
      if (celdas.some(Boolean)) out.push('| ' + celdas.join(' | ') + ' |')
    }
    out.push('')
  } else if (tag === 'ul' || tag === 'ol') {
    let i = 0
    for (const li of dentro.match(/<li[\s\S]*?<\/li>/gi) || []) {
      const t = texto(li)
      if (t) out.push((tag === 'ol' ? (++i) + '. ' : '- ') + t)
    }
  } else if (tag[0] === 'h') {
    const t = texto(dentro)
    if (t) out.push('', '#'.repeat(Number(tag[1])) + ' ' + t)
  } else {
    const t = texto(dentro)
    if (t) out.push(t)
  }
}
const final = out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
writeFileSync(salida, final, 'utf8')
console.log('letras:', final.length, '· líneas:', final.split('\n').length)
