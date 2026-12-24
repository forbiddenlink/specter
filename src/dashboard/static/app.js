const MAX_ROWS = 200
const MAX_DOTS = 60

const list = document.getElementById('files')
const main = document.getElementById('main')
const find = document.getElementById('find')
const more = document.getElementById('more')

let scan = null

/** Create an element. Text goes in as text nodes, so file names are never parsed as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value !== null && value !== undefined) node.setAttribute(key, value)
  }
  node.append(...children.filter((child) => child !== null))
  return node
}

const plural = (count, one, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`
const link = (file) => `#${encodeURI(file)}`
/** A path that wraps after a slash before it breaks inside a name */
const pathParts = (file) =>
  file.split(/(?<=\/)/).flatMap((part, i) => (i === 0 ? [part] : [el('wbr'), part]))
const baseName = (file) => file.split('/').pop()

function selectedFile() {
  try {
    return decodeURI(location.hash.slice(1))
  } catch {
    return ''
  }
}

async function getJson(url) {
  const response = await fetch(url)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(
      response.status === 429 ? 'Too many requests. Wait a minute.' : body.error || 'Request failed'
    )
  }
  return body
}

function scannedLabel(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return days < 1 ? 'Scanned today' : `Scanned ${plural(days, 'day')} ago`
}

function renderList() {
  const query = find.value.trim().toLowerCase()
  const current = selectedFile()
  const matches = scan.files.filter((f) => f.file.toLowerCase().includes(query))
  list.replaceChildren(
    ...matches
      .slice(0, MAX_ROWS)
      .map((f) =>
        el(
          'li',
          {},
          el(
            'a',
            { href: link(f.file), 'aria-current': f.file === current ? 'page' : null },
            el(
              'span',
              {},
              el('b', {}, baseName(f.file)),
              el('small', {}, f.file.split('/').slice(0, -1).join('/'))
            ),
            f.partners > 0 ? el('span', {}, plural(f.partners, 'partner')) : null
          )
        )
      )
  )
  more.textContent =
    matches.length === 0
      ? 'No file matches.'
      : matches.length > MAX_ROWS
        ? `Showing ${MAX_ROWS} of ${matches.length.toLocaleString()} files. Type to narrow.`
        : ''
}

function headline(brief) {
  const names = brief.partners.map((p) => baseName(p.file))
  if (names.length === 0) return 'No other file reliably changes with this one'
  if (names.length === 1) return `Check ${names[0]} before you change this`
  if (names.length === 2) return `Check ${names[0]} and ${names[1]} before you change this`
  return `Check ${names[0]} and ${names.length - 1} other files before you change this`
}

function renderLead(brief) {
  const hidden = brief.partners.some((p) => p.linked === false)
  return el(
    'section',
    { class: 'lead' },
    el(
      'div',
      {},
      el('p', { class: 'path' }, ...pathParts(brief.file)),
      el('h1', {}, headline(brief))
    ),
    brief.partners.length > 0
      ? el(
          'ul',
          { class: 'pairs' },
          ...brief.partners.map((p) => {
            const percent = `${Math.round(p.confidence * 100)}%`
            return el(
              'li',
              { class: p.linked === false ? 'unlinked' : null },
              el(
                'div',
                {},
                el('a', { class: 'path', href: link(p.file) }, ...pathParts(p.file)),
                el(
                  'span',
                  {},
                  `${p.total ? `${p.shared} of ${p.total} focused commits` : plural(p.shared, 'shared commit')}${p.linked === false ? ', no import link' : ''}`
                )
              ),
              el(
                'div',
                { class: 'track' },
                el('div', { class: 'bar', style: `width:${percent}` }, percent)
              )
            )
          })
        )
      : null,
    el(
      'p',
      {},
      brief.partners.length === 0
        ? brief.commits === 0
          ? 'Git has no history for this file yet.'
          : `It has ${plural(brief.commits, 'commit')}. No pair passes the threshold this repo needs.`
        : `Share of this file's past changes that also touched the other file. Commits over 30 files do not count.${hidden ? ' Orange marks a pair with no import between them, so your editor cannot show it.' : ''}`
    )
  )
}

function fact(title, value, note) {
  return el(
    'div',
    {},
    el('h2', {}, title),
    el('strong', {}, value.toLocaleString()),
    note ? el('p', {}, note) : null
  )
}

