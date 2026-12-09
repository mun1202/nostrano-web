// Le schede non verificate (da OpenStreetMap) nel browser: sulla mappa e sotto l'elenco, lette dal database con la
// chiave publishable. Se il database non risponde o non ha ancora le funzioni, la pagina resta com'era.
import { distanza, esc, icona } from './comune.js?v=3831863ee8'

async function rpc(schede, nome, argomenti) {
  const r = await fetch(`${schede.url.replace(/\/$/, '')}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: { apikey: schede.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(argomenti),
  })
  if (!r.ok) throw new Error(`${nome}: ${r.status}`)
  return r.json()
}

// Si scaricano tutte in una volta (al massimo 2000, oggi circa mille): zona e distanze si calcolano qui, così la
// posizione di chi guarda non esce dal browser, come dice la privacy.
let elenco
const tutte = (schede) =>
  (elenco ||= rpc(schede, 'listings_in_area', { p_south: 35, p_west: 6, p_north: 48, p_east: 19, p_limit: 2000 }).catch((e) => {
    elenco = null
    throw e
  }))

/** Una scheda sola, per «È il tuo maso?»; null se non c'è più. */
export const trova = async (schede, osm) => (await tutte(schede)).find((v) => v.osm === osm) ?? null

export const nellArea = async (schede, { sud, ovest, nord, est }) =>
  (await tutte(schede)).filter((v) => v.lat >= sud && v.lat <= nord && v.lng >= ovest && v.lng <= est)

export const vicine = async (schede, punto) =>
  (await tutte(schede))
    .map((v) => ({ ...v, km: Math.round(distanza(punto, v) * 10) / 10 }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 6)

// L'icona al posto della foto: quella del primo prodotto, o il negozio se non si sa cosa vende.
const ICONE = { latte: 'cat-latticini', formaggi: 'cat-latticini', uova: 'cat-uova', frutta: 'cat-frutta', verdura: 'cat-verdura',
  carne: 'cat-carne', miele: 'cat-miele', vino: 'cat-vino', pane: 'cat-pane', olio: 'cat-altro', cereali: 'cat-altro' }

/**
 * La scheda, fatta come quella dei masi ma con un'icona al posto della foto. Nomi e indirizzi arrivano da fuori:
 * sempre con esc().
 */
export function riquadro(v, schede, T) {
  // Sulla cartina le proprietà del punto tornano come testo.
  const prodotti = (typeof v.products === 'string' ? JSON.parse(v.products) : v.products ?? []).filter((p) => ICONE[p])
  const km = v.km === undefined ? '' : `${String(v.km).replace('.', T.locale.startsWith('en') ? '.' : ',')} km`
  const dove = [[v.address, v.municipality].filter(Boolean).join(', '), km].filter(Boolean).join(' · ')
  const tipo = v.kind === 'vending' ? T.schedaDistributore : T.schedaNegozio
  const vende = prodotti.length ? `${v.kind === 'vending' ? `${T.schedaDistributore}: ` : ''}${prodotti.map((p) => T.schedaProdotti[p]).join(', ')}` : tipo
  const togli = `mailto:${schede.email}?subject=${encodeURIComponent(`${T.schedaTogliOggetto}: ${v.name} (${v.osm})`)}`
  const sito = /^https?:\/\//.test(v.website ?? '') ? v.website : ''
  const fuori = 'target="_blank" rel="noopener nofollow"'
  return `<div class="nv-testa">
      <span class="farm-photo"><span class="no-photo">${icona(ICONE[prodotti[0]] ?? 'store')}</span></span>
      <div class="farm-body">
        <h3>${esc(v.name)}</h3>
        <p class="status"><span class="dot"></span>${esc(T.schedaNonVerificata)}</p>
        ${dove ? `<p class="meta">${esc(dove)}</p>` : ''}
        <p class="farm-line">${esc(vende)}</p>
      </div>
    </div>
    <span class="nv-azioni">
      <a href="https://www.google.com/maps/dir/?api=1&destination=${Number(v.lat)},${Number(v.lng)}" ${fuori}>${esc(T.indicazioni)}</a>
      ${sito ? `<a href="${esc(sito)}" ${fuori}>${esc(T.schedaSito)}</a>` : ''}
      <a href="${esc(`${schede.produttori}?scheda=${encodeURIComponent(v.osm)}`)}">${esc(T.schedaRivendica)}</a>
      <a href="https://www.openstreetmap.org/${esc(v.osm)}" ${fuori}>${esc(T.schedaOsm)}</a>
      <a href="${esc(togli)}">${esc(T.schedaTogli)}</a>
    </span>`
}
