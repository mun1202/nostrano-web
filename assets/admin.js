// Pannello admin: si apre con un link di accesso (https://ilmiocontadino.com/admin/<codice>), poi il browser resta abilitato.
// Da qui si creano le schede in bozza, si invitano i masi su WhatsApp e si pubblica.
import { ROOT, linkCode, removeUploaded, rpc, shrink, upload } from './api.js?v=dcc5d4b777'
import { MUNICIPALITY_CODES, municipalityCode, municipalityName, municipalityOf } from './i18n.js?v=dcc5d4b777'
import * as views from './admin-views.js?v=dcc5d4b777'
import { fromClock } from './days.js?v=dcc5d4b777'
import { sceltaLuogo } from '../sito/luogo.js?v=dcc5d4b777'
import { TESTI } from '../sito/testi.js?v=dcc5d4b777'

const root = document.querySelector('#app')
const navigation = document.querySelector('#nav')
const config = window.NOSTRANO_CONFIG
/** Dove si aprono i link per i masi: il sito pubblicato o, in prova, il Mac sulla rete Wi-Fi. */
const publicUrl = (config.publicUrl ?? location.origin + ROOT).replace(/\/$/, '')

const a = {
  route: { name: '', param: null, query: new URLSearchParams() },
  overview: null, farms: [], farm: null, reports: [], suggestions: [], custom: [], catalog: [], devices: [],
  calendar: [], month: null, day: null,
  filter: 'all', search: '', invite: null, newCode: null, personalLink: null, fromSuggestion: null, uploading: false, busy: false,
}

// "Indirizzo del maso" del modulo che si vede adesso (web/sito/luogo.js).
let place = null
// Un modulo con modifiche non salvate: tornando sulla pagina non si ridisegna, se no si perderebbero.
let editing = false

// Disegno e messaggi --------------------------------------------------------------------------

const SCREENS = {
  '': views.overview, masi: views.farms, maso: views.farm, nuovo: views.newFarm,
  segnalazioni: views.reports, suggeriti: views.suggestions, prodotti: views.products, accessi: views.devices,
  mercati: views.markets, mercato: views.market,
}

function render() {
  // La mappa per confermare il punto sta nel modulo che si ridisegna: si ricrea quando serve.
  place?.togli()
  place = null
  editing = false
  navigation.innerHTML = views.nav(a)
  root.innerHTML = (SCREENS[a.route.name] ?? views.overview)(a)
  mountPlace()
}

let toastTimer
function toast(text, isError = false) {
  const element = document.querySelector('#toast')
  element.textContent = text
  element.classList.toggle('error', isError)
  element.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => element.classList.remove('show'), 2800)
}

const ERRORS = {
  not_admin: 'Questo browser non è più abilitato.',
  needs_consent: 'Prima serve il consenso del maso.',
  incomplete: 'Mancano dei dati obbligatori.',
  bad_name: 'Controlla il nome.',
  bad_photos: 'Troppe foto (al massimo 10).',
  bad_market: 'Controlla il mercato: nome, luogo sulla mappa, giorno e orari (la fine dopo l\'inizio).',
  bad_hours: 'Controlla gli orari.',
  published: 'Una scheda pubblicata va prima nascosta.',
  not_found: 'Non trovato: forse è stato appena tolto.',
  network: 'Nessuna connessione.',
}
const errorText = (error) => ERRORS[error?.code] ?? `Non riuscito (${error?.code ?? 'errore'}).`

// Dati per ogni schermata ---------------------------------------------------------------------

function parseRoute() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?')
  const [name = '', param = null] = path.split('/')
  return { name: decodeURIComponent(name), param: param && decodeURIComponent(param), query: new URLSearchParams(query) }
}

// Il calendario delle richieste nella panoramica: il mese scelto, con i conteggi di ogni maso per giorno.
const monthNow = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date()).slice(0, 7)
async function loadCalendar() {
  const month = a.month ?? monthNow()
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  a.calendar = await rpc('admin_requests_calendar', { p_from: `${month}-01`, p_to: last })
}

