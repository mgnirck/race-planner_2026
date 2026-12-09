/**
 * build-fuel-pages.mjs — static, crawlable pages generated from the planner's
 * own nutrition engine. Runs after `vite build` (see package.json) and writes
 * into dist/, which Vercel serves before the SPA catch-all rewrite.
 *
 *   /fuel                         index of race types
 *   /fuel/<race>                  one page per race type (table of goal times)
 *   /fuel/<race>/<time>           one page per goal time (targets, schedule, FAQ)
 *   /fuel/method                  method and verified sources
 *   /products/<id>                nutrition facts, lab report, Product markup
 *   /sitemap.xml /robots.txt /llms.txt /llms-full.txt
 *
 * The engine is bundled with Vite first so its JSON imports and
 * import.meta.env behave exactly as in the planner build.
 */

import { build } from 'vite'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { SITE, MCP_URL, STORE_URL, DEFAULT_INPUTS, RACES, SOURCES, DISCLAIMER, TRI_SPLITS, BLOG, blogKeysFor } from './fuel/content.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const ENGINE_OUT = join(ROOT, 'node_modules', '.fuel-engine')

await build({
  root: ROOT,
  logLevel: 'error',
  configFile: false,
  build: {
    ssr: join(ROOT, 'scripts/fuel/engine-entry.js'),
    outDir: ENGINE_OUT,
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'engine.mjs' } },
  },
})
const { calculateTargets, selectProducts, products } = await import(pathToFileURL(join(ENGINE_OUT, 'engine.mjs')).href)

const LAB_REPORTS = JSON.parse(readFileSync(join(ROOT, 'src/config/lab-reports.json'), 'utf8'))
for (const [id, path] of Object.entries(LAB_REPORTS)) {
  if (id.startsWith('_')) continue
  if (!existsSync(join(ROOT, 'public', path))) {
    throw new Error(`lab-reports.json lists ${id} at ${path}, but public${path} does not exist`)
  }
}
const labReportPath = id => (id && LAB_REPORTS[id]) || null

const TODAY = new Date().toISOString().slice(0, 10)
const pages = []   // { path, priority } for the sitemap

// ── Formatting ───────────────────────────────────────────────────────────────

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const h = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
const timeLabel = m => (m < 60 ? `${m} min` : h(m))
const timeSlug = m => (m < 60 ? `${m}-min` : `${Math.floor(m / 60)}-${String(m % 60).padStart(2, '0')}`)
const durationWords = m => {
  const hh = Math.floor(m / 60), mm = m % 60
  if (!hh) return `${mm} minutes`
  return `${hh} hour${hh > 1 ? 's' : ''}${mm ? ` ${mm} minutes` : ''}`
}
const about = (n, step = 10) => Math.round(n / step) * step
const raceUrl = r => `/fuel/${r.slug}`
const timeUrl = (r, m) => `/fuel/${r.slug}/${timeSlug(m)}`
const productUrl = id => `/products/${id}`
const plannerUrl = (r, m) => {
  const p = new URLSearchParams({ race: r.prefill, utm_source: 'fuel_pages', utm_medium: 'organic', utm_campaign: `${r.slug}_${timeSlug(m)}` })
  if (r.sport !== 'tri') p.set('time', String(m))
  return `/planner/pro?${p}`
}

function writePage(path, html, priority = 0.6) {
  const file = path === '/' ? join(DIST, 'index.html') : join(DIST, path, 'index.html')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
  pages.push({ path, priority })
}

// ── Engine helpers ───────────────────────────────────────────────────────────

function targetsFor(race, minutes, overrides = {}) {
  return calculateTargets({ ...DEFAULT_INPUTS, race_type: race.id, goal_minutes: minutes, ...overrides })
}

/** Engine's product pick for these targets → schedule rows, sorted by time. */
function triSplits(race, minutes) {
  const f = TRI_SPLITS[race.id]
  if (!f) return null
  const swim = Math.round(minutes * f.swim), bike = Math.round(minutes * f.bike)
  return { swim, bike, run: minutes - swim - bike }
}

function scheduleFor(targets, splits = null) {
  const opts = splits ? { swim_minutes: splits.swim, bike_minutes: splits.bike, run_minutes: splits.run } : {}
  const sel = selectProducts(targets, [], 'us', opts)
  const events = []
  for (const item of sel) {
    for (const t of item.timing_minutes ?? []) {
      events.push({ t, product: item.product, note: item.note })
    }
  }
  events.sort((a, b) => a.t - b.t)
  const gels = sel.filter(s => s.product.type === 'gel' || s.product.type === 'ultra_gel')
  const gelCount = gels.reduce((n, s) => n + s.quantity, 0)
  const gelCarbs = gels.reduce((n, s) => n + s.quantity * (s.product.carbs_per_unit ?? 0), 0)
  return { sel, events, gelCount, gelCarbs }
}

function whenLabel(t, total) {
  if (t < 0) return `${-t} min before the start`
  if (t >= total) return `after the finish`
  return `at ${h(t)}`
}

// ── Layout ───────────────────────────────────────────────────────────────────

