// Lectura de facturas electrónicas (DTE del SII) en XML. Lógica pura, sin DOM: sirve en el navegador y en Node.
// Un archivo puede traer un DTE suelto, un <EnvioDTE> con varios, o un <SetDTE>. De cada uno se saca lo que
// el ERP necesita: tipo, folio, fecha, emisor, receptor, montos y las referencias (la OC viene como TpoDocRef 801).
const TIPOS = { 33: 'Factura', 34: 'Factura exenta', 39: 'Boleta', 41: 'Boleta exenta', 43: 'Liquidación factura', 46: 'Factura de compra', 52: 'Guía de despacho', 56: 'Nota de débito', 61: 'Nota de crédito', 110: 'Factura de exportación' }
const texto = (xml, tag) => { const m = xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i')); return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '' }
const bloque = (xml, tag) => { const m = xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>[\\s\\S]*?</' + tag + '>', 'i')); return m ? m[0] : '' }
const bloques = (xml, tag) => xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>[\\s\\S]*?</' + tag + '>', 'gi')) || []
const num = v => Math.round(Number(String(v || '').replace(',', '.')) || 0)
export const rutFmt = r => { const s = String(r || '').replace(/[^0-9kK]/g, '').toUpperCase(); if (s.length < 2) return String(r || ''); const cuerpo = s.slice(0, -1), dv = s.slice(-1); return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv }

// Devuelve [{ tipo, tipoNombre, folio, fecha, vencimiento, emisorRut, emisorNombre, receptorRut, receptorNombre, neto, exento, iva, total, referencias:[{tipo, folio, fecha, razon}], ocRef, detalle:[{nombre, cantidad, precio, monto}], error }]
export function leerDTE(xmlTexto) {
  const xml = String(xmlTexto || '')
  const docs = bloques(xml, 'Documento')
  const fuentes = docs.length ? docs : (/<DTE[\s>]/i.test(xml) || /<Encabezado>/i.test(xml) ? [xml] : [])
  return fuentes.map(d => {
    const enc = bloque(d, 'Encabezado'), id = bloque(enc, 'IdDoc'), em = bloque(enc, 'Emisor'), re = bloque(enc, 'Receptor'), tot = bloque(enc, 'Totales')
    const tipo = num(texto(id, 'TipoDTE'))
    const referencias = bloques(d, 'Referencia').map(r => ({ tipo: String(texto(r, 'TpoDocRef') || '').trim(), folio: texto(r, 'FolioRef'), fecha: texto(r, 'FchRef'), razon: texto(r, 'RazonRef'), codigo: texto(r, 'CodRef') }))
    // 801 = orden de compra (código SII). Algunos emisores ponen la OC en RazonRef o en el detalle: también se busca «OC 1234».
    const ref801 = referencias.find(r => r.tipo === '801')
    let ocRef = ref801 ? String(ref801.folio || '').trim() : ''
    if (!ocRef) { const m = (referencias.map(r => r.razon).join(' ') + ' ' + bloques(d, 'Detalle').map(x => texto(x, 'NmbItem') + ' ' + texto(x, 'DscItem')).join(' ')).match(/\bO\.?\s?C\.?\s*(?:N[°ºo.]?\s*)?[:#]?\s*(\d{2,8})\b/i); if (m) ocRef = m[1] }
    const detalle = bloques(d, 'Detalle').map(x => ({ nombre: texto(x, 'NmbItem'), descripcion: texto(x, 'DscItem'), cantidad: Number(texto(x, 'QtyItem')) || 0, precio: num(texto(x, 'PrcItem')), monto: num(texto(x, 'MontoItem')) }))
    const out = {
      tipo, tipoNombre: TIPOS[tipo] || ('DTE ' + tipo), folio: texto(id, 'Folio'), fecha: texto(id, 'FchEmis'), vencimiento: texto(id, 'FchVenc'),
      emisorRut: rutFmt(texto(em, 'RUTEmisor')), emisorNombre: texto(em, 'RznSoc') || texto(em, 'RznSocEmisor'), receptorRut: rutFmt(texto(re, 'RUTRecep')), receptorNombre: texto(re, 'RznSocRecep'),
      neto: num(texto(tot, 'MntNeto')), exento: num(texto(tot, 'MntExe')), iva: num(texto(tot, 'IVA')), total: num(texto(tot, 'MntTotal')),
      referencias, ocRef, detalle, error: '',
    }
    if (!out.folio || !out.emisorRut) out.error = 'No se encontró folio o RUT del emisor'
    return out
  })
}

// Número de OC «limpio» para comparar: solo dígitos sin ceros a la izquierda.
export const ocDigitos = v => String(v || '').replace(/\D/g, '').replace(/^0+/, '')