async function load() {
  const { name, param, query } = a.route
  // I numeri nel menu servono ovunque.
  const overview = rpc('admin_overview').then((o) => { a.overview = o })
  // Il numero delle richieste dei masi per i mercati, accanto a «Mercati» nel menu.
  const marketRequests = rpc('admin_market_requests').then((r) => { a.marketRequests = r }).catch(() => {})
  switch (name) {
    case '':
      [a.farms, a.photos] = await Promise.all([rpc('admin_farms'), rpc('admin_photo_submissions').catch(() => [])])
      await loadCalendar()
      break
    case 'masi':
      a.filter = query.get('f') ?? a.filter
      a.farms = await rpc('admin_farms')
      break
    case 'maso':
      [a.farm, a.catalog] = await Promise.all([rpc('admin_farm', { p_slug: param }), rpc('product_catalog')])
      break
    case 'nuovo': {
      const id = Number(query.get('s'))
      a.fromSuggestion = id ? (await rpc('admin_suggestions')).find((s) => s.id === id) ?? null : null
      break
    }
    case 'segnalazioni':
      a.reports = await rpc('admin_reports')
      break
    case 'mercati':
      a.markets = await rpc('admin_markets')
      break
    case 'mercato':
      [a.markets, a.farms] = await Promise.all([rpc('admin_markets'), rpc('admin_farms')])
      break
    case 'suggeriti':
      a.suggestions = await rpc('admin_suggestions')
      break
    case 'prodotti':
      [a.custom, a.catalog] = await Promise.all([rpc('admin_custom_products'), rpc('product_catalog')])
      break
    case 'accessi':
      a.devices = await rpc('admin_devices')
      break
  }
  await Promise.all([overview, marketRequests])
}

async function show() {
  const route = parseRoute()
  if (route.name !== a.route.name || route.param !== a.route.param) {
    a.invite = null
    a.newCode = null
    a.personalLink = null
  }
  a.route = route
  try {
    await load()
    render()
    window.scrollTo(0, 0)
  } catch (error) {
    if (error.code === 'not_admin') {
      navigation.innerHTML = ''
      root.innerHTML = views.notAdmin()
    } else {
      toast(errorText(error), true)
    }
  }
}

/** Un'azione verso il server, poi la schermata si ricarica con i dati veri. */
async function act(action, success) {
  if (a.busy) return
  a.busy = true
  document.body.classList.add('busy')
  try {
    const result = await action()
    await load()
    render()
    if (success) toast(typeof success === 'function' ? success(result) : success)
    return result
  } catch (error) {
    toast(errorText(error), true)
  } finally {
    a.busy = false
    document.body.classList.remove('busy')
  }
}

// Modulo della scheda -------------------------------------------------------------------------

/** Le coordinate del campo nascosto ("46.4983, 11.2611"); legge anche un link di Google Maps (@46.49,11.26 o ?q=…). */
export function parseCoordinates(text) {
  const value = String(text ?? '').trim()
  const match = value.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
    ?? value.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/)
    ?? value.match(/^(-?\d+(?:[.,]\d+)?)\s*(?:[,;]\s*|\s+)(-?\d+(?:[.,]\d+)?)$/)
  if (!match) return null
  const [lat, lng] = [match[1], match[2]].map((n) => Number(n.replace(',', '.')))
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

function farmData(form) {
  const data = new FormData(form)
  const text = (name) => String(data.get(name) ?? '').trim()
  const coordinates = parseCoordinates(text('coordinates'))
  if (!coordinates || !text('municipality')) {
    toast('Cerca e conferma l\'indirizzo del maso.', true)
    form.querySelector('[data-ref="luogo"] input')?.focus()
    return null
  }
  return {
    name: text('name'),
    municipality: municipalityCode(text('municipality')),
    address: text('address'),
    ...coordinates,
    contact_name: text('contact_name'),
    contact_phone: text('contact_phone'),
    language: text('language') || 'it',
    admin_notes: text('admin_notes'),
    phone: text('phone'),
    website: text('website'),
    has_farm_shop: Boolean(data.get('has_farm_shop')),
    has_vending_24h: Boolean(data.get('has_vending_24h')),
    is_organic: Boolean(data.get('is_organic')),
    payments: ['cash', 'card'].filter((p) => data.get(p)),
    description_it: text('description_it'),
    description_de: text('description_de'),
  }
}