const CSS = `
:root{--teal:#48C4B0;--teal-d:#2f9c8a;--pink:#F64866;--ink:#1f2937;--mute:#6b7280;--line:#e5e7eb;--bg:#f8faf9}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--teal-d)}header.top{background:var(--teal);color:#fff;padding:14px 20px}header.top a{color:#fff;text-decoration:none;font-weight:600}
main{max-width:860px;margin:0 auto;padding:24px 20px 48px}h1{font-size:1.9rem;line-height:1.25;margin:.2em 0 .4em}h2{font-size:1.3rem;margin:2em 0 .5em}
.crumbs{font-size:.85rem;color:var(--mute)}.crumbs a{color:var(--mute)}
.lead{font-size:1.1rem}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:20px 0}
.kpi{background:#e9f7f4;border-radius:14px;padding:14px;text-align:center}.kpi b{display:block;font-size:1.9rem;color:#0f5b4f}.kpi span{font-size:.8rem;letter-spacing:.05em;text-transform:uppercase;color:#0f5b4f}.kpi small{display:block;color:var(--mute)}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden;font-size:.95rem}th,td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:left}th{background:#f1f5f4;font-weight:600}
.cta{display:inline-block;background:var(--pink);color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:14px;margin:8px 0}
.note{background:#fff;border-left:4px solid var(--teal);padding:10px 14px;border-radius:6px;margin:14px 0}
.disclaimer{font-size:.85rem;color:var(--mute);border-top:1px solid var(--line);margin-top:40px;padding-top:14px}
details{background:#fff;border-radius:10px;padding:10px 14px;margin:8px 0}summary{font-weight:600;cursor:pointer}
ol.sources li{margin:6px 0;font-size:.92rem}.pills a{display:inline-block;margin:4px 6px 4px 0;padding:4px 10px;border:1px solid var(--line);border-radius:999px;background:#fff;text-decoration:none;font-size:.9rem}
footer{font-size:.85rem;color:var(--mute);text-align:center;padding:20px}
@media(max-width:600px){.kpis{grid-template-columns:1fr}h1{font-size:1.5rem}}
`

