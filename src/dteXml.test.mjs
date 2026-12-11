// node src/dteXml.test.mjs — lectura de DTE (XML del SII)
import assert from 'node:assert/strict'
import { leerDTE, ocDigitos, rutFmt } from './dteXml.js'
let n = 0; const t = (nombre, fn) => { fn(); n++; console.log('ok', nombre) }
const dte = (folio, oc, extra = '') => `<DTE version="1.0"><Documento ID="F${folio}T33"><Encabezado><IdDoc><TipoDTE>33</TipoDTE><Folio>${folio}</Folio><FchEmis>2026-11-03</FchEmis><FchVenc>2026-12-03</FchVenc></IdDoc>
<Emisor><RUTEmisor>76555111-2</RUTEmisor><RznSoc>GRANALLAS CHILE SPA</RznSoc></Emisor><Receptor><RUTRecep>76860656-0</RUTRecep><RznSocRecep>SERVICIOS REVESTIMIENTOS INDUSTRIALES SPA</RznSocRecep></Receptor>
<Totales><MntNeto>880000</MntNeto><IVA>167200</IVA><MntTotal>1047200</MntTotal></Totales></Encabezado>
<Detalle><NroLinDet>1</NroLinDet><NmbItem>Granalla de acero G40</NmbItem><QtyItem>20</QtyItem><PrcItem>44000</PrcItem><MontoItem>880000</MontoItem></Detalle>
${oc ? `<Referencia><NroLinRef>1</NroLinRef><TpoDocRef>801</TpoDocRef><FolioRef>${oc}</FolioRef><FchRef>2026-11-01</FchRef></Referencia>` : ''}${extra}</Documento></DTE>`

t('DTE suelto: encabezado, montos, detalle y OC por referencia 801', () => {
  const [d] = leerDTE(dte('1120', '601'))
  assert.equal(d.tipo, 33); assert.equal(d.tipoNombre, 'Factura'); assert.equal(d.folio, '1120'); assert.equal(d.fecha, '2026-11-03')
  assert.equal(d.emisorRut, '76.555.111-2'); assert.equal(d.emisorNombre, 'GRANALLAS CHILE SPA'); assert.equal(d.receptorRut, '76.860.656-0')
  assert.equal(d.neto, 880000); assert.equal(d.iva, 167200); assert.equal(d.total, 1047200); assert.equal(d.ocRef, '601'); assert.equal(d.detalle[0].cantidad, 20); assert.equal(d.error, '')
})
t('EnvioDTE con dos documentos', () => {
  const env = `<?xml version="1.0"?><EnvioDTE><SetDTE><Caratula/>${dte('1120', '601')}${dte('1127', '')}</SetDTE></EnvioDTE>`
  const ds = leerDTE(env); assert.equal(ds.length, 2); assert.equal(ds[1].folio, '1127'); assert.equal(ds[1].ocRef, '')
})
t('OC escrita en la razón de la referencia o en el detalle', () => {
  const [a] = leerDTE(dte('5', '', '<Referencia><TpoDocRef>SET</TpoDocRef><RazonRef>Según OC N° 0602</RazonRef></Referencia>')); assert.equal(a.ocRef, '0602'); assert.equal(ocDigitos(a.ocRef), '602')
})
t('nota de crédito y XML sin folio', () => {
  const [nc] = leerDTE(dte('9', '').replace('<TipoDTE>33</TipoDTE>', '<TipoDTE>61</TipoDTE>')); assert.equal(nc.tipoNombre, 'Nota de crédito')
  const [x] = leerDTE('<DTE><Documento><Encabezado><IdDoc><TipoDTE>33</TipoDTE></IdDoc></Encabezado></Documento></DTE>'); assert.ok(x.error)
  assert.equal(leerDTE('<html>no es un dte</html>').length, 0); assert.equal(rutFmt('76860656-0'), '76.860.656-0')
})
console.log(n + ' pruebas de dteXml OK')