// Invito su WhatsApp --------------------------------------------------------------------------

/** Numero per wa.me: solo cifre con il prefisso internazionale. Un cellulare italiano senza prefisso prende il +39. */
export function whatsappNumber(phone) {
  let digits = String(phone ?? '').replace(/[^\d+]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  else if (digits.startsWith('00')) digits = digits.slice(2)
  else if (/^3\d{8,9}$/.test(digits)) digits = `39${digits}`
  return digits.replace(/\D/g, '')
}

function inviteMessage(invite, link, published) {
  const name = invite.contact_name ? ` ${invite.contact_name}` : ''
  if (invite.language === 'de') {
    return published
      ? `Hallo${name}! Hier ist der neue Link, um das Profil von ${invite.name} auf Il mio contadino zu aktualisieren:\n\n${link}\n\nDer alte Link funktioniert nicht mehr. Der Link ist persönlich: Bitte nicht weiterleiten.`
      : `Hallo${name}! Ich schreibe dir für Il mio contadino, die kostenlose App, mit der man Südtiroler Höfe mit Direktverkauf findet.\n\nWir haben das Profil von ${invite.name} vorbereitet. Über diesen Link kannst du es in wenigen Minuten prüfen und ergänzen: Produkte und Preise, Öffnungszeiten, ein paar Zeilen über den Hof. Ohne Konto und ohne Passwort.\n\n${link}\n\nWenn es fertig ist, veröffentlichen wir es. Der Link ist persönlich: Bitte nicht weiterleiten.`
  }
  return published
    ? `Ciao${name}! Ecco il link nuovo per aggiornare la scheda di ${invite.name} su Il mio contadino:\n\n${link}\n\nQuello di prima non funziona più. Il link è personale: non inoltrarlo.`
    : `Ciao${name}! Ti scrivo per Il mio contadino, l'app gratuita che fa trovare i masi dell'Alto Adige che vendono direttamente.\n\nAbbiamo preparato la scheda di ${invite.name}. Da questo link puoi controllarla e completarla in pochi minuti: prodotti e prezzi, orari, due righe sul maso. Niente account e niente password.\n\n${link}\n\nQuando è pronta la pubblichiamo noi. Il link è personale: non inoltrarlo.`
}

const whatsappLink = (phone, text) => `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`

async function prepareInvite() {
  const f = a.farm
  if (f.invited_at && !window.confirm('Creare un link nuovo? Quello mandato prima smette di funzionare.')) return
  await act(async () => {
    const invite = await rpc('admin_invite', { p_slug: f.slug })
    const link = `${publicUrl}/modifica/${encodeURIComponent(invite.token)}`
    const message = inviteMessage(invite, link, f.status === 'published')
    a.invite = { slug: f.slug, link, message, phone: invite.contact_phone, whatsapp: whatsappLink(invite.contact_phone, message) }
  }, 'Invito pronto: controlla il messaggio e apri WhatsApp')
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Senza https (il sito di prova sulla rete Wi-Fi) gli appunti moderni non ci sono.
    const area = Object.assign(document.createElement('textarea'), { value: text })
    document.body.append(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  toast('Copiato')
}

// Foto ----------------------------------------------------------------------------------------


async function addPhotos(files) {
  const f = a.farm
  const room = 10 - f.photos.length
  if (room <= 0) return toast('Ci sono già 10 foto: togline qualcuna.', true)
  a.uploading = true
  render()
  try {
    const urls = []
    for (const file of [...files].slice(0, room)) {
      const image = await shrink(file)
      const name = `${f.slug}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
      urls.push(await upload('farm-photos', name, image))
    }
    a.uploading = false
    await act(() => rpc('admin_farm_save', { p_slug: f.slug, p_data: { photos: [...f.photos, ...urls] } }),
      urls.length === 1 ? 'Foto aggiunta' : `${urls.length} foto aggiunte`)
  } catch (error) {
    a.uploading = false
    render()
    toast(errorText(error), true)
  }
}

// Indirizzo del maso ---------------------------------------------------------------------------
// Cerca, conferma, fatto (web/sito/luogo.js): un solo riquadro scrive comune, indirizzo e posizione nei campi nascosti
// del modulo. La piccola mappa usa le tessere della mappa del sito.

const placeMap = { tessere: config.mappa, font: `${ROOT}sito/mappa/font/`, libreria: `${ROOT}sito/vendor/maplibre/` }

function mountPlace() {
  const box = root.querySelector('[data-ref="luogo"]')
  if (!box) return
  const form = box.closest('form')
  const point = parseCoordinates(form.elements.coordinates.value)
  place = sceltaLuogo({
    contenitore: box,
    testi: TESTI.it.luogo,
    lang: 'it',
    classi: { primario: 'primary', link: 'link' },
    cartina: config.mappa ? placeMap : null,
    iniziale: point && { ...point, indirizzo: form.elements.address.value, comune: form.elements.municipality.value },
    cambia: (found) => {
      editing = true
      form.elements.address.value = found.indirizzo
      form.elements.municipality.value = municipalityOf(found)
      form.elements.coordinates.value = `${found.lat}, ${found.lng}`
    },
  })
}

const savePhotos = (photos, success) => act(() => rpc('admin_farm_save', { p_slug: a.farm.slug, p_data: { photos } }), success)

// Tocchi e moduli -----------------------------------------------------------------------------

root.addEventListener('click', (event) => {
  const element = event.target.closest('button[data-action]')
  if (!element) return
  const { action, id, status, index, text, me } = element.dataset
  const f = a.farm
  switch (action) {
    // Calendario della panoramica: un giorno (di nuovo: tutti) e il mese.
    case 'cal-day':
      a.day = a.day === element.dataset.day ? null : element.dataset.day
      return render()
    case 'cal-month': {
      const [y, m] = (a.month ?? monthNow()).split('-').map(Number)
      a.month = new Date(Date.UTC(y, m - 1 + Number(element.dataset.delta), 1)).toISOString().slice(0, 7)
      a.day = null
      return loadCalendar().then(render).catch(() => toast('Calendario non caricato', true))
    }
    case 'invite':
      return prepareInvite()
    case 'copy':
      return copy(text)
    case 'copy-message':
      return copy(root.querySelector('[data-ref="invite-message"]').value)
    case 'status': {
      const labels = { published: 'Pubblicata: ora si vede nell\'app', hidden: 'Nascosta dall\'app', draft: 'Rimessa in bozza' }
      if (status === 'published' && f.missing.filter((m) => m !== 'consent').length
          && !window.confirm(`Manca ancora: ${f.missing.join(', ')}. Pubblicare lo stesso?`)) return
      return act(() => rpc('admin_set_status', { p_slug: f.slug, p_status: status }), labels[status])
    }
    case 'delete-farm':
      if (!window.confirm(`Eliminare la scheda di ${f.name}? Si perdono prodotti, orari e storico.`)) return
      return act(async () => {
        await rpc('admin_farm_delete', { p_slug: f.slug })
        await removeUploaded('farm-photos', f.photos)
        history.replaceState(null, '', '#/masi')
        a.route = parseRoute()
      }, 'Scheda eliminata')
    case 'photo-first': {
      const photos = [...f.photos]
      photos.unshift(...photos.splice(Number(index), 1))
      return savePhotos(photos, 'Copertina cambiata')
    }
    case 'photo-remove': {
      if (!window.confirm('Togliere questa foto dalla scheda?')) return
      const photo = f.photos[Number(index)]
      return savePhotos(f.photos.filter((_, i) => i !== Number(index)), 'Foto tolta').then(() => removeUploaded('farm-photos', [photo]))
    }
    case 'report':
      return act(() => rpc('admin_report_set', { p_id: Number(id), p_status: status }), status === 'handled' ? 'Segnata come gestita' : 'Riaperta')
    case 'market-ok':
    case 'market-no':
      return act(() => rpc('admin_market_request_review', { p_id: Number(id), p_ok: action === 'market-ok' }),
        action === 'market-ok' ? 'Fatto: il mercato è aggiornato' : 'Richiesta rifiutata')
    // Foto mandate dai masi: pubblicata va in fondo alle foto della scheda; scartata, il file si toglie.
    case 'photo-ok':
      return act(() => rpc('admin_photo_review', { p_id: Number(id), p_ok: true }), 'Foto pubblicata sulla scheda')
    case 'photo-no': {
      const photo = a.photos.find((p) => String(p.id) === id)
      return act(async () => {
        await rpc('admin_photo_review', { p_id: Number(id), p_ok: false })
        if (photo) await removeUploaded('farm-photos', [photo.url]).catch(() => {})
      }, 'Foto scartata')
    }
    case 'personal-link':
      if (!window.confirm('Creare un link personale nuovo? Quello di prima smette di funzionare; i dispositivi già abilitati restano.')) return
      return act(async () => {
        const code = await rpc('admin_create_key', { p_label: 'Link personale' })
        a.personalLink = `${publicUrl}/admin/#link=${encodeURIComponent(code)}`
      }, 'Link personale pronto: salvalo')
    case 'device-remove':
      if (!window.confirm(me === 'true' ? 'Togliere questo browser? Per rientrare servirà un link nuovo.' : 'Togliere questo dispositivo?')) return
      return act(() => rpc('admin_device_remove', { p_user: id }), 'Accesso tolto')
  }
})