function layout({ path, title, description, body, jsonld = [], crumbs = [] }) {
  const url = `${SITE}${path}`
  const crumbLd = crumbs.length ? [{
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE}${c.path}` })),
  }] : []
  const ld = [...crumbLd, ...jsonld].map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="en" href="${url}">
<link rel="alternate" hreflang="x-default" href="${url}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:site_name" content="Lecka Race Nutrition Planner">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="mcp-server" href="${MCP_URL}">
<style>${CSS}</style>
${ld}
</head>
<body>
<header class="top"><a href="/fuel">Lecka race fuelling</a> · <a href="/planner/pro">Planner</a></header>
<main>
${crumbs.length ? `<nav class="crumbs">${crumbs.map((c, i) => i < crumbs.length - 1 ? `<a href="${c.path}">${esc(c.name)}</a>` : esc(c.name)).join(' › ')}</nav>` : ''}
${body}
<p class="disclaimer"><strong>Disclaimer:</strong> ${esc(DISCLAIMER)}</p>
</main>
<footer>Targets generated by the <a href="/fuel/method">Lecka planner method</a> · <a href="${STORE_URL}">getlecka.com</a> · Last updated ${TODAY}</footer>
</body>
</html>
`
}

function furtherReading(keys) {
  return `<h2>Further reading</h2>
<p>From the Lecka Knowledge Hub:</p>
<ul>${keys.map(k => `<li><a href="${BLOG[k].url}">${esc(BLOG[k].title)}</a></li>`).join('')}</ul>`
}

function sourcesList(keys) {
  return `<ol class="sources">${keys.map(k => `<li>${esc(SOURCES[k].cite)} <a href="${SOURCES[k].url}" rel="nofollow noopener">${SOURCES[k].url.includes('doi.org') ? 'DOI' : 'Source'}</a></li>`).join('')}</ol>`
}

// ── Goal-time page ───────────────────────────────────────────────────────────

function goalTimePage(race, m) {
  const t = targetsFor(race, m)
  const splits = triSplits(race, m)
  const { events, gelCount } = scheduleFor(t, splits)
  const inRace = events.filter(e => e.t >= 0 && e.t < m)
  const inRaceGels = inRace.filter(e => /gel/.test(e.product.type))
  // Triathlon: summarise the engine's gel schedule by leg.
  const legOf = tm => !splits ? null : tm < splits.swim ? 'swim' : tm < splits.swim + splits.bike ? 'bike' : 'run'
  const legs = splits ? [
    { leg: 'Swim', key: 'swim', min: splits.swim },
    { leg: 'Bike', key: 'bike', min: splits.bike },
    { leg: 'Run', key: 'run', min: splits.run },
  ].map(l => {
    const gels = inRaceGels.filter(e => legOf(e.t) === l.key)
    return { ...l, gels, carbs: gels.reduce((n, e) => n + (e.product.carbs_per_unit ?? 0), 0) }
  }) : null
  const gelWord = n => `${n} gel${n === 1 ? '' : 's'}`
  const legGels = l => l.gels.length ? `${gelWord(l.gels.length)} (${l.carbs} g), ${l.gels.length === 1 ? `at ${h(l.gels[0].t)}` : `${h(l.gels[0].t)} to ${h(l.gels.at(-1).t)}`}` : 'Nothing'
  const label = timeLabel(m)
  const path = timeUrl(race, m)
  const title = `${race.name} in ${label}: carbs, gels, sodium and fluid per hour | Lecka`
  const noCarbs = t.carb_per_hour === 0
  const gelNames = [...new Set(events.filter(e => e.t >= 0 && e.t < m && /gel/.test(e.product.type)).map(e => e.product.name))]

  const variants = [
    ['Cool (under 15 °C)', { conditions: 'cool' }],
    ['Mild (15–20 °C)', {}],
    ['Warm (20–26 °C)', { conditions: 'warm' }],
    ['Hot (over 26 °C)', { conditions: 'hot' }],
    ['Humid', { conditions: 'humid' }],
    ['Female athlete', { gender: 'female' }],
    ['Salty sweater', { sweat_profile: 'salty' }],
    ['Trained athlete', { athlete_profile: 'trained' }],
    ['Easy effort', { effort: 'easy' }],
  ].map(([name, o]) => ({ name, t: targetsFor(race, m, o) }))
  const hot = variants.find(v => v.name.startsWith('Hot')).t

  const answer = noCarbs
    ? `For a ${race.long} in ${label}, you don't need carbohydrate during the race: at this length a normal pre-race meal covers your energy, and a carbohydrate mouth rinse or a sip of sports drink is optional. Drink to thirst; the plan's guide is about ${about(t.fluid_ml_per_hour)} ml of fluid per hour with about ${about(t.sodium_per_hour)} mg of sodium.`
    : `For a ${race.long} in ${label}${m >= 60 ? ` (${durationWords(m)})` : ''} at race pace, aim for about ${t.carb_per_hour} g of carbohydrate per hour (${t.total_carbs} g in total), about ${about(t.sodium_per_hour)} mg of sodium and ${about(t.fluid_ml_per_hour)} ml of fluid per hour in mild conditions. ${legs ? `The planner's default kit covers that with ${gelWord(legs[1].gels.length)} on the bike and ${gelWord(legs[2].gels.length)} on the run, and nothing during the swim. ` : gelCount === 1 ? `One gel covers that, at about ${h(inRaceGels[0]?.t ?? 20)}. ` : gelCount ? `The planner's default kit covers that with ${gelCount} gels, the first at about ${h(inRaceGels[0].t)} and the last at ${h(inRaceGels.at(-1).t)}. ` : ''}${m >= 240 ? 'Drink to thirst rather than to a schedule.' : ''}`

  const faq = [
    [`How many carbs per hour do I need for a ${race.long} in ${label}?`,
      noCarbs
        ? `None during the race. Events under about an hour don't need carbohydrate intake; a mouth rinse can help some athletes (Carter et al. 2004). Eat a normal carbohydrate meal 2–3 hours before.`
        : `About ${t.carb_per_hour} g per hour, ${t.total_carbs} g in total. The planner sets carbohydrate mainly by how long you race (Jeukendrup 2014), then adjusts for effort, training level, climbing and age.${t.carb_per_hour > 60 ? ' Above about 60 g per hour, products that combine glucose and fructose are absorbed better.' : ''}`],
    [`How many gels do I need for a ${label} ${race.name.toLowerCase()}?`,
      legs && t.carb_per_hour > 0
        ? `${gelCount} gels in the planner's default kit (${gelNames.join(', ')}): ${gelWord(legs[1].gels.length)} on the bike (${legs[1].carbs} g) and ${gelWord(legs[2].gels.length)} on the run (${legs[2].carbs} g), nothing during the swim. Other gels work too: divide your total carbohydrate (${t.total_carbs} g) by the carbs per gel.`
        : gelCount
        ? `${gelCount === 1 ? 'One gel' : `${gelCount} gels`} in the planner's default kit (${gelNames.join(', ')}), taken ${inRaceGels.map(e => h(e.t)).join(', ')} after the start. Other gels work too: divide your total carbohydrate (${t.total_carbs} g) by the carbs per gel.`
        : `None. For this length, gels during the race aren't needed.`],
    [`How much sodium and fluid should I take per hour?`,
      `About ${about(t.sodium_per_hour)} mg of sodium and ${about(t.fluid_ml_per_hour)} ml of fluid per hour in mild conditions, for an average sweater. Sweat rate and sweat saltiness vary a lot between people (Baker 2017), so use this as a starting point. ${m >= 240 ? 'In races of 4 hours or more, drink to thirst: drinking more than you sweat is the main cause of dangerously low blood sodium, and extra salt does not prevent it (Hew-Butler et al. 2015; Hoffman & Stuempfle 2015).' : ''} Sodium has not been shown to prevent cramps (Schwellnus et al. 2011).`],
    [`What changes if it's hot?`,
      `In hot conditions (over 26 °C) the planner raises fluid to about ${about(hot.fluid_ml_per_hour)} ml and sodium to about ${about(hot.sodium_per_hour)} mg per hour; carbohydrate stays around ${hot.carb_per_hour} g per hour. Slow your pace in the heat and keep drinking to thirst.`],
    [`Should I practise this fuelling in training?`,
      `Yes. Try the full plan in two or three long sessions before race day to check your stomach tolerates the amount and the products. Start lower if you usually take little during exercise, and build up.`],
  ]

  const scheduleRows = events.map(e =>
    `<tr><td>${esc(whenLabel(e.t, m))}${e.t >= 0 && e.t < m && legOf(e.t) ? ` (${legOf(e.t)})` : ''}</td><td><a href="${productUrl(e.product.id)}">${esc(e.product.name)}</a></td><td>${e.product.carbs_per_unit ?? '–'} g</td></tr>`).join('')

  const siblings = race.times.map(x => x === m ? `<a aria-current="page"><b>${timeLabel(x)}</b></a>` : `<a href="${timeUrl(race, x)}">${timeLabel(x)}</a>`).join('')

  const body = `
<h1>${esc(race.name)} in ${esc(label)}: race fuelling plan</h1>
<p class="lead">${esc(answer)}</p>
<div class="kpis">
  <div class="kpi"><span>Carbs / hour</span><b>${t.carb_per_hour} g</b><small>${t.total_carbs} g total</small></div>
  <div class="kpi"><span>Sodium / hour</span><b>${t.sodium_per_hour} mg</b><small>${t.total_sodium} mg total · ${t.sodium_mg_per_litre} mg/L</small></div>
  <div class="kpi"><span>Fluid / hour</span><b>${t.fluid_ml_per_hour} ml</b><small>${about(t.fluid_ml_per_hour * m / 60, 50)} ml total</small></div>
</div>
<p><a class="cta" href="${plannerUrl(race, m)}">Make it personal in the planner →</a><br><small>Adds your weight, sweat, weather, course and preferred products.</small></p>
<p class="note">Assumes: ${DEFAULT_INPUTS.weight_kg} kg male, intermediate athlete, race pace, mild weather (15–20 °C), average sweat saltiness, no caffeine.</p>
${(t.warnings ?? []).map(w => `<p class="note">${esc(w.message)}</p>`).join('')}

${legs && t.carb_per_hour > 0 ? `<h2>Fuel by leg</h2>
<p>Assumes splits of about ${h(splits.swim)} swim, ${h(splits.bike)} bike and ${h(splits.run)} run (transitions included). Most of the fuel goes on the bike, where eating is easiest; the run gels continue to about 15 minutes from the finish.</p>
<table><thead><tr><th>Leg</th><th>Time</th><th>Carbohydrate</th><th>Gels</th></tr></thead><tbody>
${legs.map(l => `<tr><td>${l.leg}</td><td>${h(l.min)}</td><td>${l.carbs ? `${l.carbs} g` : '–'}</td><td>${esc(legGels(l))}</td></tr>`).join('')}
</tbody></table>` : ''}
${inRace.length ? `<h2>Fuel schedule</h2>
<table><thead><tr><th>When</th><th>What</th><th>Carbs</th></tr></thead><tbody>${scheduleRows}</tbody></table>
<p><small>Example kit from Lecka's range. Any gel works: match the carbohydrate, and take each one over a few minutes with water.${legs ? ` The <a href="${plannerUrl(race, m)}">planner</a> rebuilds this from your own splits.` : ''}</small></p>` : ''}
${!inRace.length ? `<h2>What to take</h2>
<p>Nothing during the race. Eat a normal carbohydrate meal 2–3 hours before, and have something with carbohydrate and protein after the finish${events.some(e => e.t >= m) ? `, such as an <a href="${productUrl(events.find(e => e.t >= m).product.id)}">${esc(events.find(e => e.t >= m).product.name)}</a>` : ''}.</p>` : ''}
<h2>How the targets change</h2>
<table><thead><tr><th>Situation</th><th>Carbs / h</th><th>Sodium / h</th><th>Fluid / h</th></tr></thead><tbody>
${variants.map(v => `<tr><td>${esc(v.name)}</td><td>${v.t.carb_per_hour} g</td><td>${v.t.sodium_per_hour} mg</td><td>${v.t.fluid_ml_per_hour} ml</td></tr>`).join('')}
</tbody></table>

<h2>How these numbers are worked out</h2>
<p>Carbohydrate per hour comes from how long you race (${esc(durationWords(m))}), following the duration bands in Jeukendrup (2014) and the sports nutrition position statements, then adjusted for effort, training level, climbing and age. Fluid comes from conditions, sex and race length. Sodium is fluid multiplied by the sodium in your sweat: ${t.sodium_mg_per_litre} mg per litre for an average sweater (light 500, salty 1000), based on the ranges in Baker (2017) and Barnes et al. (2019). <a href="/fuel/method">Full method and sources</a>.</p>

<h2>Questions</h2>
${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}

${furtherReading(blogKeysFor(race.id, t.carb_per_hour))}

<h2>Other ${esc(race.name.toLowerCase())} finish times</h2>
<p class="pills">${siblings}</p>
<p><a href="${raceUrl(race)}">All ${esc(race.name.toLowerCase())} targets</a> · <a href="/fuel">Other races</a></p>

<h2>Sources</h2>
${sourcesList(['jeukendrup2014', 'thomas2016', 'burke2019', ...(noCarbs ? ['carter2004'] : []), 'baker2017', 'barnes2019', 'hewbutler2015', 'hoffman2015', 'schwellnus2011'])}
`

  const jsonld = [
    {
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ]
  if (inRace.length) {
    jsonld.push({
      '@context': 'https://schema.org', '@type': 'HowTo',
      name: `Fuelling a ${race.long} in ${label}`,
      description: answer,
      totalTime: `PT${Math.floor(m / 60)}H${m % 60}M`,
      supply: [...new Map(events.map(e => [e.product.id, e.product])).values()].map(p => ({ '@type': 'HowToSupply', name: p.name })),
      step: events.map((e, i) => ({
        '@type': 'HowToStep', position: i + 1,
        name: `${whenLabel(e.t, m)}: ${e.product.name}`,
        text: `${whenLabel(e.t, m)[0].toUpperCase()}${whenLabel(e.t, m).slice(1)}, take one ${e.product.name} (${e.product.carbs_per_unit ?? 0} g carbohydrate). ${e.note ?? ''}`.trim(),
      })),
    })
  }

  writePage(path, layout({
    path, title,
    description: noCarbs
      ? `${race.name} in ${label}: no carbs needed during the race. Fluid and sodium guide, method and sources.`
      : `${race.name} in ${label}: ${t.carb_per_hour} g carbs, ${t.sodium_per_hour} mg sodium and ${t.fluid_ml_per_hour} ml fluid per hour, a gel schedule, method and sources.`,
    body, jsonld,
    crumbs: [{ name: 'Race fuelling', path: '/fuel' }, { name: race.name, path: raceUrl(race) }, { name: label, path }],
  }), 0.7)

  return { m, label, t, gelCount }
}

// ── Race-type page ───────────────────────────────────────────────────────────

function racePage(race, rows) {
  const path = raceUrl(race)
  const lo = rows[0], hi = rows[rows.length - 1]
  const lead = `Carbohydrate, sodium and fluid targets for a ${race.long} at common finish times, from the same engine as the Lecka race planner. At race pace in mild weather, targets run from ${lo.t.carb_per_hour} g of carbohydrate per hour at ${lo.label} to ${hi.t.carb_per_hour} g per hour at ${hi.label}: longer races need more carbohydrate per hour.`
  const body = `
<h1>${esc(race.name)} fuelling: carbs, sodium and fluid by finish time</h1>
<p class="lead">${esc(lead)}</p>
<table><thead><tr><th>Finish time</th><th>Carbs / h</th><th>Total carbs</th><th>Sodium / h</th><th>Fluid / h</th><th>Gels</th></tr></thead><tbody>
${rows.map(r => `<tr><td><a href="${timeUrl(race, r.m)}">${r.label}</a></td><td>${r.t.carb_per_hour} g</td><td>${r.t.total_carbs} g</td><td>${r.t.sodium_per_hour} mg</td><td>${r.t.fluid_ml_per_hour} ml</td><td>${r.gelCount || '–'}</td></tr>`).join('')}
</tbody></table>
<p class="note">Assumes: ${DEFAULT_INPUTS.weight_kg} kg male, intermediate athlete, race pace, mild weather, average sweat saltiness. Each finish time has its own page with a fuel schedule and how heat, sex and sweat change the numbers.</p>
<p><a class="cta" href="${plannerUrl(race, rows[Math.floor(rows.length / 2)].m)}">Plan your own ${esc(race.name.toLowerCase())} →</a></p>
<h2>Method</h2>
<p>Carbohydrate per hour depends mainly on race duration (Jeukendrup 2014). Sodium follows fluid, at the sodium concentration of an average athlete's sweat (Baker 2017). In races of 4 hours or more, drink to thirst (Hew-Butler et al. 2015). <a href="/fuel/method">Full method and sources</a>.</p>
${furtherReading(blogKeysFor(race.id, hi.t.carb_per_hour))}
<p><a href="/fuel">Other races</a></p>
`
  writePage(path, layout({
    path,
    title: `${race.name} fuelling by finish time: carbs, gels, sodium, fluid | Lecka`,
    description: `${race.name} race nutrition by goal time: carbs (${lo.t.carb_per_hour}–${hi.t.carb_per_hour} g/h), sodium and fluid per hour, gel counts, method and sources.`,
    body,
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'ItemList', name: `${race.name} fuelling plans by finish time`,
      itemListElement: rows.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${timeUrl(race, r.m)}`, name: `${race.name} in ${r.label}` })),
    }],
    crumbs: [{ name: 'Race fuelling', path: '/fuel' }, { name: race.name, path }],
  }), 0.8)
}

