/**
 * ResultsPage.jsx
 *
 * Renders the complete race-day nutrition plan:
 *   1. Hero header — race name / type, duration, effort, conditions
 *   2. NutritionSummary — carbs / sodium / fluid per hour + totals
 *   3. ProductCards — what to buy, how many boxes, line price
 *   4. Shop CTA — Shopify cart link
 *   5. RaceTimeline — compact visual bar + phase-grouped schedule
 *   6. EmailCapture — POST /api/send-plan
 *   7. Start over footer
 */

import React, { useState, useMemo, useEffect, useRef } from 'react'
import { useTranslation, Trans } from 'react-i18next'
import { buildCartURLFromAggregated }                  from '../engine/shopify-link.js'
import { appendCartTracking, logCartClick }            from '../engine/cart-tracking.js'
import { computeCartItems, computeLinePrice, isAvailableInRegion } from '../engine/region-utils.js'
import { isEmbedded, notifyEmailCapture, embedCartURL, getSavedRegion, saveRegion, getRegionConfig } from '../embed.js'
import Nav from './Nav.jsx'
import regionsConfig from '../config/regions.json'
import FALLBACK_PRODUCTS from '../config/products.json'
import researchMarkdown from '../../NUTRITION_RESEARCH_ANALYSIS.md?raw'
import { useProducts } from '../hooks/useProducts.js'
import LanguageSwitcher from './LanguageSwitcher.jsx'
import i18n from '../i18n.js'
import { getRaceLabel, getEffortLabel, getConditionLabel, translateNote } from '../i18n-utils.js'
import { formatAddonSummary } from '../engine/kit-calculator.js'
import { getIntakeWindows } from '../engine/product-selector.js'
import ShareModal from './ShareModal.jsx'
import PlanLeftColumn from './PlanLeftColumn.jsx'
import PlanRightColumn from './PlanRightColumn.jsx'
import PlanProductEditor, { ADDON_CATALOG } from './PlanProductEditor.jsx'
import GutTrainingTab from './GutTrainingTab.jsx'
import PreFuelSection from './PreFuelSection.jsx'
import COMPETITOR_PRODUCTS from '../config/competitor-products.json'

// ── ClaudeBanner ──────────────────────────────────────────────────────────────