root.addEventListener('change', (event) => {
  const element = event.target
  if (element.dataset.ref === 'photos' && element.files.length) return addPhotos(element.files)
  if (element.dataset.action === 'suggestion') {
    return act(() => rpc('admin_suggestion_set', { p_id: Number(element.dataset.id), p_status: element.value }), 'Aggiornato')
  }
})

root.addEventListener('input', (event) => {
  const element = event.target
  if (element.closest('form[data-form]')) editing = true
  if (element.dataset.ref === 'search') {
    a.search = element.value
    const position = element.selectionStart
    render()
    const search = root.querySelector('[data-ref="search"]')
    search.focus()
    search.setSelectionRange(position, position)
  } else if (element.dataset.ref === 'invite-message' && a.invite) {
    // Il messaggio si può ritoccare prima di mandarlo.
    a.invite.message = element.value
    a.invite.whatsapp = whatsappLink(a.invite.phone, element.value)
    root.querySelector('[data-ref="wa-link"]').href = a.invite.whatsapp
  }
})

root.addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const data = new FormData(form)
  switch (form.dataset.form) {
    case 'new-farm': {
      const farm = farmData(form)
      if (!farm) return
      const suggestion = a.fromSuggestion
      const slug = await act(async () => {
        const created = await rpc('admin_farm_save', { p_slug: null, p_data: farm })
        if (suggestion) await rpc('admin_suggestion_set', { p_id: suggestion.id, p_status: 'contacted' })
        // Quando il maso sarà pubblicato, la scheda rivendicata sparirà da sola.
        if (suggestion?.listing) await rpc('admin_listing_claim', { p_osm: suggestion.listing.osm, p_slug: created })
        return created
      }, 'Bozza creata: ora prepara l\'invito su WhatsApp')
      if (slug) location.hash = `#/maso/${encodeURIComponent(slug)}`
      return
    }
    case 'farm': {
      const farm = farmData(form)
      if (farm) act(() => rpc('admin_farm_save', { p_slug: a.farm.slug, p_data: farm }), 'Dati salvati')
      return
    }
    case 'market': {
      const coordinates = parseCoordinates(String(data.get('coordinates') ?? ''))
      if (!coordinates || !String(data.get('address') ?? '').trim()) {
        toast('Cerca e conferma dove si tiene il mercato.', true)
        return form.querySelector('[data-ref="luogo"] input')?.focus()
      }
      const isNew = a.route.param === 'nuovo'
      const slug = await act(() => rpc('admin_market_save', { p_slug: isNew ? null : a.route.param, p_data: {
        name_it: String(data.get('name_it')).trim(), name_de: String(data.get('name_de') ?? '').trim(),
        place: String(data.get('address')).trim(), municipality: municipalityCode(String(data.get('municipality') ?? '')),
        ...coordinates, weekday: Number(data.get('weekday')),
        opens_at: fromClock(String(data.get('opens'))), closes_at: fromClock(String(data.get('closes'))),
        status: data.get('status'), farms: data.getAll('farm'),
      } }), isNew ? 'Mercato creato' : 'Mercato salvato')
      if (slug && isNew) location.hash = `#/mercato/${encodeURIComponent(slug)}`
      return
    }
    case 'consent':
      return act(() => rpc('admin_consent', { p_slug: a.farm.slug, p_note: String(data.get('note')).trim() }), 'Consenso segnato')
    case 'approve':
      return act(() => rpc('admin_product_approve', {
        p_kind: form.dataset.kind, p_name_it: data.get('name_it'), p_name_de: data.get('name_de'),
        p_category: data.get('category'), p_unit: data.get('unit'),
      }), 'Aggiunto al catalogo comune')
    case 'merge':
      return act(() => rpc('admin_product_merge', { p_kind: form.dataset.kind, p_into: data.get('into') }), 'Prodotti uniti')
    case 'catalog-add':
      return act(() => rpc('admin_catalog_add', {
        p_name_it: data.get('name_it'), p_name_de: data.get('name_de'), p_category: data.get('category'), p_unit: data.get('unit'),
      }), 'Aggiunto al catalogo')
    case 'device': {
      const label = String(data.get('label')).trim()
      return act(async () => {
        const code = await rpc('admin_create_code', { p_label: label })
        a.newCode = { label, link: `${publicUrl}/admin/#link=${encodeURIComponent(code)}` }
      })
    }
  }
})