// ── Index, method, products ─────────────────────────────────────────────────

function indexPage(summary) {
  const body = `
<h1>Race fuelling: carbs, sodium and fluid per hour</h1>
<p class="lead">How much to eat and drink during a race, by distance and finish time. Every number comes from the Lecka race planner's engine, which follows published sports nutrition research. Pick your race, or make a personal plan in the planner.</p>
<table><thead><tr><th>Race</th><th>Finish times</th><th>Carbs / h</th></tr></thead><tbody>
${summary.map(s => `<tr><td><a href="${raceUrl(s.race)}">${esc(s.race.name)}</a></td><td>${s.rows.map(r => `<a href="${timeUrl(s.race, r.m)}">${r.label}</a>`).join(' · ')}</td><td>${s.rows[0].t.carb_per_hour}–${s.rows[s.rows.length - 1].t.carb_per_hour} g</td></tr>`).join('')}
</tbody></table>
<p><a class="cta" href="/planner/pro?utm_source=fuel_pages&utm_medium=organic&utm_campaign=index">Open the planner →</a></p>
<p><a href="/fuel/method">Method and sources</a> · <a href="/products">Lecka products and lab reports</a></p>
<h2>For AI assistants</h2>
<p>These targets are also available as an MCP server at <code>${MCP_URL}</code> (tools: calculate_fueling_plan, get_products, get_nutrition_data). See <a href="/llms.txt">llms.txt</a>.</p>
`
  writePage('/fuel', layout({
    path: '/fuel',
    title: 'Race fuelling by distance and finish time: carbs, sodium, fluid | Lecka',
    description: 'Carbs, sodium and fluid per hour for 5K to ultra, cycling and triathlon, by finish time. Gel schedules, method and verified sources.',
    body, crumbs: [{ name: 'Race fuelling', path: '/fuel' }],
  }), 0.9)
}