function renderFacts(brief) {
  const { hotspotPercentile: rank, tests } = brief
  return el(
    'section',
    { class: 'facts' },
    ...(brief.parsed
      ? [
          fact(
            'Files that import it',
            brief.dependents,
            brief.dependents > 0
              ? 'Keep its exports compatible'
              : 'No other file imports it directly'
          ),
          fact(
            'Highest complexity',
            brief.complexity,
            brief.complexSymbol ? `In ${brief.complexSymbol}` : null
          ),
        ]
      : [
          el(
            'div',
            {},
            el('h2', {}, 'Imports and complexity'),
            el('p', {}, 'Read only in TypeScript and JavaScript')
          ),
        ]),
    fact(
      'Commits',
      brief.commits,
      rank === null
        ? null
        : `Complexity and churn rank above ${Math.min(99, Math.round(rank * 100))}% of files`
    ),
    el(
      'div',
      {},
      el('h2', {}, tests.length === 1 ? 'Test to run' : 'Tests to run'),
      ...(tests.length > 0
        ? tests.map((t) => el('p', { class: 'path' }, ...pathParts(t)))
        : [el('p', {}, 'No test file matches this name')])
    )
  )
}

function renderAccuracy() {
  const { accuracy } = scan
  if (!accuracy?.rated) {
    return el(
      'div',
      {},
      el('h2', {}, 'Accuracy is not known yet'),
      el(
        'p',
        {},
        `Recent commits gave ${plural(accuracy?.predictions ?? 0, 'prediction')} to check, too few to rate.`
      )
    )
  }
  const { hits, predictions, coverage } = accuracy
  const summary = `${hits.toLocaleString()} of ${predictions.toLocaleString()} predictions held in this repo`
  const dots = Math.min(predictions, MAX_DOTS)
  const held = Math.round((hits / predictions) * dots)
  return el(
    'div',
    {},
    el('h2', {}, summary),
    el(
      'div',
      { class: 'dots', 'aria-hidden': 'true' },
      ...Array.from({ length: dots }, (_, i) => el('i', { class: i < held ? 'held' : null }))
    ),
    coverage !== undefined
      ? el(
          'p',
          {},
          `Tested on recent commits that did not set the threshold. No pair was strong enough to name in ${Math.round((1 - coverage) * 100)}% of those edits.`
        )
      : null
  )
}

function renderAgent(brief) {
  return el(
    'section',
    { class: 'agent' },
    el(
      'div',
      {},
      el('h2', {}, 'What your agent reads before it edits'),
      brief.agentText
        ? el('p', { class: 'text' }, brief.agentText)
        : el('p', {}, 'Nothing. Specter stays silent when a file has no warning worth reading.')
    ),
    renderAccuracy()
  )
}

async function showFile(moveFocus) {
  const file = selectedFile()
  if (!file) return
  for (const row of list.querySelectorAll('a')) {
    if (row.getAttribute('href') === link(file)) row.setAttribute('aria-current', 'page')
    else row.removeAttribute('aria-current')
  }
  try {
    const brief = await getJson(`/api/brief/${file.split('/').map(encodeURIComponent).join('/')}`)
    if (selectedFile() !== file) return // a later click won
    document.title = `${baseName(file)} - Specter`
    main.replaceChildren(renderLead(brief), renderFacts(brief), renderAgent(brief))
  } catch (error) {
    if (selectedFile() !== file) return
    main.replaceChildren(el('p', { class: 'message', role: 'alert' }, error.message))
  }
  if (moveFocus) {
    main.focus({ preventScroll: true })
    main.scrollIntoView()
  }
}

async function start() {
  try {
    scan = await getJson('/api/files')
  } catch (error) {
    main.replaceChildren(el('p', { class: 'message', role: 'alert' }, error.message))
    return
  }
  document.getElementById('scanned').textContent = scannedLabel(scan.scannedAt)
  if (scan.files.length === 0) {
    main.replaceChildren(el('p', { class: 'message' }, 'The scan found no source files.'))
    return
  }
  if (!selectedFile()) history.replaceState(null, '', link(scan.files[0].file))
  renderList()
  find.addEventListener('input', renderList)
  addEventListener('hashchange', () => showFile(true))
  await showFile(false)
}

start()