window.addEventListener('hashchange', show)

document.addEventListener('visibilitychange', () => {
  // Tornando sulla pagina (per esempio da WhatsApp) i dati si aggiornano, ma senza perdere un invito aperto.
  if (document.visibilityState === 'visible' && !a.busy && !a.invite && !editing && a.overview) {
    load().then(render).catch(() => {})
  }
})

/** "iPhone · Safari", "Mac · Chrome": per riconoscere i dispositivi in «Accessi». */
function deviceName() {
  const ua = navigator.userAgent
  const device = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Computer'
  const browser = /Edg/.test(ua) ? 'Edge' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox'
    : /Safari/.test(ua) ? 'Safari' : 'browser'
  return `${device} · ${browser}`
}

// Avvio ---------------------------------------------------------------------------------------

async function boot() {
  root.innerHTML = views.loading()
  const code = linkCode()
  try {
    if (code) {
      await rpc('admin_claim', { p_code: code, p_device: deviceName() })
      // Il codice vale una volta sola: non deve restare nella barra degli indirizzi.
      history.replaceState(null, '', `${ROOT}admin/${location.hash.startsWith('#/') ? location.hash : ''}`)
    }
    await rpc('admin_me')
    a.catalog = await rpc('product_catalog')
  } catch (error) {
    navigation.innerHTML = ''
    root.innerHTML = error.code === 'invalid_link' ? views.invalidLink() : error.code === 'not_admin' ? views.notAdmin() : views.loading()
    if (error.code !== 'invalid_link' && error.code !== 'not_admin') toast(errorText(error), true)
    return
  }
  await show()
}

boot()