function methodPage() {
  const body = `
<h1>How the Lecka planner sets race fuelling targets</h1>
<p class="lead">The planner turns race length, effort, conditions and a few facts about the athlete into three hourly targets: carbohydrate, sodium and fluid. This page explains each step and the research behind it.</p>
<h2>Carbohydrate</h2>
<p>Duration sets the starting point, following the duration bands in Jeukendrup (2014): little or nothing for races under about an hour, where a carbohydrate mouth rinse can help (Carter et al. 2004); around 30–60 g per hour for 1–2.5 hours; and up to about 90 g per hour for the longest events, which needs glucose–fructose products because a single sugar is absorbed at up to about 60 g per hour. The planner then adjusts for effort, training level, course climbing and, if given, age. Position statements from the Academy of Nutrition and Dietetics, Dietitians of Canada and ACSM (Thomas et al. 2016) and World Athletics (Burke et al. 2019) give the same overall framework.</p>
<h2>Fluid</h2>
<p>Fluid targets come from conditions (cool to hot and humid), sex and race length. Sweat rates vary widely between athletes (Sawka et al. 2007; Barnes et al. 2019), so the target is a starting point. In races of 4 hours or more the planner advises drinking to thirst: drinking more than you sweat is the main cause of dangerously low blood sodium (Hew-Butler et al. 2015).</p>
<h2>Sodium</h2>
<p>Sodium is fluid multiplied by the sodium concentration of sweat: 500 mg per litre for light sweaters, 700 for average and 1000 for salty sweaters, within the ranges reported by Baker (2017) and Barnes et al. (2019). Sodium supplements did little to prevent low blood sodium in a 161 km race, where avoiding overdrinking mattered most (Hoffman & Stuempfle 2015). The evidence that sodium during exercise improves performance is limited (McCubbin & Costa 2018), with one half-ironman trial showing a benefit (Del Coso et al. 2016). Sodium has not been shown to prevent cramps: in 210 Ironman triathletes, cramping was linked to faster racing and earlier cramps, not dehydration or blood sodium (Schwellnus et al. 2011).</p>
<h2>Limits</h2>
<p>These are population-based estimates for healthy adults. Individual sweat rate, gut tolerance and the conditions on the day matter more than any formula. Test your plan in training, and see a doctor or sports dietitian for medical questions.</p>
${furtherReading(['carbTolerance', 'glucoseFructose', 'elevation', 'temperature', 'sweatRate'])}
<h2>Sources</h2>
${sourcesList(Object.keys(SOURCES))}
<p><a href="/fuel">Targets by race and finish time</a></p>
`
  writePage('/fuel/method', layout({
    path: '/fuel/method',
    title: 'Race fuelling method and sources: carbs, sodium, fluid | Lecka',
    description: 'How the Lecka race planner sets carbohydrate, sodium and fluid targets, with the peer-reviewed sources behind each step.',
    body,
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'Article',
      headline: 'How the Lecka planner sets race fuelling targets',
      author: { '@type': 'Organization', name: 'Lecka', url: STORE_URL },
      publisher: { '@type': 'Organization', name: 'Lecka', url: STORE_URL },
      dateModified: TODAY,
      citation: Object.values(SOURCES).map(s => s.cite),
    }],
    crumbs: [{ name: 'Race fuelling', path: '/fuel' }, { name: 'Method', path: '/fuel/method' }],
  }), 0.8)
}