function ClaudeBanner() {
  const { t } = useTranslation('results')
  if (isEmbedded) return null
  return (
    <div className="mt-8 rounded-2xl border border-gray-100 bg-[#F9F9F9] px-5 py-5">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#48C4B0] mb-1">
        {t('claude.banner.eyebrow')}
      </p>
      <p className="text-sm font-bold text-[#1B1B1B] mb-1">
        {t('claude.banner.title')}
      </p>
      <p className="text-xs text-gray-500 leading-relaxed mb-4">
        {t('claude.banner.body')}
      </p>
      <a
        href="https://claude.ai/new?hint=lecka+race+nutrition"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 bg-[#1B1B1B] text-white text-xs
                   font-semibold rounded-full px-4 py-2.5 hover:opacity-80 transition-opacity"
      >
        {t('claude.banner.cta')}
      </a>
      <a
        href="/claude"
        className="ml-4 text-xs text-gray-400 hover:text-gray-600 underline"
      >
        {t('claude.banner.whatIsThis')}
      </a>
    </div>
  )
}

// ── Constants ─────────────────────────────────────────────────────────────────


const ELEVATION_MODIFIER_PCT = {
  rolling:    5,
  hilly:      10,
  very_hilly: 15,
  mountain:   22,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDuration(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} min`
  if (m === 0) return `${h}h`
  return `${h}h ${m}min`
}

function formatPrice(amount, symbol, decimals = 2) {
  const num = decimals === 0
    ? Math.round(amount).toLocaleString('en-US')
    : amount.toFixed(decimals)
  return `${symbol}${num}`
}

function formatTimingLabel(minutes, totalDuration, t) {
  if (minutes < 0) return `T-${Math.abs(minutes)} min`
  if (minutes >= totalDuration) {
    const postMin = minutes - totalDuration
    if (postMin > 0) return `+${postMin} min`
    return t ? t('timing.finish') : 'Finish'
  }
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h > 0 && m > 0) return `${h}h ${m}m`
  if (h > 0)          return `${h}h`
  return `${minutes} min`
}

function minutesToKmRange(minutes, totalMinutes, totalKm) {
  if (!totalKm || totalKm <= 0 || minutes < 0 || minutes >= totalMinutes) return null
  const fraction = minutes / totalMinutes
  const km = fraction * totalKm
  const lo = Math.max(1, Math.floor(km))
  const hi = lo + 1
  return `km ${lo}–${hi}`
}

function timingPhase(minutes, totalDuration) {
  if (minutes < 0)              return 'before'
  if (minutes >= totalDuration) return 'after'
  return 'during'
}

function buildTimeline(selection, totalDuration) {
  const events = []
  for (const item of selection) {
    if (!item.timing_minutes) continue
    for (const t of item.timing_minutes) {
      events.push({
        time:    t,
        product: item.product,
        note:    item.note,
        phase:   timingPhase(t, totalDuration),
        isAddon: item.isAddon ?? false,
      })
    }
  }
  events.sort((a, b) => a.time - b.time)
  return events
}

// One plain sentence a first-timer can act on, e.g.
// "1 bar before the start · 5 gels during the race, one every ~60 min · drink ~650 ml per hour"
function summaryKind(product) {
  const type = product?.type
  if (type === 'gel' || type === 'ultra_gel' || type === 'variety_pack') return 'gel'
  if (type === 'bar' || type === 'bar_variety_pack') return 'bar'
  return 'item'
}

function buildPlanSummary(timeline, fluidPerHour, t) {
  const countItems = events => {
    const counts = { gel: 0, bar: 0, item: 0 }
    for (const e of events) counts[summaryKind(e.product)]++
    return ['gel', 'bar', 'item']
      .filter(k => counts[k] > 0)
      .map(k => t(`summary.${k}`, { count: counts[k] }))
      .join(' + ')
  }
  const parts = []
  const before = timeline.filter(e => e.phase === 'before')
  const during = timeline.filter(e => e.phase === 'during')
  if (before.length) parts.push(t('summary.before', { items: countItems(before) }))
  if (during.length) {
    let text = t('summary.during', { items: countItems(during) })
    if (during.length >= 2) {
      const gap = (during[during.length - 1].time - during[0].time) / (during.length - 1)
      const rounded = Math.max(5, Math.round(gap / 5) * 5)
      text += ', ' + t('summary.every', { min: rounded })
    }
    parts.push(text)
  }
  // Exact value: it sits right above the fluid tile, and two different numbers confuse
  if (fluidPerHour > 0) parts.push(t('summary.drink', { ml: fluidPerHour }))
  return parts
}

// Distribute addon quantities evenly across the race window (first at 20 min).
function buildAddonTimelineItems(resolvedAddonItems, totalDurationMinutes) {
  return resolvedAddonItems.map(({ product, quantity }) => {
    const firstIntake = 20
    let slots
    if (quantity <= 1) {
      slots = [firstIntake]
    } else {
      const lastSlot = totalDurationMinutes - 1
      slots = Array.from({ length: quantity }, (_, i) =>
        Math.round(firstIntake + (i * (lastSlot - firstIntake)) / (quantity - 1))
      )
    }
    return { product, quantity, timing_minutes: slots, note: 'Add-on — buy separately', isAddon: true }
  })
}

function aggregateByProduct(selection, region = 'us', manualQty = null, catalog = FALLBACK_PRODUCTS) {
  const map = {}
  for (const item of selection) {
    const id = item.product.id
    if (!map[id]) map[id] = { product: item.product, totalUnits: 0 }
    map[id].totalUnits += item.quantity
  }

  if (manualQty !== null) {
    for (const [id, units] of Object.entries(manualQty)) {
      if (units <= 0) {
        delete map[id]
      } else if (map[id]) {
        map[id].totalUnits = units
      } else {
        const product = catalog.find(p => p.id === id && (p.type === 'gel' || p.type === 'ultra_gel' || p.type === 'bar'))
        if (product) map[id] = { product, totalUnits: units }
      }
    }
  }

  return Object.values(map)
    .map(({ product, totalUnits }) => {
      const cartItems = computeCartItems(product, region, totalUnits)
      const linePrice = computeLinePrice(product, region, totalUnits)
      const cartUnits = cartItems.reduce((s, item) => s + item.quantity * item.units_per_pack, 0)
      return { product, totalUnits, cartItems, linePrice, cartUnits }
    })
    .filter(row => row.cartItems.length > 0)
}

function computeTrainingInfo(aggregated) {
  let gelRaceUnits = 0, gelCartUnits = 0
  let barRaceUnits = 0, barCartUnits = 0
  for (const row of aggregated) {
    if (row.product.type === 'gel' || row.product.type === 'ultra_gel' || row.product.type === 'variety_pack') {
      gelRaceUnits += row.totalUnits
      gelCartUnits += row.cartUnits
    } else if (row.product.type === 'bar') {
      barRaceUnits += row.totalUnits
      barCartUnits += row.cartUnits
    }
  }
  const gelOverage = gelCartUnits - gelRaceUnits
  const barOverage = barCartUnits - barRaceUnits
  return {
    hasOverage:    gelOverage > 0 || barOverage > 0,
    gelRaceUnits, gelCartUnits, gelOverage,
    barRaceUnits, barCartUnits, barOverage,
  }
}

function computeProvidedNutrition(selection, manualQty, totalDurationMinutes, catalog = FALLBACK_PRODUCTS, addonItems = []) {
  const qtyMap = {}
  const productById = {}

  for (const item of selection) {
    const id = item.product.id
    qtyMap[id] = (qtyMap[id] || 0) + item.quantity
    productById[id] = item.product
  }

  if (manualQty) {
    for (const [id, qty] of Object.entries(manualQty)) {
      if (qty <= 0) {
        delete qtyMap[id]
      } else {
        qtyMap[id] = qty
        if (!productById[id]) {
          const p = catalog.find(p => p.id === id)
          if (p) productById[id] = p
        }
      }
    }
  }

  let totalCarbs = 0
  let totalSodium = 0
  for (const [id, qty] of Object.entries(qtyMap)) {
    const product = productById[id]
    if (!product) continue
    totalCarbs  += (product.carbs_per_unit  || 0) * qty
    totalSodium += (product.sodium_per_unit || 0) * qty
  }

  for (const { product, quantity } of addonItems) {
    if (!product || !quantity) continue
    totalCarbs  += (product.carbs_per_unit  || 0) * quantity
    totalSodium += (product.sodium_per_unit || 0) * quantity
  }

  const durationHours = totalDurationMinutes / 60
  return {
    total_carbs_provided:       Math.round(totalCarbs),
    total_sodium_provided:      Math.round(totalSodium),
    carbs_per_hour_provided:    durationHours > 0 ? Math.round(totalCarbs  / durationHours) : 0,
    sodium_per_hour_provided:   durationHours > 0 ? Math.round(totalSodium / durationHours) : 0,
  }
}

/**
 * Group during-phase events by product and derive a compact schedule string.
 * Returns array of { product, note, count, scheduleText }
 */
function buildDuringGroups(duringEvents, t, totalDurationMinutes, totalKm) {
  const byProduct = {}
  for (const ev of duringEvents) {
    const id = ev.product.id
    if (!byProduct[id]) byProduct[id] = { product: ev.product, note: ev.note, times: [], isAddon: ev.isAddon ?? false }
    byProduct[id].times.push(ev.time)
  }

  return Object.values(byProduct).map(({ product, note, times, isAddon }) => {
    const labels = times.map(tv => {
      const timeLabel = formatTimingLabel(tv, Infinity, t)
      const km = minutesToKmRange(tv, totalDurationMinutes, totalKm)
      return km ? `${timeLabel} (${km})` : timeLabel
    })
    const scheduleText = labels.join(' · ')
    return { product, note, count: times.length, scheduleText, isAddon }
  })
}

const isGelType = type => type === 'gel' || type === 'ultra_gel'

/**
 * Pick `count` new gel times inside the intake windows, each in the biggest
 * gap left by the gels already planned (`taken`, all products). A gap at a
 * window edge is filled at the edge; a gap between two gels at its midpoint.
 */
function placeExtraGels(taken, count, windows) {
  const all = [...taken]
  const added = []
  for (let n = 0; n < count; n++) {
    let best = null
    for (const w of windows) {
      const pts = all.filter(t => t >= w.start && t <= w.end).sort((a, b) => a - b)
      // Equal gaps: prefer the one farthest from gels added in this call, so
      // several extras spread over the race instead of bunching at the start.
      const spread = t => added.length ? Math.min(...added.map(x => Math.abs(x - t))) : 0
      const consider = (score, t) => {
        if (!best || score > best.score + 1 || (score >= best.score - 1 && spread(t) > spread(best.t))) best = { score, t }
      }
      if (!pts.length) { consider(Infinity, w.start); continue }
      consider(pts[0] - w.start, w.start)
      consider(w.end - pts[pts.length - 1], w.end)
      for (let i = 1; i < pts.length; i++) {
        consider((pts[i] - pts[i - 1]) / 2, Math.round((pts[i] + pts[i - 1]) / 2))
      }
    }
    if (!best) break
    all.push(best.t)
    added.push(best.t)
  }
  return added
}

/**
 * Keep `keep` of the gel times, evenly spaced by position (first and last
 * kept), so the rest stay spread over the race instead of all being cut
 * from the end.
 */
function thinGels(times, keep) {
  const t = [...times].sort((a, b) => a - b)
  if (keep >= t.length) return t
  if (keep <= 1) return t.slice(0, keep)
  const idx = new Set(Array.from({ length: keep }, (_, i) => Math.round((i * (t.length - 1)) / (keep - 1))))
  return t.filter((_, i) => idx.has(i))
}

/**
 * Rebuilds a selection array that reflects manual quantity overrides so the
 * race timeline stays in sync with the product quantities the user has set.
 *
 * - Removed products (qty = 0) are dropped entirely.
 * - Gels: fewer → the remaining ones stay spread over the race; more → extra
 *   gels go into the biggest gaps inside the intake windows (never in the swim,
 *   at T2 or in the last minutes before the finish — see getIntakeWindows).
 * - Bars and other products: fewer trims from the end; more extends the last
 *   interval, capped at totalDuration-1.
 * - Bars added fresh are split between before (-30 min) and after (finish +15 min).
 */
function adjustTimelineSelection(selection, manualQty, targets, splits, allProducts) {
  if (!manualQty) return selection
  const totalDuration = targets.total_duration_minutes
  const windows = getIntakeWindows(targets, splits)

  // Group all selection items by product ID
  const grouped = {}
  for (const item of selection) {
    const id = item.product.id
    if (!grouped[id]) grouped[id] = { product: item.product, items: [], allTimings: [], note: '' }
    grouped[id].items.push(item)
    for (const t of item.timing_minutes) grouped[id].allTimings.push(t)
    if (!grouped[id].note && item.note) grouped[id].note = item.note
  }

  const result = []
  // Gel times of products whose quantity isn't changed: extra gels avoid them.
  const gelTimes = Object.entries(grouped)
    .filter(([id, g]) => isGelType(g.product.type) && manualQty[id] === undefined)
    .flatMap(([, g]) => g.allTimings)

  // Process products that already exist in the selection
  for (const [productId, group] of Object.entries(grouped)) {
    const overrideQty = manualQty[productId]
    if (overrideQty === undefined) {
      result.push(...group.items)
      continue
    }
    if (overrideQty <= 0) continue

    const sorted = [...group.allTimings].sort((a, b) => a - b)
    const originalQty = sorted.length
    let newTimings

    if (isGelType(group.product.type)) {
      newTimings = overrideQty <= originalQty
        ? thinGels(sorted, overrideQty)
        : [...sorted, ...placeExtraGels([...gelTimes, ...sorted], overrideQty - originalQty, windows)].sort((a, b) => a - b)
      gelTimes.push(...newTimings)
    } else if (overrideQty <= originalQty) {
      newTimings = sorted.slice(0, overrideQty)
    } else {
      const duringTimings = sorted.filter(t => t >= 0 && t < totalDuration)
      let interval = 30
      if (duringTimings.length > 1) {
        const span = duringTimings[duringTimings.length - 1] - duringTimings[0]
        interval = Math.max(1, Math.round(span / (duringTimings.length - 1)))
      }
      const lastDuring = duringTimings.length > 0
        ? duringTimings[duringTimings.length - 1]
        : sorted.filter(t => t >= 0).at(-1) ?? 0
      const extra = Array.from({ length: overrideQty - originalQty }, (_, i) =>
        Math.min(lastDuring + (i + 1) * interval, totalDuration - 1)
      )
      newTimings = [...sorted, ...extra]
    }

    result.push({ product: group.product, quantity: overrideQty, timing_minutes: newTimings, note: group.note })
  }

  // Products newly introduced via manualQty (not in original selection)
  for (const [productId, qty] of Object.entries(manualQty)) {
    if (qty <= 0 || grouped[productId]) continue
    const product = allProducts.find(p => p.id === productId)
    if (!product) continue

    const timings = []
    if (isGelType(product.type)) {
      timings.push(...placeExtraGels(gelTimes, qty, windows).sort((a, b) => a - b))
      gelTimes.push(...timings)
    } else if (product.type === 'bar') {
      const beforeQty = Math.ceil(qty / 2)
      const afterQty  = qty - beforeQty
      for (let i = 0; i < beforeQty; i++) timings.push(-30 - i * 15)
      for (let i = 0; i < afterQty; i++)  timings.push(totalDuration + 15 + i * 15)
    }
    if (timings.length > 0) {
      result.push({ product, quantity: qty, timing_minutes: timings, note: '' })
    }
  }

  return result
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function SectionLabel({ children }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-3">
      {children}
    </p>
  )
}

function ProductIcon({ product }) {
  const isBar = product.type === 'bar'
  const isCaf = product.caffeine
  const bg  = isBar ? '#48C4B0' : isCaf ? '#1B1B1B' : '#48C4B0'
  const tag = isBar ? 'BAR' : isCaf ? 'CAF' : 'GEL'
  return (
    <div
      className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0"
      style={{ backgroundColor: bg, opacity: isCaf ? 1 : (isBar ? 0.75 : 1) }}
      aria-hidden="true"
    >
      <span className="text-white text-xs font-bold tracking-wide">{tag}</span>
    </div>
  )
}

// ── Warnings ──────────────────────────────────────────────────────────────────

function WarningBox({ warnings }) {
  const { t } = useTranslation('results')
  if (!warnings || warnings.length === 0) return null
  return (
    <section>
      <SectionLabel>{t('section.notesAndTips')}</SectionLabel>
      <div className="space-y-2">
        {warnings.map((w, i) => (
          <div
            key={i}
            className="border-l-4 border-[#48C4B0] bg-[#48C4B0]/5 rounded-r-lg p-3 text-sm text-[#1B1B1B]"
          >
            <p className="leading-snug font-medium">{t(`warning.${w.type}`, { ...(w.params ?? {}), defaultValue: w.message })}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

// ── SaveShareMenu ─────────────────────────────────────────────────────────────
// One "Save & share" button instead of four (Copy, PDF, Email, Share).
function SaveShareMenu({ label, items, buttonClassName, align = 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey  = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown, { passive: true })
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className={buttonClassName}
      >
        {label}
        <svg className={`w-3 h-3 ml-1 inline transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </button>
      {open && (
        <div role="menu"
             className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-2 w-56 z-30 bg-white rounded-xl shadow-lg border border-gray-100 py-1`}>
          {items.map(item => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => { setOpen(false); item.onClick() }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-[#1B1B1B] hover:bg-gray-50 disabled:opacity-50"
            >
              <span className="w-5 text-center" aria-hidden="true">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── TargetsBar ────────────────────────────────────────────────────────────────
// One compact row: hourly target per nutrient, and underneath what the plan
// actually provides (coloured by how close it is to the target).
function TargetsBar({ tiles }) {
  return (
    <div className="flex divide-x divide-gray-100 rounded-2xl border border-gray-100 bg-white">
      {tiles.map(m => (
        <div key={m.label} className="flex-1 min-w-0 px-2 py-2.5 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[.06em] text-gray-400 truncate">{m.label}</p>
          <p className="text-lg font-bold text-[#085041] leading-tight mt-0.5">
            {m.value}<span className="text-xs font-normal text-[#0F6E56] ml-0.5">{m.unit}</span>
          </p>
          {m.coverage ? (
            <span className={`inline-block mt-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full ${m.coverage.cls}`}
                  title={m.coverage.title}>
              {m.coverage.text}
            </span>
          ) : m.note ? (
            <p className="mt-1 text-[10px] text-gray-400 leading-tight">{m.note}</p>
          ) : null}
          {m.modelNote && <p className="mt-1 text-[10px] text-gray-400 leading-tight">{m.modelNote}</p>}
        </div>
      ))}
    </div>
  )
}

// ── NutritionSummary ──────────────────────────────────────────────────────────

function nutritionStatusClass(provided, target) {
  if (!target) return 'bg-gray-50 text-gray-400'
  const r = provided / target
  // Over-target checks come before the under-target ones: ">= 0.75" alone
  // would otherwise catch every value above 1.1 and call it "slightly under".
  if (r >= 0.9 && r <= 1.1) return 'bg-green-50 text-green-600'
  if (r > 1.3)               return 'bg-blue-100 text-blue-700'
  if (r > 1.1)               return 'bg-blue-50 text-blue-500'
  if (r >= 0.75)             return 'bg-amber-50 text-amber-600'
  return 'bg-red-50 text-red-500'
}

function nutritionStatusLabel(provided, target, t) {
  if (!target) return ''
  const r = provided / target
  if (r >= 0.9 && r <= 1.1) return t('nutrition.status.onTarget')
  if (r > 1.3)               return t('nutrition.status.over')
  if (r > 1.1)               return t('nutrition.status.slightlyOver')
  if (r >= 0.75)             return t('nutrition.status.slightlyUnder')
  return t('nutrition.status.under')
}

function NutritionSummary({ targets, provided, foundationTargets, addonCoverage, modelTargets = null, hideLabel = false }) {
  const { t } = useTranslation('results')
  const showProvided = provided.carbs_per_hour_provided > 0 || provided.sodium_per_hour_provided > 0

  const labelParts = key => t(key).split('\n').map((line, i) =>
    <React.Fragment key={i}>{line}{i === 0 && <br />}</React.Fragment>
  )

  const carbHint = (() => {
    const c = targets.carb_per_hour
    if (c === 0)  return t('carbHint.none')
    if (c <= 30)  return t('carbHint.one')
    if (c <= 50)  return t('carbHint.oneToTwo')
    if (c <= 70)  return t('carbHint.two')
    return t('carbHint.twoToThree')
  })()

  const customWarnings = modelTargets ? [
    targets.carb_per_hour   > 120  && 'carbs',
    targets.sodium_per_hour > 1800 && 'sodium',
    targets.fluid_ml_per_hour > 1500 && 'fluid',
  ].filter(Boolean) : []

  return (
    <section>
      {!hideLabel && <SectionLabel>{t('section.nutritionTargets')}</SectionLabel>}
      <div className="border-2 border-gray-100 rounded-2xl p-5 space-y-4">

        {/* Target row */}
        <div>
          <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">{t('nutrition.needed')}</p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-2xl font-bold text-[#48C4B0]">{targets.carb_per_hour}</p>
              <p className="text-xs text-gray-400 mt-0.5 leading-tight">{labelParts('nutrition.carbsPerHour')}</p>
              {modelTargets ? (
                <p className="text-xs text-gray-400 mt-1 leading-tight">{t('nutrition.modelSuggested', { value: `${modelTargets.carb_per_hour}g/h` })}</p>
              ) : (
                <p className="text-xs text-gray-400 italic mt-1 leading-tight">{carbHint}</p>
              )}
            </div>
            <div>
              <p className="text-2xl font-bold text-[#48C4B0]">{targets.sodium_per_hour}</p>
              <p className="text-xs text-gray-400 mt-0.5 leading-tight">{labelParts('nutrition.sodiumPerHour')}</p>
              {modelTargets ? (
                <p className="text-xs text-gray-400 mt-1 leading-tight">{t('nutrition.modelSuggested', { value: `${modelTargets.sodium_per_hour}mg/h` })}</p>
              ) : (
                <p className="text-xs text-gray-400 italic mt-1 leading-tight">
                  {targets.sodium_mg_per_litre
                    ? t('nutrition.sodiumBasis', { mgPerL: targets.sodium_mg_per_litre })
                    : t('nutrition.sodiumFromProducts')}
                </p>
              )}
            </div>
            <div>
              <p className="text-2xl font-bold text-[#48C4B0]">{targets.fluid_ml_per_hour}</p>
              <p className="text-xs text-gray-400 mt-0.5 leading-tight">{labelParts('nutrition.fluidPerHour')}</p>
              {modelTargets ? (
                <p className="text-xs text-gray-400 mt-1 leading-tight">{t('nutrition.modelSuggested', { value: `${modelTargets.fluid_ml_per_hour}ml/h` })}</p>
              ) : (
                <p className="text-xs text-gray-400 italic mt-1 leading-tight">{t('nutrition.fluidNote')}</p>
              )}
            </div>
          </div>
          {customWarnings.length > 0 && (
            <p className="text-xs text-amber-600 mt-3 leading-snug">
              {t('nutrition.aboveGuidelines')}
            </p>
          )}
        </div>

        {/* Confidence context */}
        <p className="text-xs text-gray-400 text-center leading-relaxed pt-1">
          {t('nutrition.confidenceNote')}
        </p>

        {/* Foundation / addon split row */}
        {addonCoverage && addonCoverage.items?.length > 0 && foundationTargets && (() => {
          const total = targets.carb_per_hour
          const foundationPct = total > 0 ? Math.round((foundationTargets.carb_per_hour / total) * 100) : 100
          const addonPct = 100 - foundationPct
          return (
            <div className="border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">{t('common:ui.howCovered')}</p>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-[#48C4B0] font-medium">{t('nutrition.foundation', { carbs: foundationTargets.carb_per_hour })}</span>
                <span className="text-gray-400">{t('nutrition.addons', { carbs: Math.round(addonCoverage.carbs_per_hour) })}</span>
              </div>
              <div className="h-2 rounded-full overflow-hidden flex">
                <div className="h-full bg-[#48C4B0] transition-all" style={{ width: `${foundationPct}%` }} />
                <div className="h-full bg-[#48C4B0]/40 transition-all" style={{ width: `${addonPct}%` }} />
              </div>
            </div>
          )
        })()}

        {/* Provided row */}
        {showProvided && (
          <div className="border-t border-gray-100 pt-4">
            <p className="text-xs text-gray-400 uppercase tracking-wider mb-3">{t('nutrition.provided')}</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              {/* Carbs provided */}
              <div>
                <p className="text-xl font-bold text-[#1B1B1B]">{provided.carbs_per_hour_provided}</p>
                <p className="text-xs text-gray-400 mt-0.5 leading-tight">{labelParts('nutrition.carbsPerHour')}</p>
                <span
                  className={`mt-1.5 inline-block text-xs font-medium px-2 py-0.5 rounded-full ${nutritionStatusClass(provided.carbs_per_hour_provided, targets.carb_per_hour)}`}
                  title={nutritionStatusLabel(provided.carbs_per_hour_provided, targets.carb_per_hour, t)}
                >
                  {provided.carbs_per_hour_provided - targets.carb_per_hour >= 0 ? '+' : ''}{provided.carbs_per_hour_provided - targets.carb_per_hour}g
                </span>
              </div>
              {/* Sodium provided */}
              <div>
                <p className="text-xl font-bold text-[#1B1B1B]">{provided.sodium_per_hour_provided}</p>
                <p className="text-xs text-gray-400 mt-0.5 leading-tight">{labelParts('nutrition.sodiumPerHour')}</p>
                <span
                  className={`mt-1.5 inline-block text-xs font-medium px-2 py-0.5 rounded-full ${nutritionStatusClass(provided.sodium_per_hour_provided, targets.sodium_per_hour)}`}
                  title={nutritionStatusLabel(provided.sodium_per_hour_provided, targets.sodium_per_hour, t)}
                >
                  {provided.sodium_per_hour_provided - targets.sodium_per_hour >= 0 ? '+' : ''}{provided.sodium_per_hour_provided - targets.sodium_per_hour}mg
                </span>
              </div>
              {/* Fluid — not product-tracked */}
              <div className="flex items-center justify-center">
                <p className="text-xs text-gray-400 italic leading-snug">—</p>
              </div>
            </div>
          </div>
        )}

        {/* Totals */}
        <div className="border-t border-gray-100 pt-3 flex justify-between text-xs text-gray-400">
          <span>
            {t('nutrition.totalCarbs')}{' '}
            <span className="font-semibold text-[#1B1B1B]">{targets.total_carbs}g</span>
            {showProvided && (
              <span className="ml-1">→ <span className="font-semibold text-[#1B1B1B]">{provided.total_carbs_provided}g</span></span>
            )}
          </span>
          <span>
            {t('nutrition.totalSodium')}{' '}
            <span className="font-semibold text-[#1B1B1B]">{targets.total_sodium}mg</span>
            {showProvided && (
              <span className="ml-1">→ <span className="font-semibold text-[#1B1B1B]">{provided.total_sodium_provided}mg</span></span>
            )}
          </span>
        </div>

        {targets.elevation_tier && targets.elevation_tier !== 'flat' && (
          <p className="text-xs text-[#48C4B0] italic">
            {t('nutrition.elevationAdjust', { pct: ELEVATION_MODIFIER_PCT[targets.elevation_tier] })}
          </p>
        )}

      </div>
      <p className="text-xs text-gray-400 text-center mt-2">
        {t('nutrition.personalisedNote')}
      </p>
    </section>
  )
}

// ── ProductCard ───────────────────────────────────────────────────────────────

function VarietyPackContents({ product, region }) {
  const contents = product.contains?.[region]
  if (!contents) return null
  const items = Object.entries(contents).map(([id, qty]) => {
    const label = id.replace('gel-', '').replace(/-/g, ' ')
    return `${qty}× ${label.charAt(0).toUpperCase() + label.slice(1)}`
  })
  return (
    <p className="text-xs text-gray-400 mt-0.5 leading-snug">{items.join(' · ')}</p>
  )
}

function ProductCard({ product, totalUnits, cartItems, linePrice, cartUnits, currencySymbol = '$', decimals = 2, savedAmount = 0, region = 'us' }) {
  const { t } = useTranslation('results')
  const isVarietyPack = product.type === 'variety_pack'
  const packSummary = cartItems
    .map(item => item.units_per_pack === 1
      ? `${item.quantity} ${t('product.single')}`
      : `${item.quantity}×${item.units_per_pack}-pack`
    )
    .join(' + ')

  const hasOverage = cartUnits > totalUnits

  return (
    <div className={[
      'border-2 rounded-2xl p-4 flex items-start gap-4',
      isVarietyPack ? 'border-[#48C4B0]/40 bg-[#48C4B0]/5' : 'border-gray-100',
    ].join(' ')}>
      <ProductIcon product={product} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-[#1B1B1B] leading-tight">{product.name}</p>
          {isVarietyPack && savedAmount > 0 && (
            <span className="text-xs font-bold text-white bg-[#48C4B0] px-1.5 py-0.5 rounded-full whitespace-nowrap">
              {t('product.saves', { symbol: currencySymbol, amount: decimals === 0 ? Math.round(savedAmount).toLocaleString('en-US') : savedAmount.toFixed(decimals) })}
            </span>
          )}
        </div>
        {isVarietyPack
          ? <VarietyPackContents product={product} region={region} />
          : null
        }
        <p className="text-xs text-gray-400 mt-1">
          {t('product.forRace', { count: totalUnits })}&nbsp;·&nbsp;{packSummary}
        </p>
        {hasOverage && (
          <p className="text-xs text-[#48C4B0] mt-0.5">
            {t('product.extraForTraining', { count: cartUnits - totalUnits })}
          </p>
        )}
      </div>
      <div className="text-right flex-shrink-0">
        <p className="text-sm font-bold text-[#1B1B1B]">{formatPrice(linePrice, currencySymbol, decimals)}</p>
      </div>
    </div>
  )
}

// ── RaceTimelineV2 ────────────────────────────────────────────────────────────

function RaceTimelineV2({ events, totalDuration, totalKm }) {
  const { t } = useTranslation('results')
  if (!events.length) return null

  const beforeEvents = events.filter(e => e.phase === 'before')
  const duringEvents = events.filter(e => e.phase === 'during')
  const afterEvents  = events.filter(e => e.phase === 'after')
  const duringGroups = buildDuringGroups(duringEvents, t, totalDuration, totalKm)

  const PhaseHeader = ({ phase }) => (
    <div className="flex items-center gap-2 mt-4 mb-2 first:mt-0">
      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
        phase === 'during' ? 'bg-[#48C4B0]' : 'bg-gray-300'
      }`} />
      <span className="text-[10px] font-semibold tracking-widest uppercase text-gray-400">
        {phase === 'before' ? t('timeline.preRace')
         : phase === 'during' ? t('timeline.duringRace')
         : t('timeline.postRace')}
      </span>
    </div>
  )

  const EventRow = ({ event }) => (
    <div className="flex items-center gap-2 py-1.5 border-b border-gray-50 last:border-0">
      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
        event.phase === 'before'
          ? 'bg-[#E1F5EE] text-[#085041]'
          : 'bg-gray-100 text-gray-400'
      }`}>
        {formatTimingLabel(event.time, totalDuration, t)}
      </span>
      <ProductIcon product={event.product} />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-[#1B1B1B]">{event.product.name}</p>
        <p className="text-[10px] text-gray-400">{translateNote(t, event.note)}</p>
      </div>
    </div>
  )

  const DuringRow = ({ group }) => (
    <div className="flex items-center gap-2 py-1.5 border-b border-gray-50 last:border-0">
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap
                       bg-gray-100 text-gray-500">
        ×{group.count}
      </span>
      <ProductIcon product={group.product} />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-[#1B1B1B]">{group.product.name}</p>
        <p className="text-[10px] text-gray-400">{group.scheduleText}</p>
        {(group.product.carbs_per_unit > 0 || group.product.sodium_per_unit > 0) && (
          <p className="text-[10px]">
            <span className="text-gray-500">{t('product.carbs', { value: group.product.carbs_per_unit })}</span>
            {group.product.sodium_per_unit > 0 && (
              <span className="text-gray-400"> · {t('product.sodium', { value: group.product.sodium_per_unit })}</span>
            )}
          </p>
        )}
        {group.isAddon && (
          <span className="text-[10px] text-gray-400 italic">{t('common:ui.addonSep')}</span>
        )}
      </div>
    </div>
  )

  return (
    <div>
      {beforeEvents.length > 0 && (
        <>
          <PhaseHeader phase="before" />
          {beforeEvents.map((ev, i) => <EventRow key={`b${i}`} event={ev} />)}
        </>
      )}
      {duringGroups.length > 0 && (
        <>
          <PhaseHeader phase="during" />
          {duringGroups.map((g, i) => <DuringRow key={`d${i}`} group={g} />)}
        </>
      )}
      {afterEvents.length > 0 && (
        <>
          <PhaseHeader phase="after" />
          {afterEvents.map((ev, i) => <EventRow key={`a${i}`} event={ev} />)}
        </>
      )}
    </div>
  )
}

// ── PlanDeliveryCard ──────────────────────────────────────────────────────────

function PlanDeliveryCard({ targets, selection, form, region = 'us', hideSave = false, resolvedAddonItems = [], planId = null }) {
  const { t } = useTranslation('results')
  const [email,      setEmail]      = useState(() => localStorage.getItem('lecka_user_email') ?? '')
  const [emailState, setEmailState] = useState('idle') // idle | sending | success | error
  const [saveState,  setSaveState]  = useState('idle') // idle | saving | saved | error
  const [touched,    setTouched]    = useState(false)
  const [savedPlanId, setSavedPlanId] = useState(planId ?? null)

  const userId     = localStorage.getItem('lecka_user_id')
  const isLoggedIn = Boolean(userId)
  const alreadySaved = Boolean(planId)
  // planId arrives after mount (silent save in ResultsPage), so fall back to the prop
  const currentPlanId = savedPlanId ?? planId

  const isValid   = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const showError = touched && email !== '' && !isValid

  async function handleSendPlan(e) {
    e.preventDefault()
    setTouched(true)
    if (!isValid) return
    setEmailState('sending')
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (isLoggedIn && userId) headers['Authorization'] = `Bearer ${userId}`

      const planRes = await fetch('/api/send-plan', {
        method:  'POST',
        headers,
        body:    JSON.stringify({
          email, targets, inputs: form, selectedProducts: selection, region, lang: i18n.language,
          addon_items_summary: formatAddonSummary(resolvedAddonItems),
          saveToAccount: !hideSave,
          planId:        currentPlanId,
        }),
      })
      if (!planRes.ok) {
        let apiMsg = ''
        try { apiMsg = (await planRes.json()).error ?? '' } catch {}
        console.error('[send-plan] failed', planRes.status, apiMsg)
        throw new Error(`HTTP ${planRes.status}: ${apiMsg}`)
      }
      let data = {}
      try { data = await planRes.json() } catch {}
      if (data.planId) {
        setSavedPlanId(data.planId)
        if (isLoggedIn) setSaveState('saved')
      }
      setEmailState('success')
      notifyEmailCapture(email, targets.race_type)
    } catch (err) {
      console.error('[send-plan] caught:', err.message)
      setEmailState('error')
    }
  }

  async function handleSave() {
    if (savedPlanId) { setSaveState('saved'); return }
    setSaveState('saving')
    try {
      const res = await fetch('/api/plans', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${userId}` },
        body:    JSON.stringify({
          inputs: { ...form, addon_items: form.addon_items ?? [] },
          targets, selection, region, lang: i18n.language,
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      let data = {}
      try { data = await res.json() } catch {}
      if (data.planId) setSavedPlanId(data.planId)
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }

  // Logged-out success: single unified message (the plan email carries the "Open my plan" link)
  if (!isLoggedIn && emailState === 'success') {
    return (
      <section className="border-2 border-[#48C4B0]/40 bg-[#48C4B0]/5 rounded-2xl p-5">
        <p className="text-sm font-bold text-[#48C4B0]">{t('sendPlan.sentTitle', { email })}</p>
        <p className="text-xs text-gray-500 mt-1">
          {hideSave ? t('sendPlan.sentBodyPdf') : t('sendPlan.sentBodySaved')}
        </p>
      </section>
    )
  }

  return (
    <section>
      <SectionLabel>{t('section.emailPlan')}</SectionLabel>
      <div className="border-2 border-gray-100 rounded-2xl p-5">
        {/* Email send form */}
        {emailState === 'success' ? (
          <p className="text-sm font-bold text-[#48C4B0] mb-4">
            ✓ {t('email.successBody', { email })}
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-500 mb-4">{t('email.intro')}</p>
            <form onSubmit={handleSendPlan} noValidate>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={e => { setEmail(e.target.value); setTouched(false) }}
                  onBlur={() => setTouched(true)}
                  placeholder={t('email.placeholder')}
                  disabled={emailState === 'sending'}
                  className={[
                    'flex-1 min-w-0 border-2 rounded-xl px-4 py-3 text-sm',
                    'focus:outline-none focus:border-[#48C4B0]',
                    'disabled:opacity-50',
                    showError ? 'border-red-300' : 'border-gray-200',
                  ].join(' ')}
                />
                <button
                  type="submit"
                  disabled={emailState === 'sending'}
                  className="min-h-[48px] px-5 bg-[#F64866] text-white rounded-xl text-sm
                             font-semibold hover:bg-[#e03558] transition-colors
                             disabled:opacity-50 whitespace-nowrap flex-shrink-0"
                >
                  {emailState === 'sending'
                    ? t('email.sending')
                    : isLoggedIn ? t('email.send') : t('email.sendAndSave')}
                </button>
              </div>
              {showError && (
                <p className="text-xs text-red-500 mt-2">{t('email.invalidEmail')}</p>
              )}
              {emailState === 'error' && (
                <p className="text-xs text-red-500 mt-2">{t('email.error')}</p>
              )}
              <p className="text-xs text-gray-400 mt-3">{t('email.consent')}</p>
            </form>
          </>
        )}

        {/* Logged-in: inline save section */}
        {isLoggedIn && !hideSave && (
          <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-between gap-4 flex-wrap">
            {(saveState === 'saved' || alreadySaved) ? (
              <>
                <p className="text-sm font-semibold text-[#48C4B0]">{t('common:ui.planSaved')}</p>
                <a
                  href="/dashboard"
                  className="text-sm font-semibold text-[#48C4B0] hover:underline whitespace-nowrap"
                >
                  {t('save.viewInMyPlans')}
                </a>
              </>
            ) : (
              <>
                <div>
                  <p className="text-sm font-bold text-[#1B1B1B]">{t('common:ui.savePlan')}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{t('common:ui.savePlanHint')}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saveState === 'saving'}
                  className="min-h-[44px] px-5 bg-[#48C4B0] text-white rounded-xl text-sm
                             font-semibold hover:bg-[#3db09d] transition-colors
                             disabled:opacity-50 whitespace-nowrap flex-shrink-0"
                >
                  {saveState === 'saving' ? t('save.saving') : t('save.button')}
                </button>
                {saveState === 'error' && (
                  <p className="text-xs text-red-500 mt-2 w-full">{t('common:ui.tryAgain')}</p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

// ── Research markdown renderer ────────────────────────────────────────────────

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function renderInlineMarkdown(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code style="background:#f0fdf9;padding:1px 5px;border-radius:3px;font-size:0.875em;font-family:monospace">$1</code>')
}

function markdownToHtml(md) {
  const lines = md.split('\n')
  const out = []
  let inCodeBlock = false
  let inTable = false
  let tableRows = []
  let inList = false

  function flushTable() {
    if (!tableRows.length) return
    out.push('<div style="overflow-x:auto;margin:12px 0"><table style="width:100%;border-collapse:collapse;font-size:13px">')
    tableRows.forEach((row, ri) => {
      const cells = row.split('|').filter((_, i, a) => i > 0 && i < a.length - 1)
      const tag = ri === 0 ? 'th' : 'td'
      const style = ri === 0
        ? 'background:#48C4B0;color:#fff;padding:6px 10px;text-align:left;font-weight:600'
        : `padding:6px 10px;border-bottom:1px solid #e5e7eb;${ri % 2 === 0 ? 'background:#f9fafb' : ''}`
      out.push('<tr>' + cells.map(c => `<${tag} style="${style}">${renderInlineMarkdown(c.trim())}</${tag}>`).join('') + '</tr>')
    })
    out.push('</table></div>')
    tableRows = []
    inTable = false
  }

  function flushList() {
    if (inList) { out.push('</ul>'); inList = false }
  }

  for (const raw of lines) {
    const line = raw

    if (line.startsWith('```')) {
      flushList()
      if (inTable) flushTable()
      if (inCodeBlock) { out.push('</code></pre>'); inCodeBlock = false }
      else { out.push('<pre style="background:#f5f5f5;border-radius:6px;padding:12px;overflow-x:auto;font-size:12px;margin:10px 0"><code>'); inCodeBlock = true }
      continue
    }
    if (inCodeBlock) { out.push(escapeHtml(line) + '\n'); continue }

    if (line.startsWith('|')) {
      flushList()
      if (line.replace(/[\s|:-]/g, '') === '') continue // separator row
      tableRows.push(line)
      inTable = true
      continue
    }
    if (inTable) flushTable()

    if (/^---+$/.test(line.trim())) { flushList(); out.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0">'); continue }
    if (line.startsWith('### ')) { flushList(); out.push(`<h3 style="font-size:14px;font-weight:700;color:#1B1B1B;margin:16px 0 6px">${renderInlineMarkdown(line.slice(4))}</h3>`); continue }
    if (line.startsWith('## ')) { flushList(); out.push(`<h2 style="font-size:16px;font-weight:700;color:#1B1B1B;margin:20px 0 8px;border-bottom:2px solid #48C4B0;padding-bottom:4px">${renderInlineMarkdown(line.slice(3))}</h2>`); continue }
    if (line.startsWith('# ')) { flushList(); out.push(`<h1 style="font-size:20px;font-weight:800;color:#1B1B1B;margin:0 0 12px">${renderInlineMarkdown(line.slice(2))}</h1>`); continue }

    const listMatch = line.match(/^([*\-]) (.+)/)
    const numberedMatch = line.match(/^(\d+)\. (.+)/)
    if (listMatch) {
      if (!inList) { out.push('<ul style="padding-left:20px;margin:6px 0;line-height:1.8">'); inList = true }
      out.push(`<li style="color:#374151">${renderInlineMarkdown(listMatch[2])}</li>`)
      continue
    }
    if (numberedMatch) {
      flushList()
      out.push(`<p style="margin:4px 0;color:#374151;padding-left:8px">${numberedMatch[1]}. ${renderInlineMarkdown(numberedMatch[2])}</p>`)
      continue
    }

    flushList()
    if (line.trim() === '') { out.push('<div style="height:6px"></div>'); continue }
    out.push(`<p style="margin:4px 0;color:#374151;line-height:1.6">${renderInlineMarkdown(line)}</p>`)
  }

  if (inTable) flushTable()
  if (inList) out.push('</ul>')
  if (inCodeBlock) out.push('</code></pre>')

  return out.join('')
}

function ResearchModal({ onClose }) {
  const { t } = useTranslation('results')
  const contentRef = useRef(null)
  const htmlContent = useMemo(() => markdownToHtml(researchMarkdown), [])

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={contentRef}
        className="bg-white w-full sm:max-w-2xl sm:mx-4 sm:rounded-2xl
                   rounded-t-2xl overflow-hidden flex flex-col"
        style={{ maxHeight: '90vh' }}
      >
        {/* Modal header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#48C4B0]">{t('research.science')}</p>
            <h2 className="text-base font-bold text-[#1B1B1B]">{t('research.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full
                       bg-gray-100 hover:bg-gray-200 text-gray-500 transition-colors text-lg leading-none"
            aria-label={t('action.close')}
          >
            ×
          </button>
        </div>
        {/* Scrollable content */}
        <div
          className="overflow-y-auto px-5 py-4 flex-1"
          dangerouslySetInnerHTML={{ __html: htmlContent }}
        />
        <div className="px-5 py-3 border-t border-gray-100 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] bg-[#48C4B0] text-white rounded-xl
                       text-sm font-semibold hover:bg-[#3db09d] transition-colors"
          >
            {t('research.backToPlan')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── CoachNotes (Pro) ──────────────────────────────────────────────────────────

const PRO_COACH_TTL_MS = 24 * 60 * 60 * 1000

function getProCoachFromCache(key) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const { data, timestamp } = JSON.parse(raw)
    if (Date.now() - timestamp > PRO_COACH_TTL_MS) {
      localStorage.removeItem(key)
      return null
    }
    return data
  } catch {
    return null
  }
}

function setProCoachCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }))
  } catch {}
}

function CoachNotes({ coachCopy, watchOut, loading, failed = false, onRetry, startExpanded = false }) {
  const { t } = useTranslation('results')
  const [expanded, setExpanded] = useState(startExpanded)

  if (loading) {
    return (
      <section className="border-2 border-gray-100 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-gray-400">{t('section.coachNotes')}</p>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-600">
              {t('coachNotes.aiLabel')}
            </span>
          </div>
          <div className="w-4 h-4 bg-gray-100 rounded animate-pulse" />
        </div>
        <div className="space-y-2">
          <div className="h-3 bg-gray-100 rounded animate-pulse w-full" />
          <div className="h-3 bg-gray-100 rounded animate-pulse w-4/5" />
          <div className="h-3 bg-gray-100 rounded animate-pulse w-3/5" />
        </div>
        <div className="mt-4 h-14 bg-amber-50 rounded-xl animate-pulse" />
      </section>
    )
  }

  if (failed) {
    return (
      <section className="border-2 border-gray-100 rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-gray-400">{t('section.coachNotes')}</p>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-600">
            {t('coachNotes.aiLabel')}
          </span>
        </div>
        <p className="text-sm text-gray-400 mb-3">{t('coachNotes.loadFailed')}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="text-xs font-semibold text-[#48C4B0] hover:underline"
          >
            {t('coachNotes.retry')}
          </button>
        )}
      </section>
    )
  }

  if (!coachCopy) return null

  const firstSentence = coachCopy.replace(/\n/g, ' ').split(/(?<=\.)\s/)[0] ?? ''
  const teaser = firstSentence.length > 120
    ? firstSentence.slice(0, 120) + '…'
    : firstSentence

  const paragraphs = coachCopy.split(/\n\n+/).filter(Boolean)

  return (
    <section className="border-2 border-gray-100 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-gray-400">{t('section.coachNotes')}</p>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-600">
            {t('coachNotes.aiLabel')}
          </span>
        </div>
        <svg
          className={`w-4 h-4 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
          viewBox="0 0 20 20" fill="currentColor"
        >
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </button>
      {!expanded && (
        <p className="px-5 pb-4 text-sm text-gray-400 italic leading-snug">{teaser}</p>
      )}
      {expanded && (
        <div className="px-5 pb-5 space-y-4">
          {paragraphs.map((p, i) => (
            <p
              key={i}
              className="border-l-2 border-[#48C4B0] pl-3 mb-4 text-sm text-gray-700 leading-relaxed"
            >
              {p}
            </p>
          ))}
          {watchOut && (
            <div className="bg-amber-50 border-l-4 border-amber-400 p-4 rounded-r-xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-amber-600 mb-1">
                {t('common:ui.watchOut')}
              </p>
              <p className="text-sm text-amber-900">{watchOut}</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

// ── TrainingAccordion ─────────────────────────────────────────────────────────

function TrainingAccordion({ trainingInfo, t }) {
  const [open, setOpen] = useState(false)
  if (!trainingInfo.hasOverage) return null
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex items-center justify-between w-full px-4 py-3 text-sm font-semibold text-[#1B1B1B]"
      >
        <span>{t('results:training.prepTitle') || 'Training tips'}</span>
        <span className="text-gray-400 text-xs">{open ? '↑' : '↓'}</span>
      </button>
      {open && (
        <div className="px-4 pb-4">
          <p className="text-sm text-[#1B1B1B] mb-3">
            {trainingInfo.gelOverage > 0 && (
              <Trans
                t={t}
                i18nKey="results:training.gelOverage"
                count={trainingInfo.gelRaceUnits}
                values={{ race: trainingInfo.gelRaceUnits, cart: trainingInfo.gelCartUnits, extra: trainingInfo.gelOverage }}
                components={{ bold: <strong /> }}
              />
            )}
            {trainingInfo.gelOverage > 0 && trainingInfo.barOverage > 0 ? ' ' : ''}
            {trainingInfo.barOverage > 0 && (
              <Trans
                t={t}
                i18nKey={trainingInfo.gelOverage > 0 ? 'results:training.barOverage' : 'results:training.barOverageOnly'}
                count={trainingInfo.barOverage}
                values={{ extra: trainingInfo.barOverage }}
                components={{ bold: <strong /> }}
              />
            )}
          </p>
          <ul className="space-y-2">
            {[t('results:training.tip1'), t('results:training.tip2'), t('results:training.tip3'), t('results:training.tip4')].map((tip, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-[#1B1B1B]">
                <span className="text-[#48C4B0] font-bold flex-shrink-0 mt-0.5">→</span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ── SodiumGapCard ─────────────────────────────────────────────────────────────

const SODIUM_GAP_CAPSULES = ['saltstick-caps', 'gu-roctane-electrolyte-caps']
  .map(id => COMPETITOR_PRODUCTS.products.find(p => p.id === id))
  .filter(Boolean)
const PH_1500 = COMPETITOR_PRODUCTS.products.find(p => p.id === 'precision-h1500')

function SodiumGapCard({ targets, provided, resolvedAddonItems, addonOverrides, onAddonChange, dismissed, onDismiss }) {
  const { t } = useTranslation('results')

  const sodiumPct = targets.sodium_per_hour > 0
    ? Math.round((provided.sodium_per_hour_provided / targets.sodium_per_hour) * 100)
    : 100

  const hasElectrolyte = [
    ...resolvedAddonItems,
    ...Object.entries(addonOverrides)
      .filter(([id, qty]) => qty > 0 && !resolvedAddonItems.find(i => i.product.id === id))
      .map(([id]) => {
        const p = COMPETITOR_PRODUCTS.products.find(p => p.id === id)
        return p ? { product: p } : null
      })
      .filter(Boolean),
  ].some(item =>
    item.product.type === 'tab' ||
    item.product.type === 'capsule' ||
    item.product.category === 'electrolyte'
  )

  if (sodiumPct >= 70 || dismissed || hasElectrolyte) return null

  const hours = (targets.total_duration_minutes ?? 0) / 60
  const gapPerHour = Math.max(targets.sodium_per_hour - provided.sodium_per_hour_provided, 0)
  const gapTotal = gapPerHour * hours
  if (hours <= 0 || gapTotal <= 0) return null

  const options = [...SODIUM_GAP_CAPSULES]
  if (PH_1500 && gapTotal >= PH_1500.sodium_per_unit) options.push(PH_1500)

  function qtyFor(product) {
    return Math.max(1, Math.ceil(gapTotal / product.sodium_per_unit))
  }

  function perHourLabel(qty) {
    const v = qty / hours
    return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 2) / 2)
  }

  function addProduct(product) {
    onAddonChange(product.id, qtyFor(product))
    onDismiss()
  }

  return (
    <div className="border-l-4 border-amber-400 bg-amber-50 rounded-r-xl p-4">
      <div className="flex items-start justify-between gap-2 mb-2">
        <p className="text-xs font-semibold text-amber-800">
          {t('sodiumGap.title', { pct: sodiumPct })}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="text-amber-500 hover:text-amber-700 text-sm leading-none flex-shrink-0"
          aria-label={t('sodiumGap.dismissAria')}
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-amber-900 mb-3 leading-relaxed">
        {t('sodiumGap.body')}
      </p>
      <div className="space-y-2">
        {options.map((p, i) => {
          const qty = qtyFor(p)
          return (
            <React.Fragment key={p.id}>
              {i > 0 && <p className="text-xs text-amber-600">{t('sodiumGap.or')}</p>}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-amber-900">
                  <span className="font-medium">{p.display_name}</span>
                  {' · '}{t('sodiumGap.unit', { mg: p.sodium_per_unit })}
                  <br />
                  <span className="text-amber-700">
                    {t('sodiumGap.dose', { perHour: perHourLabel(qty), total: qty })}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => addProduct(p)}
                  className="text-xs font-semibold text-[#48C4B0] hover:underline whitespace-nowrap flex-shrink-0"
                >
                  {t('sodiumGap.add')}
                </button>
              </div>
            </React.Fragment>
          )
        })}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="text-xs text-amber-600 hover:text-amber-800 mt-3"
      >
        {t('sodiumGap.dismiss')}
      </button>
    </div>
  )
}

// ── Race distance constant ─────────────────────────────────────────────────────

const RACE_DISTANCE_KM = {
  '5k': 5, '10k': 10, 'half_marathon': 21.1, 'marathon': 42.2,
  'ultra_50k': 50, 'ultra_100k': 100,
  'triathlon_70_3': 113, 'triathlon_140_6': 226,
}


// ── Main component ────────────────────────────────────────────────────────────

export default function ResultsPage({ targets, foundationTargets, selection, addonCoverage, resolvedAddonItems = [], form, onBack, region: regionProp, hideSave = false, isPublicView = false, planId: planIdProp = null }) {
  const { t } = useTranslation(['results', 'common'])
  const [showResearch,   setShowResearch]   = useState(false)
  const [showShareModal, setShowShareModal] = useState(false)
  const [addonOverrides, setAddonOverrides] = useState({})
  const [region,         setRegion]         = useState(regionProp ?? getSavedRegion())
  const [manualQty,      setManualQty]      = useState(null) // null = auto; obj = overrides
  const [chatSummary,    setChatSummary]    = useState(null)
  const [copyPlanState,  setCopyPlanState]  = useState('idle') // idle | copied
  const [pdfState,       setPdfState]       = useState('idle') // idle | generating | error
  const [proCoachCopy,    setProCoachCopy]    = useState(null)
  const [proWatchOut,     setProWatchOut]     = useState(null)
  const [proCoachLoading, setProCoachLoading] = useState(!isPublicView)
  const [proCoachFailed,   setProCoachFailed]   = useState(false)
  const [coachRetryKey,    setCoachRetryKey]    = useState(0)
  const [planId,           setPlanId]           = useState(planIdProp)
  const emailRef = useRef(null)
  const regionConfig = getRegionConfig(region)
  const regionType   = regionsConfig[region]?.type ?? null

  const { products: liveProducts } = useProducts()
  const allProductsCatalog = liveProducts ?? FALLBACK_PRODUCTS

  const formModelTargets = form?.model_targets ?? null

  // Reset manual overrides when plan inputs change
  useEffect(() => { setManualQty(null) }, [selection, region])

  // Strip non-Lecka placeholder items before any cart/aggregation logic
  const leckaSelection = useMemo(
    () => selection.filter(item => item.product?.type !== 'powder_placeholder'),
    [selection]
  )
  const powderPlaceholder = useMemo(
    () => selection.find(item => item.product?.type === 'powder_placeholder') ?? null,
    [selection]
  )

  const hasAddons = resolvedAddonItems.length > 0

  const totalGelCount = useMemo(
    () => selection
      .filter(i => i.product?.type === 'gel' || i.product?.type === 'ultra_gel')
      .reduce((sum, i) => sum + i.quantity, 0),
    [selection]
  )

  // Pro coach copy — only for live plans, not public/shared views
  const proCoachCacheKeyRef = useRef(null)
  useEffect(() => {
    if (isPublicView) return
    setProCoachLoading(true)
    setProCoachFailed(false)
    const distance_km = parseFloat(form.custom_km) || null
    const product_schedule = effectiveSelection.map(s => ({
      name:           s.product.name,
      quantity:       s.quantity,
      carbs_per_unit: s.product.carbs_per_unit ?? null,
      timing_minutes: s.timing_minutes ?? [],
    }))
    // Key on everything the notes describe — race_type/duration alone let two
    // different plans (other distance, kit or style) share cached notes.
    const cacheKey = 'lecka_pro_coach_v2_' + JSON.stringify([
      targets.race_type, targets.total_duration_minutes, targets.conditions, targets.effort,
      form.athlete_profile ?? '', form.fuelling_style ?? '', distance_km, targets.carb_per_hour,
      product_schedule.map(p => [p.name, p.quantity, p.timing_minutes.join(',')]),
    ])
    proCoachCacheKeyRef.current = cacheKey
    const cached = getProCoachFromCache(cacheKey)
    if (cached) {
      setProCoachCopy(cached.copy ?? null)
      setProWatchOut(cached.watch_out ?? null)
      setProCoachLoading(false)
      return
    }

    const controller = new AbortController()
    const timeout    = setTimeout(() => controller.abort(), 30000)

    const weight_kg = (() => {
      if (!form.weight_value) return null
      const n = parseFloat(form.weight_value)
      if (!isFinite(n)) return null
      return form.weight_unit === 'lb' ? n / 2.20462 : n
    })()

    fetch('/api/coach-copy', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      signal:  controller.signal,
      body:    JSON.stringify({
        mode:              'pro',
        race_type:         targets.race_type,
        goal_minutes:      targets.total_duration_minutes,
        conditions:        targets.conditions,
        effort:            targets.effort,
        carb_per_hour:     targets.carb_per_hour,
        sodium_per_hour:   targets.sodium_per_hour,
        fluid_ml_per_hour: targets.fluid_ml_per_hour,
        total_carbs:       targets.total_carbs,
        total_sodium:      targets.total_sodium,
        gel_count:         totalGelCount,
        elevation_tier:    targets.elevation_tier,
        elevation_gain_m:  targets.elevation_gain_m,
        athlete_profile:   form.athlete_profile,
        gender:            form.gender,
        weight_kg,
        caffeine_ok:       targets.caffeine_ok,
        has_addons:        resolvedAddonItems.length > 0,
        addon_carbs_ph:    form.addon_carbs_per_hour ?? 0,
        fuelling_style:    form.fuelling_style,
        swim_minutes:      form.swim_minutes,
        bike_minutes:      form.bike_minutes,
        run_minutes:       form.run_minutes,
        distance_km,
        product_schedule,
      }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        clearTimeout(timeout)
        if (data?.copy) {
          setProCoachCopy(data.copy)
          setProWatchOut(data.watch_out ?? null)
          setProCoachCache(cacheKey, { copy: data.copy, watch_out: data.watch_out ?? null })
        } else {
          setProCoachFailed(true)
        }
        setProCoachLoading(false)
      })
      .catch(() => {
        clearTimeout(timeout)
        setProCoachLoading(false)
        setProCoachFailed(true)
      })

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [coachRetryKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Silent plan save — all users; anonymous plans saved with user_id = NULL
  useEffect(() => {
    if (isPublicView || planIdProp) return
    const userId = localStorage.getItem('lecka_user_id')
    const headers = { 'Content-Type': 'application/json' }
    if (userId) headers['Authorization'] = `Bearer ${userId}`
    fetch('/api/plans', {
      method:  'POST',
      headers,
      body:    JSON.stringify({
        inputs:    { ...form, addon_items: form.addon_items ?? [], mode: 'pro' },
        targets,
        selection,
        region:    regionProp ?? getSavedRegion() ?? 'us',
        lang:      'en',
      }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.planId) setPlanId(data.planId) })
      .catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const aggregated   = useMemo(
    () => aggregateByProduct(leckaSelection, region, manualQty, allProductsCatalog),
    [leckaSelection, region, manualQty, allProductsCatalog]
  )
  const trainingInfo = useMemo(() => computeTrainingInfo(aggregated), [aggregated])
  const provided     = useMemo(() => {
    // Build the effective addon list, mirroring PlanProductEditor's visibleAddons logic.
    // This covers resolvedAddonItems whose quantity may be overridden, plus any items
    // added manually via addonOverrides that weren't in the original resolved list.
    const addonLookup = [...ADDON_CATALOG, ...COMPETITOR_PRODUCTS.products]
    const effectiveAddons = [
      ...resolvedAddonItems.map(item => ({
        product: item.product,
        quantity: addonOverrides[item.product.id] ?? item.quantity,
      })),
      ...Object.entries(addonOverrides)
        .filter(([id, qty]) => qty > 0 && !resolvedAddonItems.find(i => i.product.id === id))
        .map(([id, qty]) => {
          const p = addonLookup.find(a => a.id === id)
          return p ? { product: p, quantity: qty } : null
        })
        .filter(Boolean),
    ].filter(item => (addonOverrides[item.product.id] ?? item.quantity) > 0)

    return computeProvidedNutrition(leckaSelection, manualQty, targets.total_duration_minutes, allProductsCatalog, effectiveAddons)
  }, [leckaSelection, manualQty, targets.total_duration_minutes, allProductsCatalog, resolvedAddonItems, addonOverrides])

  // Variety pack CTA — always just 1× gel variety pack + 1× bar variety pack, nothing else
  const vpCartURL = useMemo(() => {
    const gelVP = allProductsCatalog.find(p => p.type === 'variety_pack')
    if (!gelVP) return null
    const gelVPVariants = gelVP.regions?.[region]?.variants ?? []
    if (!gelVPVariants.length) return null

    const vpItems = []

    const gelVPVariant = gelVPVariants[0]
    vpItems.push({
      product:    gelVP,
      totalUnits: gelVPVariant.units_per_pack,
      cartItems:  [{ ...gelVPVariant, quantity: 1 }],
      linePrice:  gelVPVariant.price,
      cartUnits:  gelVPVariant.units_per_pack,
    })

    const barVP = allProductsCatalog.find(p => p.type === 'bar_variety_pack')
    if (barVP) {
      const barVPVariants = barVP.regions?.[region]?.variants ?? []
      if (barVPVariants.length > 0) {
        const barVPVariant = barVPVariants[0]
        vpItems.push({
          product:    barVP,
          totalUnits: barVPVariant.units_per_pack,
          cartItems:  [{ ...barVPVariant, quantity: 1 }],
          linePrice:  barVPVariant.price,
          cartUnits:  barVPVariant.units_per_pack,
        })
      }
    }

    return embedCartURL(appendCartTracking(
      buildCartURLFromAggregated(vpItems, region === 'us' ? 'NUTRIPLAN10' : '', '', region),
      { source: isEmbedded ? 'shopify_embed' : 'lecka_planner', medium: 'planner', planId },
    ))
  }, [region, allProductsCatalog, planId])

  // manualQty overrides must be reflected in anything sent off-device (email, saved
  // plan) — the raw selection prop still has the engine's original quantities.
  const effectiveSelection = useMemo(
    () => adjustTimelineSelection(
      leckaSelection, manualQty, targets,
      { swim_minutes: form.swim_minutes, bike_minutes: form.bike_minutes, run_minutes: form.run_minutes },
      allProductsCatalog,
    ),
    [leckaSelection, manualQty, targets, allProductsCatalog, form.swim_minutes, form.bike_minutes, form.run_minutes]
  )

  const triPhaseSummary = useMemo(() => {
    const swimMin = Number(form.swim_minutes)
    const bikeMin = Number(form.bike_minutes)
    const runMin  = Number(form.run_minutes)
    if (!(swimMin > 0) || !(bikeMin > 0) || !(runMin > 0)) return null
    if (!String(targets.race_type).startsWith('triathlon_')) return null
    const bikeWindowEnd = swimMin + bikeMin
    let bikeCarbs = 0
    let runCarbs  = 0
    for (const item of effectiveSelection) {
      if (!item.timing_minutes || !item.product?.carbs_per_unit) continue
      for (const t of item.timing_minutes) {
        if (t >= 0 && t < bikeWindowEnd) bikeCarbs += item.product.carbs_per_unit
        else if (t >= bikeWindowEnd && t < targets.total_duration_minutes) runCarbs += item.product.carbs_per_unit
      }
    }
    return { swimMin, bikeMin, runMin, bikeWindowEnd, bikeCarbs: Math.round(bikeCarbs), runCarbs: Math.round(runCarbs) }
  }, [effectiveSelection, targets, form.swim_minutes, form.bike_minutes, form.run_minutes])

  const addonTimelineItems = useMemo(
    () => buildAddonTimelineItems(resolvedAddonItems, targets.total_duration_minutes),
    [resolvedAddonItems, targets.total_duration_minutes]
  )

  const timeline = useMemo(
    () => buildTimeline([...effectiveSelection, ...addonTimelineItems], targets.total_duration_minutes),
    [effectiveSelection, addonTimelineItems, targets.total_duration_minutes]
  )

  const gapSelection = useMemo(() => {
    if (regionType === 'international') {
      return effectiveSelection.map(item => ({
        product: item.product,
        quantity: item.quantity,
        note: item.note ?? '',
      }))
    }
    return aggregated.map(row => {
      const selItem = effectiveSelection.find(s => s.product.id === row.product.id)
      return { product: row.product, quantity: row.totalUnits, note: selItem?.note ?? '' }
    })
  }, [aggregated, effectiveSelection, regionType])

  const subtotal   = aggregated.reduce((sum, row) => sum + row.linePrice, 0)
  const totalPacks = aggregated.reduce(
    (sum, row) => sum + row.cartItems.reduce((s, item) => s + item.quantity, 0), 0
  )

  // Cart URL built from the already-optimised aggregated rows (may use variety pack)
  const cartURL = useMemo(
    () => embedCartURL(appendCartTracking(
      buildCartURLFromAggregated(aggregated, region === 'us' ? 'NUTRIPLAN10' : '', '', region),
      // planId arrives once the silent save returns; the link updates then
      { source: isEmbedded ? 'shopify_embed' : 'lecka_planner', medium: 'planner', planId },
    )),
    [aggregated, region, planId]
  )
  const onCartClick = placement => () => logCartClick({ planId, region, placement, mode: 'pro' })

  function handleRegionChange(newRegion) {
    setRegion(newRegion)
    saveRegion(newRegion)
    const userId = localStorage.getItem('lecka_user_id')
    if (userId) {
      fetch('/api/auth/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${userId}`,
        },
        body: JSON.stringify({ preferred_region: newRegion }),
      }).catch(() => {})
    }
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => execCopy(text))
    } else {
      execCopy(text)
    }
  }

  function execCopy(text) {
    const el = document.createElement('textarea')
    el.value = text
    el.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
    document.body.appendChild(el)
    el.focus()
    el.select()
    try { document.execCommand('copy') } catch (_) {}
    document.body.removeChild(el)
  }

  function handleChatClick(chatUrl) {
    const lines = aggregated.map(row =>
      `• ${row.totalUnits}x ${row.product.name} — ${formatPrice(row.linePrice, regionConfig.currency_symbol, regionConfig.decimals ?? 2)}`
    ).join('\n')
    const summary = [
      t('results:cta.chat.clipboardIntro'),
      lines,
      t('results:cta.chat.clipboardTotal', { total: formatPrice(subtotal, regionConfig.currency_symbol, regionConfig.decimals ?? 2) }),
    ].join('\n')

    setChatSummary(summary)
    copyToClipboard(summary)
    window.open(chatUrl, '_blank', 'noopener,noreferrer')
  }

  async function handleDownloadPdf() {
    setPdfState('generating')
    try {
      const res = await fetch('/api/send-plan?action=download', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          inputs:           form,
          targets,
          selectedProducts: effectiveSelection,
          region,
          lang:             i18n.language,
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const slug = (form.race_name || targets.race_type || 'plan')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'
      const a = document.createElement('a')
      a.href = url
      a.download = `lecka-${slug}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setPdfState('idle')
    } catch (err) {
      console.error('[ResultsPage] PDF download failed:', err)
      setPdfState('error')
      setTimeout(() => setPdfState('idle'), 3000)
    }
  }

  function handleCopyPlan() {
    const raceName = form.race_name || heroTitle
    const fmtMin = m => { const h = Math.floor(m / 60); const mn = m % 60; return h > 0 ? `${h}h${mn > 0 ? String(mn).padStart(2, '0') : ''}` : `${mn}min` }
    const productLines = effectiveSelection.map(item => {
      const timingSummary = item.timing_minutes?.length > 0
        ? t('copy.at', { times: item.timing_minutes.map(fmtMin).join(', ') })
        : ''
      return `• ${item.quantity}x ${item.product.name}${timingSummary ? ` (${timingSummary})` : ''}`
    }).join('\n')
    const summary = [
      t('copy.title', { race: raceName }),
      form.goal_time ? t('copy.goalTime', { time: form.goal_time }) : null,
      conditionLabel ? t('copy.conditions', { value: conditionLabel }) : null,
      '',
      t('copy.targets'),
      `• ${t('copy.carbs', { value: targets.carb_per_hour })}`,
      `• ${t('copy.sodium', { value: targets.sodium_per_hour })}`,
      `• ${t('copy.fluid', { value: targets.fluid_ml_per_hour })}`,
      '',
      productLines ? t('copy.products') : null,
      productLines || null,
      '',
      t('copy.footer'),
    ].filter(l => l !== null).join('\n')

    copyToClipboard(summary)
    setCopyPlanState('copied')
    setTimeout(() => setCopyPlanState('idle'), 2000)
  }

  function formatRaceDate(dateStr) {
    if (!dateStr) return null
    const d = new Date(dateStr + 'T00:00:00')
    return d.toLocaleDateString(i18n.language === 'vi' ? 'vi-VN' : 'en-US', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    })
  }

  function daysUntilRace(dateStr) {
    if (!dateStr) return null
    const race  = new Date(dateStr + 'T00:00:00')
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Math.round((race - today) / (1000 * 60 * 60 * 24))
  }

  function retryCoach() {
    try { if (proCoachCacheKeyRef.current) localStorage.removeItem(proCoachCacheKeyRef.current) } catch {}
    setCoachRetryKey(k => k + 1)
  }

  function handleAddonChange(productId, qty) {
    setAddonOverrides(prev => ({ ...prev, [productId]: qty }))
  }

  // Prefer athlete's race name → triathlon type label (if triathlon) → distance typed → race_type label
  const heroTitle      = form.race_name ||
    (form.sport === 'triathlon' ? getRaceLabel(t, targets.race_type) : null) ||
    (form.custom_km_display ? `${form.custom_km_display} ${form.dist_unit || 'km'}` : null) ||
    getRaceLabel(t, targets.race_type)
  const effortLabel    = getEffortLabel(t, targets.effort)
  const conditionLabel = getConditionLabel(t, targets.conditions)
  const surfaceLabel   = form.surface_type
    ? (form.surface_type.charAt(0).toUpperCase() + form.surface_type.slice(1))
    : null

  const [mobileTab, setMobileTab] = useState('timeline')
  const [sodiumCardDismissed, setSodiumCardDismissed] = useState(false)
  const htmlContent = useMemo(() => markdownToHtml(researchMarkdown), [])

  const totalKm = form.custom_race_km ?? RACE_DISTANCE_KM[targets.race_type] ?? null

  const orderSection = (
    <>
      {/* Region: picked in step 1 of the form, so a small select is enough here */}
      <label className="flex items-center gap-2 text-sm text-gray-500 mb-3">
        <span>{t('region.shopIn')}</span>
        <select
          value={region ?? ''}
          onChange={e => handleRegionChange(e.target.value)}
          className="flex-1 min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-[#1B1B1B] focus:border-[#48C4B0] focus:outline-none"
        >
          {region == null && <option value="" disabled>{t('region.selectPlaceholder')}</option>}
          {Object.entries(regionsConfig).map(([key, cfg]) => (
            <option key={key} value={key}>{t(`common:region.${key}`, { defaultValue: cfg.label })}</option>
          ))}
        </select>
      </label>

      {region == null ? (
        <div className="border-2 border-gray-100 rounded-2xl p-5 text-center text-sm text-gray-500">
          <p className="font-semibold text-[#1B1B1B] mb-1">{t('region.selectHint')}</p>
          <p>{t('common:ui.toSeePricing')}</p>
        </div>
      ) : regionType === 'international' ? (
        <div className="border border-gray-100 bg-gray-50/50 rounded-2xl p-5 space-y-3">
          <p className="text-sm text-[#1B1B1B] leading-relaxed">
            {t('cta.internationalNote')}
          </p>
          <a
            href="https://www.getlecka.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center w-full min-h-[48px] bg-[#F64866] hover:bg-[#e03558] text-white rounded-2xl text-sm font-bold transition-colors"
          >
            {t('cta.findLeckaSite')}
          </a>
        </div>
      ) : aggregated.length === 0 ? (
        <div className="border-l-4 border-[#48C4B0] bg-[#48C4B0]/5 rounded-r-lg p-4 text-sm text-[#1B1B1B] leading-snug">
          {t('cta.noProducts')}
        </div>
      ) : (
        <div className="border border-gray-100 bg-gray-50/50 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-gray-500">{t('results:cta.packs', { count: totalPacks })}</span>
            <span className="text-lg font-bold text-[#1B1B1B]">
              {formatPrice(subtotal, regionConfig.currency_symbol, regionConfig.decimals ?? 2)}
            </span>
          </div>

          {regionType === 'shopify' && (
            <>
              <a href={cartURL} target="_blank" rel="noopener noreferrer" onClick={onCartClick('kit_panel')}
                className="flex items-center justify-center w-full min-h-[48px] bg-[#F64866] hover:bg-[#e03558] text-white rounded-2xl text-sm font-bold transition-colors">
                {t('results:cta.buyPlan')}
              </a>
              {region === 'us' && (
                <p className="text-xs font-semibold text-[#48C4B0] text-center">{t('results:cta.discount')}</p>
              )}
              {region === 'us' && vpCartURL && (
                <a href={vpCartURL} target="_blank" rel="noopener noreferrer" onClick={onCartClick('variety_pack')}
                  className="flex items-center justify-center w-full min-h-[44px] border-2 border-[#48C4B0] text-[#48C4B0] rounded-2xl text-sm font-semibold hover:bg-[#48C4B0] hover:text-white transition-colors">
                  {t('results:cta.varietyPack')}
                </a>
              )}
            </>
          )}

          {regionType === 'distributor' && (
            <a href={regionConfig.store_url} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center w-full min-h-[48px] bg-[#F64866] hover:bg-[#e03558] text-white rounded-2xl text-sm font-bold transition-colors">
              {t('cta.shopAt', { name: t(`common:region.${region}`, { defaultValue: regionConfig.label }) })}
            </a>
          )}

          {chatSummary && (
            <div className="mt-2 bg-white rounded-xl p-3 border border-gray-100">
              <p className="text-xs font-semibold text-gray-500 mb-1.5">{t('results:cta.chat.summaryLabel')}</p>
              <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans select-all cursor-text leading-relaxed">{chatSummary}</pre>
            </div>
          )}
        </div>
      )}
    </>
  )

  const timelineTabContent = (
    <div className="space-y-6">
      <WarningBox warnings={targets.warnings} />
      <section>
        <SectionLabel>{t('section.raceTimeline')}</SectionLabel>
        <RaceTimelineV2 events={timeline} totalDuration={targets.total_duration_minutes} totalKm={totalKm} />
      </section>
      {triPhaseSummary && (
        <div className="rounded-xl border border-gray-100 bg-gray-50 divide-y divide-gray-100">
          <div className="flex items-start gap-3 px-4 py-3">
            <span className="text-base leading-tight mt-0.5">🏊</span>
            <div>
              <span className="text-sm font-semibold text-[#1B1B1B]">{t('common:ui.triSwim')}</span>
              <span className="text-xs text-gray-400 ml-2">0 → T+{triPhaseSummary.swimMin} min</span>
              <p className="text-xs text-gray-500 mt-0.5">{t('common:ui.triSwimNote')}</p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-4 py-3">
            <span className="text-base leading-tight mt-0.5">🚴</span>
            <div>
              <span className="text-sm font-semibold text-[#1B1B1B]">{t('common:ui.triBike')}</span>
              <span className="text-xs text-gray-400 ml-2">T+{triPhaseSummary.swimMin} → T+{triPhaseSummary.bikeWindowEnd} min</span>
              <p className="text-xs text-gray-500 mt-0.5">{t('common:ui.triBikeNote', { carbs: triPhaseSummary.bikeCarbs })}</p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-4 py-3">
            <span className="text-base leading-tight mt-0.5">🏃</span>
            <div>
              <span className="text-sm font-semibold text-[#1B1B1B]">{t('common:ui.triRun')}</span>
              <span className="text-xs text-gray-400 ml-2">T+{triPhaseSummary.bikeWindowEnd} → T+{targets.total_duration_minutes} min</span>
              <p className="text-xs text-gray-500 mt-0.5">{t('common:ui.triRunNote')}</p>
            </div>
          </div>
        </div>
      )}
      {leckaSelection.some(i => i.product?.type === 'ultra_gel') && (
        <div className="border-l-4 border-amber-400 bg-amber-50 rounded-r-xl p-3">
          <p className="text-xs font-semibold text-amber-900 mb-0.5">{t('common:ui.vestTitle')}</p>
          <p className="text-xs text-amber-800">{t('common:ui.vestBody')}</p>
        </div>
      )}
      {(() => {
        const f = targets.fluid_ml_per_hour
        const d = targets.total_duration_minutes
        let key
        if (d > 300)                key = 'nutrition.carry.vest2'
        else if (f > 500 && d > 120) key = 'nutrition.carry.vest1_5'
        else if (f > 500)           key = 'nutrition.carry.twoBottles'
        else if (d > 90)            key = 'nutrition.carry.softFlask'
        else                        key = 'nutrition.carry.singleBottle'
        return (
          <div className="border-l-4 border-[#48C4B0] pl-3 py-1">
            <p className="text-sm text-gray-600">{t(key)}</p>
          </div>
        )
      })()}
      <TrainingAccordion trainingInfo={trainingInfo} t={t} />
    </div>
  )

  const coachTabContent = (
    <div className="space-y-6">
      {!isPublicView && (
        <>
          <CoachNotes
            coachCopy={proCoachCopy}
            watchOut={proWatchOut}
            loading={proCoachLoading}
            failed={proCoachFailed}
            onRetry={retryCoach}
            startExpanded
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={retryCoach}
              disabled={proCoachLoading}
              className="text-xs text-gray-400 hover:text-[#48C4B0] transition-colors disabled:opacity-40 flex items-center gap-1"
            >
              <span>↻</span>
              <span>{proCoachLoading ? t('coachNotes.refreshing') : t('coachNotes.refresh')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  )

  const prefuelTabContent = (
    <PreFuelSection targets={targets} form={form} />
  )

  const saveShareItems = (onEmail) => [
    { key: 'pdf',   icon: '📄', label: t('common:ui.downloadPdf'), onClick: handleDownloadPdf, disabled: pdfState === 'generating' },
    { key: 'email', icon: '✉️', label: t('common:ui.emailPlan'),   onClick: onEmail },
    { key: 'share', icon: '🔗', label: t('common:ui.shareMyPlan'), onClick: () => setShowShareModal(true) },
    { key: 'copy',  icon: '📋', label: t('common:ui.copyPlan'),    onClick: handleCopyPlan },
  ]
  // The menu button doubles as the status line for copy / PDF
  const saveShareLabel =
    copyPlanState === 'copied'   ? t('action.copied')
    : pdfState === 'generating'  ? t('action.preparing')
    : t('action.saveShare')

  const coverageOf = (given, target, unit) => given > 0 ? {
    text:  t('tiles.planGives', { value: `${given}${unit}` }),
    cls:   nutritionStatusClass(given, target),
    title: nutritionStatusLabel(given, target, t),
  } : null
  const modelNoteOf = (v, unit) => v != null ? t('nutrition.modelSuggested', { value: `${v}${unit}/h` }) : null
  const targetTiles = [
    { value: targets.carb_per_hour,     unit: 'g',  label: t('tiles.carbsPerHour'),
      coverage: coverageOf(provided.carbs_per_hour_provided, targets.carb_per_hour, 'g'),
      modelNote: modelNoteOf(formModelTargets?.carb_per_hour, 'g') },
    { value: targets.sodium_per_hour,   unit: 'mg', label: t('tiles.sodiumPerHour'),
      coverage: coverageOf(provided.sodium_per_hour_provided, targets.sodium_per_hour, 'mg'),
      modelNote: modelNoteOf(formModelTargets?.sodium_per_hour, 'mg') },
    { value: targets.fluid_ml_per_hour, unit: 'ml', label: t('tiles.fluidPerHour'),
      note: t('nutrition.fluidNote'),
      modelNote: modelNoteOf(formModelTargets?.fluid_ml_per_hour, 'ml') },
  ]
  const aboveGuidelines = formModelTargets &&
    (targets.carb_per_hour > 120 || targets.sodium_per_hour > 1800 || targets.fluid_ml_per_hour > 1500)

  const planSummary = buildPlanSummary(timeline, targets.fluid_ml_per_hour, t)
  const planSummaryLine = planSummary.length > 0 && (
    <p className="text-sm text-white font-medium leading-snug mt-2">
      {planSummary.join(' · ')}
    </p>
  )

  // Targets + coverage, with the full breakdown one tap away
  const targetsBlock = (
    <>
      <TargetsBar tiles={targetTiles} />
      {aboveGuidelines && (
        <p className="text-xs text-amber-600 mt-2">{t('nutrition.aboveGuidelines')}</p>
      )}
      <details className="group mt-2">
        <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-[#48C4B0] hover:underline">
          {t('why.title')}
          <span className="transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <div className="mt-3">
          <NutritionSummary targets={targets} provided={provided} foundationTargets={foundationTargets} addonCoverage={addonCoverage} modelTargets={formModelTargets} hideLabel />
        </div>
      </details>
    </>
  )

  const scienceTabContent = (
    <div
      className="prose prose-sm max-w-none text-sm"
      dangerouslySetInnerHTML={{ __html: htmlContent }}
    />
  )

  return (
    <div className="bg-white">

      {/* ── Modals ──────────────────────────────────────────────────────────── */}
      {showShareModal && (
        <ShareModal
          onClose={() => setShowShareModal(false)}
          planUrl={planId ? `plan.getlecka.com/plan/${planId}` : 'plan.getlecka.com'}
          planProps={{
            raceName:      heroTitle,
            duration:      formatDuration(targets.total_duration_minutes),
            conditions:    conditionLabel,
            effort:        effortLabel,
            carbsPerHour:  targets.carb_per_hour,
            sodiumPerHour: targets.sodium_per_hour,
            fluidPerHour:  targets.fluid_ml_per_hour,
            totalCarbs:    targets.total_carbs,
            totalSodium:   targets.total_sodium,
            products:      gapSelection.map(i => ({ name: i.product.name, quantity: i.quantity, type: i.product.type })),
            region,
          }}
        />
      )}

      {/* ── Desktop Nav bar ─────────────────────────────────────────────────── */}
      <div className="hidden lg:block">
        {isEmbedded ? null : <Nav />}
      </div>

      {/* ── Desktop teal hero header ─────────────────────────────────────────── */}
      <div className="hidden lg:flex bg-[#48C4B0] px-5 py-3
                      items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-base font-bold text-white leading-tight">{heroTitle}</h1>
          {planSummaryLine}
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {(() => {
              const km = form.custom_race_km > 0
                ? form.custom_race_km
                : RACE_DISTANCE_KM[targets.race_type] ?? null
              return km && !String(heroTitle).includes(String(km)) ? (
                <span className="bg-black/15 text-white rounded-full px-2.5 py-0.5 text-[10px] font-medium">
                  {km} km
                </span>
              ) : null
            })()}
            <span className="bg-black/15 text-white rounded-full px-2.5 py-0.5 text-[10px]">
              {form.goal_time ? t('header.target', { time: formatDuration(targets.total_duration_minutes) })
                              : formatDuration(targets.total_duration_minutes)}
            </span>
            {conditionLabel && (
              <span className="bg-black/15 text-white rounded-full px-2.5 py-0.5 text-[10px]">
                {conditionLabel}
              </span>
            )}
            {effortLabel && (
              <span className="bg-black/15 text-white rounded-full px-2.5 py-0.5 text-[10px]">
                {effortLabel}
              </span>
            )}
            {form.race_date && daysUntilRace(form.race_date) > 0 && (
              <span className="bg-white/20 text-white rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                {new Date(form.race_date).toLocaleDateString(i18n.language === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {t('header.daysToGo', { count: daysUntilRace(form.race_date) })}
              </span>
            )}
            {form.race_date && daysUntilRace(form.race_date) === 0 && (
              <span className="bg-[#F64866] text-white rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                {t('header.raceDay')}
              </span>
            )}
            {form.training_mode && (
              <span className="bg-amber-400/80 text-white rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                {t('results:header.trainingRun')}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0 mt-0.5">
          <SaveShareMenu
            label={saveShareLabel}
            items={saveShareItems(() => emailRef.current?.scrollIntoView({ behavior: 'smooth' }))}
            buttonClassName="bg-white/20 hover:bg-white/30 border-none rounded-lg px-3 py-1.5 text-white text-xs font-medium transition-colors"
          />
          {regionType === 'international' ? (
            <a href="https://www.getlecka.com" target="_blank" rel="noopener noreferrer"
               className="bg-[#F64866] hover:bg-[#e03558] rounded-lg px-3 py-1.5 text-white text-xs font-semibold transition-colors">
              {t('cta.findLeckaShort')}
            </a>
          ) : (
            <a href={cartURL} target="_blank" rel="noopener noreferrer" onClick={onCartClick('header')}
               className="bg-[#F64866] hover:bg-[#e03558] rounded-lg px-3 py-1.5 text-white text-xs font-semibold transition-colors">
              {t('cta.buyPlanShort')}
            </a>
          )}
        </div>
      </div>

      {/* ── Mobile view (<1024px) ───────────────────────────────────────────── */}
      <div className="lg:hidden">
        {/* Nav */}
        {isEmbedded ? (
          <div className="sticky top-0 z-10 bg-white border-b border-gray-100">
            <div className="max-w-lg mx-auto px-5 py-3 flex items-center justify-between">
              <button
                type="button"
                onClick={onBack}
                className="text-sm text-[#48C4B0] font-medium hover:underline min-h-[44px] flex items-center"
              >
                {t('common:nav.back')}
              </button>
              <img src="/Lecka-Logo-New%20Green%20Font.png" alt="Lecka" className="h-6" />
              <LanguageSwitcher compact />
            </div>
          </div>
        ) : (
          <Nav />
        )}

        {/* Teal header */}
        <div className="bg-[#48C4B0] px-5 pt-4 pb-4">
          <h1 className="text-xl font-bold text-white">{heroTitle}</h1>
          {planSummaryLine}
          <p className="text-sm text-white/80 mt-1 flex flex-wrap items-center gap-1.5">
            {(() => {
              const km = form.custom_race_km > 0
                ? form.custom_race_km
                : RACE_DISTANCE_KM[targets.race_type] ?? null
              return km && !String(heroTitle).includes(String(km)) ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/15 text-white text-xs">
                  {km} km
                </span>
              ) : null
            })()}
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/15 text-white text-xs">
              {form.goal_time ? t('header.target', { time: formatDuration(targets.total_duration_minutes) }) : formatDuration(targets.total_duration_minutes)}
            </span>
            {conditionLabel && <span className="opacity-80">{conditionLabel}</span>}
          </p>
          <div className="mt-3">
            <SaveShareMenu
              align="left"
              label={saveShareLabel}
              items={saveShareItems(() => { setMobileTab('order'); setTimeout(() => emailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100) })}
              buttonClassName="px-3.5 h-8 rounded-full bg-white/20 text-white text-xs font-medium hover:bg-white/30 transition-colors"
            />
          </div>
        </div>

        {/* Mobile targets (compact) */}
        <div className="px-4 py-3 bg-white border-b border-gray-100">
          {targetsBlock}
        </div>

        {/* Mobile tabs */}
        <div className="sticky top-0 z-10 bg-white border-b border-gray-200 flex">
          {[
            { key: 'timeline', label: t('tabs.timeline') },
            { key: 'products', label: t('tabs.products') },
            { key: 'coach',    label: t('tabs.coachShort') },
            { key: 'prefuel',  label: t('tabs.prefuelShort') },
            { key: 'order',    label: t('tabs.order') },
          ].map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMobileTab(tab.key)}
              className={[
                'flex-1 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors',
                mobileTab === tab.key
                  ? 'border-[#48C4B0] text-[#1B1B1B]'
                  : 'border-transparent text-gray-400',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Mobile tab content */}
        <div className="max-w-lg mx-auto px-5 py-6 space-y-8 pb-32">
          {mobileTab === 'timeline' && timelineTabContent}
          {mobileTab === 'products' && (
            <div className="space-y-6">
              <section>
                <SectionLabel>
                  {form.fuelling_style === 'gels_only'       ? t('section.yourGels')
                   : form.fuelling_style === 'gels_and_bars'  ? t('section.yourGelsAndBars')
                   : form.fuelling_style === 'drink_mix_base' ? t('section.yourGelsDrinkMix')
                   : t('section.whatToTake')}
                </SectionLabel>
                <PlanProductEditor
                  region={region}
                  regionType={regionType}
                  leckaSelection={leckaSelection}
                  resolvedAddonItems={resolvedAddonItems}
                  addonOverrides={addonOverrides}
                  onAddonChange={handleAddonChange}
                  manualQty={manualQty}
                  setManualQty={setManualQty}
                  targets={targets}
                  provided={provided}
                  catalog={allProductsCatalog}
                />
                <SodiumGapCard
                  targets={targets}
                  provided={provided}
                  resolvedAddonItems={resolvedAddonItems}
                  addonOverrides={addonOverrides}
                  onAddonChange={handleAddonChange}
                  dismissed={sodiumCardDismissed}
                  onDismiss={() => setSodiumCardDismissed(true)}
                />
              </section>
            </div>
          )}
          {mobileTab === 'prefuel' && (
            <div className="space-y-6">
              {prefuelTabContent}
            </div>
          )}
          {mobileTab === 'coach' && (
            <div className="space-y-6">
              {!isPublicView && (
                <CoachNotes
                  coachCopy={proCoachCopy}
                  watchOut={proWatchOut}
                  loading={proCoachLoading}
                  failed={proCoachFailed}
                  onRetry={retryCoach}
                  startExpanded
                />
              )}
              <details className="mt-4">
                <summary className="text-xs font-semibold text-[#48C4B0] cursor-pointer list-none flex items-center gap-1">
                  <span>{t('section.gutProtocol')}</span>
                  <span className="text-gray-400">↓</span>
                </summary>
                <div className="mt-3">
                  <GutTrainingTab targets={targets} form={form} leckaSelection={leckaSelection} />
                </div>
              </details>
            </div>
          )}
          {mobileTab === 'order' && (
            <div className="space-y-6">
              <section>
                <SectionLabel>{t('section.getProducts')}</SectionLabel>
                {orderSection}
              </section>
              <div ref={emailRef}>
                <PlanDeliveryCard
                  targets={targets}
                  selection={effectiveSelection}
                  form={form}
                  region={region}
                  hideSave={hideSave}
                  resolvedAddonItems={resolvedAddonItems}
                  planId={planId}
                />
              </div>
            </div>
          )}
        </div>

        {/* Mobile sticky bottom bar */}
        <div className="fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-gray-200 px-5 py-3">
          {regionType === 'international' ? (
            <a
              href="https://www.getlecka.com"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center w-full min-h-[48px] bg-[#F64866] hover:bg-[#e03558] text-white rounded-2xl text-sm font-bold transition-colors"
            >
              {t('cta.findLeckaSite')}
            </a>
          ) : (
            <a
              href={cartURL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onCartClick('mobile_bar')}
              className="flex items-center justify-center w-full min-h-[48px] bg-[#F64866] hover:bg-[#e03558] text-white rounded-2xl text-sm font-bold transition-colors"
            >
              {aggregated.length > 0
                ? t('cta.buyPlanPrice', { price: formatPrice(subtotal, regionConfig.currency_symbol, regionConfig.decimals ?? 2) })
                : t('cta.buyPlanShort')}
            </a>
          )}
        </div>
      </div>

      {/* ── Desktop two-column layout (≥1024px) ─────────────────────────────── */}
      <div className="hidden lg:grid" style={{ gridTemplateColumns: '1fr 2fr' }}>

        {/* Left column */}
        <PlanLeftColumn>
          {/* Targets + what the plan covers, right above the products */}
          <section>
            {targetsBlock}
          </section>

          {/* What to take */}
          <section>
            <p className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-2">
              {form.fuelling_style === 'gels_only'       ? t('section.yourGels')
               : form.fuelling_style === 'gels_and_bars'  ? t('section.yourGelsAndBars')
               : form.fuelling_style === 'drink_mix_base' ? t('section.yourGels')
               : t('section.whatToTake')}
            </p>
            <PlanProductEditor
              region={region}
              regionType={regionType}
              leckaSelection={leckaSelection}
              resolvedAddonItems={resolvedAddonItems}
              addonOverrides={addonOverrides}
              onAddonChange={handleAddonChange}
              manualQty={manualQty}
              setManualQty={setManualQty}
              targets={targets}
              provided={provided}
              catalog={allProductsCatalog}
            />
            <SodiumGapCard
              targets={targets}
              provided={provided}
              resolvedAddonItems={resolvedAddonItems}
              addonOverrides={addonOverrides}
              onAddonChange={handleAddonChange}
              dismissed={sodiumCardDismissed}
              onDismiss={() => setSodiumCardDismissed(true)}
            />
          </section>

          {/* Order card */}
          <section>
            <SectionLabel>{t('section.getProducts')}</SectionLabel>
            {orderSection}
          </section>

          {/* Email plan */}
          <div ref={emailRef}>
            <PlanDeliveryCard
              targets={targets}
              selection={effectiveSelection}
              form={form}
              region={region}
              hideSave={hideSave}
              resolvedAddonItems={resolvedAddonItems}
              planId={planId}
            />
          </div>


          {/* Footer links */}
          <div className="pt-4 border-t border-gray-100 space-y-2">
            <p className="text-xs text-gray-400 text-center">
              <a href="https://www.getlecka.com" target="_blank" rel="noopener noreferrer" className="hover:text-[#48C4B0]">getlecka.com</a>
              {' '}·{' '}
              <a href="mailto:info@getlecka.com" className="hover:text-[#48C4B0]">info@getlecka.com</a>
            </p>
            <div className="flex flex-wrap justify-center gap-x-3 gap-y-1">
              {[
                { label: 'US', href: 'https://www.getlecka.com' },
                { label: 'VN', href: 'https://www.getlecka.vn' },
                { label: 'DE', href: 'https://www.getlecka.de' },
                { label: 'DK', href: 'https://www.getlecka.dk' },
                { label: 'CH', href: 'https://www.getlecka.ch' },
                { label: 'SG', href: 'https://www.rdrc.sg/collections/lecka' },
                { label: 'HK', href: 'https://foodisdom.is/collections/lecka' },
              ].map(({ label, href }) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-gray-400 hover:text-[#48C4B0] transition-colors">
                  {label}
                </a>
              ))}
            </div>
          </div>

          <ClaudeBanner />
        </PlanLeftColumn>

        {/* Right column with tabs */}
        <PlanRightColumn
          defaultTab="timeline"
          tabs={[
            {
              key: 'timeline',
              label: t('tab.timeline'),
              content: timelineTabContent,
            },
            {
              key: 'coach',
              label: t('tab.coachNotes'),
              content: coachTabContent,
            },
            {
              key: 'prefuel',
              label: t('tab.preFueling'),
              content: prefuelTabContent,
            },
            {
              key: 'gut',
              label: t('tab.gutTraining'),
              content: (
                <GutTrainingTab
                  targets={targets}
                  form={form}
                  leckaSelection={leckaSelection}
                />
              ),
            },
            {
              key: 'science',
              label: t('tab.science'),
              content: scienceTabContent,
            },
          ]}
        />

      </div>
    </div>
  )
}