const PRODUCT_TYPES = new Set(['gel', 'ultra_gel', 'bar'])
const TYPE_LABEL = { gel: 'Energy gel', ultra_gel: 'Ultra gel', bar: 'Energy bar' }

function productPage(p) {
  const path = productUrl(p.id)
  const lab = labReportPath(p.lab_report)
  const us = p.regions?.us?.variants?.[0]
  const facts = [
    ['Energy', p.energy_kcal_per_unit != null && `${p.energy_kcal_per_unit} kcal (${p.energy_kj_per_unit} kJ)`],
    ['Carbohydrate', p.carbs_per_unit != null && `${p.carbs_per_unit} g`],
    ['of which sugars', p.sugars_per_unit != null && `${p.sugars_per_unit} g`],
    ['Glucose / fructose / sucrose', p.glucose_per_unit != null && `${p.glucose_per_unit} / ${p.fructose_per_unit} / ${p.sucrose_per_unit} g`],
    ['Fat', p.fat_per_unit != null && `${p.fat_per_unit} g`],
    ['Protein', p.protein_per_unit != null && `${p.protein_per_unit} g`],
    ['Fibre', p.fibre_per_unit != null && `${p.fibre_per_unit} g`],
    ['Sodium', p.sodium_per_unit != null && `${p.sodium_per_unit} mg`],
    ['Potassium', p.potassium_per_unit != null && `${p.potassium_per_unit} mg`],
    ['Caffeine', `${p.caffeine_mg ?? 0} mg`],
    ['Net weight', p.net_weight_g != null && `${p.net_weight_g} g`],
  ].filter(([, v]) => v)
  const badges = [p.vegan && 'vegan', p.gluten_free && 'gluten-free', p.maltodextrin_free && 'no maltodextrin', p.dual_transporter && 'glucose + fructose'].filter(Boolean)
  const ingredients = Array.isArray(p.ingredients) ? p.ingredients.join(', ') : p.ingredients

  const body = `
<h1>${esc(p.name)}</h1>
<p class="lead">${esc(TYPE_LABEL[p.type])} with ${p.carbs_per_unit} g carbohydrate and ${p.sodium_per_unit ?? 0} mg sodium per ${p.type === 'bar' ? 'bar' : 'pouch'}${badges.length ? ` · ${badges.join(' · ')}` : ''}.</p>
<h2>Nutrition per ${p.type === 'bar' ? 'bar' : 'pouch'}</h2>
<table><tbody>${facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
${ingredients ? `<h2>Ingredients</h2><p>${esc(ingredients)}</p>` : ''}
${p.allergen_advice ? `<p><strong>Allergens:</strong> ${esc(p.allergen_advice)}</p>` : ''}
<h2>Lab report</h2>
${p.lab_report
    ? (lab
      ? `<p>Nutrition values checked by an independent laboratory: <a href="${lab}">report ${esc(p.lab_report)}</a>${p.lab_date ? `, ${esc(p.lab_date)}` : ''} (PDF).</p>`
      : `<p>Nutrition values checked by an independent laboratory (report ${esc(p.lab_report)}${p.lab_date ? `, ${esc(p.lab_date)}` : ''}). The report will be published here.</p>`)
    : '<p>No published lab report for this product yet.</p>'}
<p><a class="cta" href="${STORE_URL}?utm_source=fuel_pages&utm_medium=organic&utm_campaign=product_${p.id}">Buy at getlecka.com →</a></p>
<p><a href="/products">All products</a> · <a href="/fuel">Race fuelling by distance</a></p>
`
  const ld = {
    '@context': 'https://schema.org', '@type': 'Product',
    name: `Lecka ${p.name}`, sku: p.id, brand: { '@type': 'Brand', name: 'Lecka' },
    category: TYPE_LABEL[p.type],
    description: `${TYPE_LABEL[p.type]}: ${p.carbs_per_unit} g carbohydrate, ${p.sodium_per_unit ?? 0} mg sodium${p.caffeine_mg ? `, ${p.caffeine_mg} mg caffeine` : ''}.`,
    url: `${SITE}${path}`,
    ...(p.ean13_single ? { gtin13: String(p.ean13_single) } : {}),
    nutrition: {
      '@type': 'NutritionInformation',
      servingSize: `${p.net_weight_g ?? ''} g`.trim(),
      ...(p.energy_kcal_per_unit != null ? { calories: `${p.energy_kcal_per_unit} kcal` } : {}),
      ...(p.carbs_per_unit != null ? { carbohydrateContent: `${p.carbs_per_unit} g` } : {}),
      ...(p.sugars_per_unit != null ? { sugarContent: `${p.sugars_per_unit} g` } : {}),
      ...(p.fat_per_unit != null ? { fatContent: `${p.fat_per_unit} g` } : {}),
      ...(p.protein_per_unit != null ? { proteinContent: `${p.protein_per_unit} g` } : {}),
      ...(p.fibre_per_unit != null ? { fiberContent: `${p.fibre_per_unit} g` } : {}),
      ...(p.sodium_per_unit != null ? { sodiumContent: `${p.sodium_per_unit} mg` } : {}),
    },
    ...(us ? { offers: {
      '@type': 'Offer', price: us.price, priceCurrency: 'USD', availability: 'https://schema.org/InStock',
      url: STORE_URL, description: `Pack of ${us.units_per_pack}`, eligibleQuantity: { '@type': 'QuantitativeValue', value: us.units_per_pack },
    } } : {}),
    ...(lab ? { subjectOf: { '@type': 'DigitalDocument', name: `Lab report ${p.lab_report}`, url: `${SITE}${lab}`, encodingFormat: 'application/pdf' } } : {}),
  }
  writePage(path, layout({
    path,
    title: `Lecka ${p.name}: nutrition facts, ingredients and lab report`,
    description: `Lecka ${p.name}: ${p.carbs_per_unit} g carbs, ${p.sodium_per_unit ?? 0} mg sodium per serving. Full nutrition, ingredients and third-party lab report.`,
    body, jsonld: [ld],
    crumbs: [{ name: 'Products', path: '/products' }, { name: p.name, path }],
  }), 0.6)
}

function productsIndex(list) {
  const body = `
<h1>Lecka products: nutrition and lab reports</h1>
<p class="lead">Real-food energy gels and bars. Nutrition per serving, with independent lab reports where available.</p>
<table><thead><tr><th>Product</th><th>Type</th><th>Carbs</th><th>Sodium</th><th>Caffeine</th><th>Lab report</th></tr></thead><tbody>
${list.map(p => `<tr><td><a href="${productUrl(p.id)}">${esc(p.name)}</a></td><td>${TYPE_LABEL[p.type]}</td><td>${p.carbs_per_unit} g</td><td>${p.sodium_per_unit ?? 0} mg</td><td>${p.caffeine_mg ?? 0} mg</td><td>${labReportPath(p.lab_report) ? `<a href="${labReportPath(p.lab_report)}">PDF</a>` : p.lab_report ? 'tested' : '–'}</td></tr>`).join('')}
</tbody></table>
`
  writePage('/products', layout({
    path: '/products',
    title: 'Lecka energy gels and bars: nutrition facts and lab reports',
    description: 'Carbohydrate, sodium and caffeine per serving for every Lecka gel and bar, with independent lab reports.',
    body, crumbs: [{ name: 'Products', path: '/products' }],
  }), 0.6)
}

// ── Machine-readable files ───────────────────────────────────────────────────

function writeFile(name, text) { writeFileSync(join(DIST, name), text) }

// Served by Vercel with status 404 for unknown /fuel/* and /products/* paths
// (vercel.json keeps those out of the SPA catch-all). Not in the sitemap.
function notFoundPage() {
  const html = layout({
    path: '/404', title: 'Page not found | Lecka race fuelling',
    description: 'This page does not exist.',
    body: `<h1>Page not found</h1>
<p class="lead">There's no fuelling guide at this address.</p>
<p><a href="/fuel">All race fuelling guides</a> · <a href="/products">Products</a> · <a href="/planner/pro">Build your own plan</a></p>`,
  })
    .replace(/<link rel="(canonical|alternate)"[^>]*>\n/g, '')
    .replace(/<meta property="og:url"[^>]*>\n/, '')
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">')
  writeFile('404.html', html)
}

function sitemap() {
  const urls = [{ path: '/', priority: 1 }, { path: '/planner/pro', priority: 0.9 }, ...pages]
  writeFile('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u.path === '/' ? '' : u.path}</loc><lastmod>${TODAY}</lastmod><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`)
}

function robots() {
  writeFile('robots.txt', `# Lecka race planner
User-agent: *
Allow: /
Disallow: /admin
Disallow: /dashboard
Disallow: /plan/
Disallow: /feedback/
Disallow: /auth/
Allow: /api/products
Disallow: /api/

# AI search and assistants are welcome on the public pages
User-agent: GPTBot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: ClaudeBot
User-agent: Claude-User
User-agent: Claude-SearchBot
User-agent: Google-Extended
User-agent: Applebot-Extended
Allow: /
Disallow: /admin
Disallow: /dashboard
Disallow: /plan/
Disallow: /feedback/
Disallow: /auth/
Allow: /api/products
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`)
}

function llms(summary, productList) {
  const intro = `# Lecka Race Nutrition Planner

> Free race fuelling planner by Lecka, a real-food energy gel and bar brand. It calculates carbohydrate, sodium and fluid per hour for running (5K to 100K), cycling and triathlon from race duration, effort, conditions and the athlete, and builds a gel schedule. Targets follow published sports nutrition research. General guidance for healthy adults, not medical advice.

- Planner (interactive): ${SITE}/planner/pro
- MCP server (for AI assistants): ${MCP_URL} — tools: calculate_fueling_plan (targets, gel count, schedule guidance, cart link), get_products (catalog, regional prices), get_nutrition_data (full nutrition, lab report)
- Product API (JSON): ${SITE}/api/products
- Store: ${STORE_URL}
`
  const lists = `
## Method
- [How targets are set, with sources](${SITE}/fuel/method)

## Targets by race and finish time
${summary.map(s => `- [${s.race.name}](${SITE}${raceUrl(s.race)}): ${s.rows.map(r => `[${r.label}](${SITE}${timeUrl(s.race, r.m)})`).join(', ')}`).join('\n')}

## Products
- [All products with nutrition and lab reports](${SITE}/products)
${productList.map(p => `- [${p.name}](${SITE}${productUrl(p.id)}): ${p.carbs_per_unit} g carbs, ${p.sodium_per_unit ?? 0} mg sodium${p.caffeine_mg ? `, ${p.caffeine_mg} mg caffeine` : ''}`).join('\n')}
`
  writeFile('llms.txt', intro + lists)

  const full = [intro,
    '## Method\n',
    'Carbohydrate per hour is set mainly by race duration (Jeukendrup 2014): little or none under about an hour, about 30–60 g/h for 1–2.5 h, up to about 90 g/h for the longest events using glucose–fructose products. It is then adjusted for effort, training level, climbing and age. Fluid comes from conditions, sex and race length; in races of 4 h or more, drink to thirst (Hew-Butler et al. 2015). Sodium = fluid × sweat sodium concentration (light 500, average 700, salty 1000 mg/L; Baker 2017, Barnes et al. 2019). Sodium does not prevent cramps (Schwellnus et al. 2011).\n',
    'Default assumptions for the tables below: 70 kg male, intermediate athlete, race pace, mild weather (15–20 °C), average sweat saltiness, no caffeine.\n',
    '## Targets (carbs g/h · sodium mg/h · fluid ml/h · total carbs g · gels)\n',
    ...summary.map(s => `### ${s.race.name}\n${s.rows.map(r => `- ${r.label}: ${r.t.carb_per_hour} g/h · ${r.t.sodium_per_hour} mg/h · ${r.t.fluid_ml_per_hour} ml/h · ${r.t.total_carbs} g · ${r.gelCount} gels — ${SITE}${timeUrl(s.race, r.m)}`).join('\n')}\n`),
    '## Products (per serving)\n',
    ...productList.map(p => `- ${p.name} (${TYPE_LABEL[p.type]}): ${p.energy_kcal_per_unit ?? '?'} kcal, ${p.carbs_per_unit} g carbs, ${p.sugars_per_unit ?? '?'} g sugars, ${p.sodium_per_unit ?? 0} mg sodium, ${p.caffeine_mg ?? 0} mg caffeine, ${p.net_weight_g ?? '?'} g${p.lab_report ? `; lab report ${p.lab_report}${labReportPath(p.lab_report) ? ` ${SITE}${labReportPath(p.lab_report)}` : ''}` : ''}. Ingredients: ${Array.isArray(p.ingredients) ? p.ingredients.join(', ') : p.ingredients ?? 'see product page'}.`),
    '\n## Sources\n',
    ...Object.values(SOURCES).map(s => `- ${s.cite} ${s.url}`),
    `\n## Disclaimer\n${DISCLAIMER}\n`,
  ].join('\n')
  writeFile('llms-full.txt', full)
}

// ── Run ──────────────────────────────────────────────────────────────────────

if (!existsSync(DIST)) throw new Error('dist/ not found: run vite build first')

const summary = RACES.map(race => {
  const rows = race.times.map(m => goalTimePage(race, m))
  racePage(race, rows)
  return { race, rows }
})
indexPage(summary)
methodPage()
const productList = products.filter(p => PRODUCT_TYPES.has(p.type) && p.carbs_per_unit != null)
productList.forEach(productPage)
productsIndex(productList)
sitemap()
notFoundPage()
robots()
llms(summary, productList)

console.log(`[fuel-pages] wrote ${pages.length} pages, sitemap.xml, robots.txt, llms.txt, llms-full.txt`)
