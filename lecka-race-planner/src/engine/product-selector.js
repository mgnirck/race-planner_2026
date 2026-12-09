/**
 * product-selector.js
 *
 * Selects products for a given set of nutrition targets, respecting user
 * product-flavour preferences and rotating variety on longer races.
 *
 * Export: selectProducts(targets, preferredProductIds?, region?, options?) → Array<{product, quantity, timing_minutes, note}>
 *
 * preferredProductIds (optional) — array of product IDs the athlete prefers.
 *   If omitted / empty, sensible defaults are used.
 *   For races with ≥ 5 gel slots the selector cycles through the chosen
 *   non-caffeine flavours so the athlete gets variety.
 *
 * region (optional) — filters products to those available in that region.
 *   Falls back to 'us' if not specified.
 *
 * options.fuelling_style — affects bar placement:
 *   'gels_only' | 'flexible' | undefined  → bars before + after only
 *   'gels_and_bars'                        → bars before + during (≥3h) + after
 *   'drink_mix_base'                       → bars before + after + powder placeholder
 *
 * Ultra Gel logic:
 *   Ultra gels (type 'ultra_gel') are 65g carbs / 102g per unit. They are gated
 *   to qualifying long races and timed at 50-min intervals (not 30 min). When the
 *   user selects both ultra gels and regular gels, ultra gels anchor the plan
 *   (~70% of carbs) and regular gels fill the gaps between them.
 */

import staticProducts from '../config/products.json'
import formulaConfig   from '../config/formula-config.json'
import { isAvailableInRegion } from './region-utils.js'

const TRIATHLON_RACE_TYPES = new Set(['triathlon_sprint', 'triathlon_olympic', 'triathlon_70_3', 'triathlon_140_6'])

// Races where ultra gels are appropriate in the default plan
const QUALIFYING_RACES_FOR_ULTRA = new Set(['ultra_50k', 'ultra_100k', 'triathlon_140_6'])
const MARATHON_ULTRA_MIN_MINUTES = 240  // marathons with goal time > 4h

export function selectProducts(targets, preferredProductIds = [], region = 'us', options = {}, allProducts = null) {
  const products = allProducts ?? staticProducts
  const { total_duration_minutes, caffeine_ok, total_carbs, race_type } = targets
  const { timing_rules: timingRules, caffeine_rules: caffeineRules } = formulaConfig
  const ultraGelRules = timingRules.ultra_gel

  // ── Triathlon split context ───────────────────────────────────────────────
  const swimMin = typeof options.swim_minutes === 'number' ? options.swim_minutes : null
  const bikeMin = typeof options.bike_minutes === 'number' ? options.bike_minutes : null
  const runMin  = typeof options.run_minutes  === 'number' ? options.run_minutes  : null
  const isTriSplit = TRIATHLON_RACE_TYPES.has(race_type) &&
    swimMin > 0 && bikeMin > 0 && runMin > 0

  // The stretches of the race where gels can be taken (one window, or bike + run).
  const windows = getIntakeWindows(targets, options)

  // ── Filter the full catalogue to products available in this region ────────
  const availableProducts = products.filter(p =>
    isAvailableInRegion(p, region) && p.type !== 'variety_pack'
  )

  // ── Qualify race for ultra gel defaults ───────────────────────────────────
  const isUltraGelRace = QUALIFYING_RACES_FOR_ULTRA.has(race_type) ||
    (race_type === 'marathon' && total_duration_minutes >= MARATHON_ULTRA_MIN_MINUTES)

  // ── Resolve product pools ─────────────────────────────────────────────────
  const preferred     = availableProducts.filter(p => preferredProductIds.includes(p.id))
  const preferredGels = preferred.filter(p => p.type === 'gel' || p.type === 'ultra_gel')
  const preferredBars = preferred.filter(p => p.type === 'bar')

  const selectedGels = preferredGels.length > 0
    ? preferredGels
    : resolveDefaultGels(availableProducts, caffeine_ok, isUltraGelRace)

  const bars = preferredBars.length > 0
    ? preferredBars
    : resolveDefaultBars(availableProducts)

  // ── Split gels by type ────────────────────────────────────────────────────
  const ultraGels   = selectedGels.filter(g => g.type === 'ultra_gel')
  const regularGels = selectedGels.filter(g => g.type === 'gel')

  const selected = []

  // ── Build gel items based on what types are present ───────────────────────
  if (ultraGels.length === 0) {
    // Regular gels only — existing logic unchanged
    buildRegularGelSection(
      selected, total_carbs, regularGels, total_duration_minutes,
      timingRules, caffeineRules, caffeine_ok, windows
    )
  } else if (regularGels.length === 0) {
    // Ultra gels only
    buildUltraGelSection(
      selected, total_carbs, ultraGels, total_duration_minutes, ultraGelRules, windows
    )
  } else {
    // Mixed: ultra gels anchor the plan, regular gels fill the gaps
    buildMixedGelSection(
      selected, total_carbs, ultraGels, regularGels, total_duration_minutes,
      timingRules, caffeineRules, ultraGelRules, caffeine_ok, windows
    )
  }

  // ── Bars: placement depends on fuelling_style ────────────────────────────
  const fuelling_style = options.fuelling_style

  if (bars.length > 0) {
    let barIndex = 0
    const nextBar = () => {
      const b = bars[barIndex % bars.length]
      barIndex++
      return b
    }

    if (fuelling_style === 'gels_and_bars') {
      if (total_duration_minutes >= 60) {
        selected.push({
          product:        nextBar(),
          quantity:       1,
          timing_minutes: [-30],
          note:           timingRules.before.note,
        })
      }
      if (total_duration_minutes >= 180) {
        selected.push({
          product:        nextBar(),
          quantity:       1,
          timing_minutes: [Math.round(total_duration_minutes * 0.4)],
          note:           timingRules.during.note,
        })
      }
      if (total_duration_minutes >= 360) {
        selected.push({
          product:        nextBar(),
          quantity:       1,
          timing_minutes: [Math.round(total_duration_minutes * 0.65)],
          note:           timingRules.during.note,
        })
      }
      selected.push({
        product:        nextBar(),
        quantity:       1,
        timing_minutes: [total_duration_minutes + 15],
        note:           timingRules.after.note,
      })
    } else {
      if (total_duration_minutes >= 60) {
        selected.push({
          product:        nextBar(),
          quantity:       1,
          timing_minutes: [-30],
          note:           timingRules.before.note,
        })
      }
      selected.push({
        product:        nextBar(),
        quantity:       1,
        timing_minutes: [total_duration_minutes + 15],
        note:           timingRules.after.note,
      })
    }
  }

  // ── Drink mix placeholder ─────────────────────────────────────────────────
  if (fuelling_style === 'drink_mix_base') {
    selected.push({
      product: {
        id:   'lecka-powder-coming-soon',
        name: 'Lecka Carb + Hydration Powder (coming soon)',
        type: 'powder_placeholder',
      },
      quantity:       0,
      timing_minutes: [],
      note:           'Join the waitlist — launching soon',
    })
  }

  // ── Triathlon-aware timing overrides ─────────────────────────────────────
  if (isTriSplit) {
    const bikeWindowEnd = swimMin + bikeMin - 15

    for (const item of selected) {
      if (item.product.type === 'bar') {
        const t = item.timing_minutes[0]
        if (t === undefined) continue
        if (t < 0) {
          item.timing_minutes = [-90]
          item.note = 'Eat ~90 min before start — well before your swim'
        } else if (t >= 0 && t < total_duration_minutes) {
          // During-race bar: keep only if it falls in the bike window
          if (t < swimMin || t > bikeWindowEnd) {
            item.timing_minutes = []
            item.quantity = 0
          }
        }
        // After-race bar: unchanged
      }
    }
  }

  // ── High-fat timing constraint ────────────────────────────────────────────
  const earlyThreshold = Math.round(total_duration_minutes * 0.75)
  for (const item of selected) {
    if (!item.product.high_fat) continue
    const filtered = item.timing_minutes.filter(m => m >= 0 && m <= earlyThreshold)
    if (filtered.length < item.timing_minutes.length) {
      item.timing_minutes = filtered
      item.quantity = filtered.length
      item.note = 'Best in the first half — peanut butter slows absorption'
    }
  }

  return selected.filter(item =>
    item.product.type === 'powder_placeholder' || item.quantity > 0
  )
}

/**
 * The stretches of the race in which gels can be taken, as [{ start, end }]
 * (minutes from the start, inclusive). Used by selectProducts and by the
 * results page when an athlete changes gel quantities by hand.
 * options: { swim_minutes, bike_minutes, run_minutes } for triathlons; when
 * they are missing the splits are estimated so no gel lands in the swim.
 */
export function getIntakeWindows(targets, options = {}) {
  const { total_duration_minutes, race_type } = targets
  const swim = Number(options.swim_minutes)
  const bike = Number(options.bike_minutes)
  const run  = Number(options.run_minutes)
  let triSplit = null
  if (TRIATHLON_RACE_TYPES.has(race_type)) {
    triSplit = swim > 0 && bike > 0 && run > 0
      ? { swim, bike }
      : estimateTriSplit(race_type, total_duration_minutes)
  }
  return buildIntakeWindows(total_duration_minutes, triSplit)
}

// ── Gel section builders ──────────────────────────────────────────────────────

function buildRegularGelSection(selected, totalCarbs, regularGels, totalDurationMinutes, timingRules, caffeineRules, caffeine_ok, windows) {
  const gelSlots   = buildGelSlots(totalCarbs, regularGels, windows, timingRules.during.min_interval_min)
  const duringNote = intakeNote(gelSlots)
  const useVariety = gelSlots.length >= 5

  const plainGelPool = regularGels.filter(p => !p.caffeine)
  const plainGels    = plainGelPool.length > 0 ? plainGelPool : regularGels
  const cafGels      = regularGels.filter(p => p.caffeine)

  const { plainSlots, cafSlots } = assignCaffeineSlots(
    gelSlots, caffeine_ok, totalDurationMinutes, caffeineRules
  )

  addPlainGelItems(selected, plainGels, plainSlots, duringNote, useVariety)
  addCafGelItems(selected, cafGels, cafSlots, duringNote)
}

function buildUltraGelSection(selected, totalCarbs, ultraGels, totalDurationMinutes, ultraGelRules, windows) {
  const ultraSlots = buildGelSlots(totalCarbs, ultraGels, windows, ultraGelRules.min_interval_min)
  if (!ultraSlots.length) return

  const note = ultraNote(ultraGelRules, ultraSlots)

  if (ultraGels.length > 1) {
    const byProduct = {}
    ultraSlots.forEach((slot, i) => {
      const p = ultraGels[i % ultraGels.length]
      if (!byProduct[p.id]) byProduct[p.id] = { product: p, slots: [] }
      byProduct[p.id].slots.push(slot)
    })
    for (const { product, slots } of Object.values(byProduct)) {
      selected.push({ product, quantity: slots.length, timing_minutes: slots, note })
    }
  } else {
    selected.push({ product: ultraGels[0], quantity: ultraSlots.length, timing_minutes: ultraSlots, note })
  }
}

function buildMixedGelSection(selected, totalCarbs, ultraGels, regularGels, totalDurationMinutes, timingRules, caffeineRules, ultraGelRules, caffeine_ok, windows) {
  const { ultraSlots, regSlots } = buildMixedGelSlots(
    totalCarbs, ultraGels, regularGels, windows, timingRules, ultraGelRules
  )
  const allSlots = [...ultraSlots, ...regSlots].sort((a, b) => a - b)

  // Ultra gel items
  if (ultraSlots.length > 0) {
    selected.push({ product: ultraGels[0], quantity: ultraSlots.length, timing_minutes: ultraSlots, note: ultraNote(ultraGelRules, ultraSlots) })
  }

  // Regular gel items (with caffeine logic)
  if (regSlots.length > 0) {
    const regNote = intakeNote(allSlots)
    const plainGelPool = regularGels.filter(p => !p.caffeine)
    const plainGels    = plainGelPool.length > 0 ? plainGelPool : regularGels
    const cafGels      = regularGels.filter(p => p.caffeine)

    const { plainSlots, cafSlots } = assignCaffeineSlots(
      regSlots, caffeine_ok, totalDurationMinutes, caffeineRules
    )

    addPlainGelItems(selected, plainGels, plainSlots, regNote, regSlots.length >= 5)
    addCafGelItems(selected, cafGels, cafSlots, regNote)
  }
}

// Notes keep the "First intake at ~X min, then every Y min" shape that
// i18n-utils.translateNote parses; Y is the typical gap in this schedule.
function intakeNote(slots) {
  if (!slots.length) return ''
  return `First intake at ~${slots[0]} min, then every ${typicalGap(slots, 30)} min`
}

function ultraNote(ultraGelRules, slots) {
  return `${ultraGelRules.note} — first at ~${slots[0]} min, then every ${typicalGap(slots, ultraGelRules.interval_min)} min`
}

function typicalGap(slots, fallback) {
  if (slots.length < 2) return fallback
  const gaps = slots.slice(1).map((t, i) => t - slots[i]).sort((a, b) => a - b)
  const median = gaps[Math.floor(gaps.length / 2)]
  return Math.max(5, Math.round(median / 5) * 5)
}

// ── Gel item helpers ──────────────────────────────────────────────────────────

function addPlainGelItems(selected, plainGels, plainSlots, duringNote, useVariety) {
  if (!plainSlots.length || !plainGels.length) return

  if (useVariety && plainGels.length > 1) {
    const byProduct = {}
    plainSlots.forEach((slot, i) => {
      const p = plainGels[i % plainGels.length]
      if (!byProduct[p.id]) byProduct[p.id] = { product: p, slots: [] }
      byProduct[p.id].slots.push(slot)
    })
    for (const { product, slots } of Object.values(byProduct)) {
      selected.push({ product, quantity: slots.length, timing_minutes: slots, note: duringNote })
    }
  } else {
    selected.push({ product: plainGels[0], quantity: plainSlots.length, timing_minutes: plainSlots, note: duringNote })
  }
}

function addCafGelItems(selected, cafGels, cafSlots, duringNote) {
  if (!cafSlots.length || !cafGels.length) return

  if (cafGels.length > 1) {
    const byProduct = {}
    cafSlots.forEach((slot, i) => {
      const p = cafGels[i % cafGels.length]
      if (!byProduct[p.id]) byProduct[p.id] = { product: p, slots: [] }
      byProduct[p.id].slots.push(slot)
    })
    for (const { product, slots } of Object.values(byProduct)) {
      selected.push({ product, quantity: slots.length, timing_minutes: slots, note: `${duringNote} — caffeine boost` })
    }
  } else {
    selected.push({
      product:        cafGels[0],
      quantity:       cafSlots.length,
      timing_minutes: cafSlots,
      note:           `${duringNote} — caffeine boost at ${cafSlots.map(m => formatMin(m)).join(', ')}`,
    })
  }
}

// ── Caffeine slot assignment ───────────────────────────────────────────────────

function assignCaffeineSlots(gelSlots, caffeine_ok, totalDurationMinutes, caffeineRules) {
  const firstCaffeineMin = Math.max(
    caffeineRules.first_dose_offset_min,
    totalDurationMinutes * (caffeineRules.first_dose_race_fraction ?? 0.4),
  )

  const plainSlots = []
  const cafSlots   = []
  let lastCaffeineDoseAt = -Infinity

  for (const slot of gelSlots) {
    const minutesSinceLast = slot - lastCaffeineDoseAt
    const isCaffeineEligible =
      caffeine_ok &&
      slot >= firstCaffeineMin &&
      minutesSinceLast >= 60 &&
      (totalDurationMinutes - slot) >= 30

    if (isCaffeineEligible) {
      cafSlots.push(slot)
      lastCaffeineDoseAt = slot
    } else {
      plainSlots.push(slot)
    }
  }

  return { plainSlots, cafSlots }
}

// ── Default-selection helpers ─────────────────────────────────────────────────

const GEL_DEFAULTS_CAFFEINE    = ['gel-passion-fruit', 'gel-coffee-cacao']
const GEL_DEFAULTS_NO_CAFFEINE = ['gel-passion-fruit', 'gel-banana']
const BAR_DEFAULT_ID           = 'bar-mango-coconut'
const ULTRA_GEL_DEFAULT_ID     = 'ultra-gel-passion-fruit-mango'

function resolveDefaultGels(availableProducts, caffeine_ok, isUltraGelRace) {
  if (isUltraGelRace) {
    const ultraGel = availableProducts.find(p => p.id === ULTRA_GEL_DEFAULT_ID)
    if (ultraGel) return [ultraGel]
  }

  const ids = caffeine_ok ? GEL_DEFAULTS_CAFFEINE : GEL_DEFAULTS_NO_CAFFEINE
  const defaults = ids.map(id => availableProducts.find(p => p.id === id)).filter(Boolean)
  if (defaults.length > 0) return defaults
  const fallback = availableProducts.find(p => p.type === 'gel' || p.type === 'ultra_gel')
  return fallback ? [fallback] : []
}

function resolveDefaultBars(availableProducts) {
  const bar = availableProducts.find(p => p.id === BAR_DEFAULT_ID)
  if (bar) return [bar]
  const fallback = availableProducts.find(p => p.type === 'bar')
  return fallback ? [fallback] : []
}

// ── Slot-building helpers ─────────────────────────────────────────────────────

function getFirstIntakeMin(totalDurationMinutes) {
  if (totalDurationMinutes < 60)  return 15
  if (totalDurationMinutes < 120) return 30
  if (totalDurationMinutes < 240) return 25
  return 20
}

// No gel in the final stretch: it can't be absorbed before the finish line.
function finishBufferMin(totalDurationMinutes) {
  return totalDurationMinutes < 90 ? 10 : 15
}

const T1_SETTLE_MIN   = 10 // settle on the bike before the first gel
const T2_CLEAR_MIN    = 10 // last bike gel at least this long before T2
const RUN_SETTLE_MIN  = 10 // settle into the run before the first run gel
const BIKE_MIN_GAP    = 15 // regular gels may be closer on the bike, where they're easier to take

// Typical swim / bike shares, used only when a triathlon plan has no splits.
const TRI_SPLIT_SHARES = {
  triathlon_sprint:  { swim: 0.17, bike: 0.50 },
  triathlon_olympic: { swim: 0.17, bike: 0.50 },
  triathlon_70_3:    { swim: 0.11, bike: 0.53 },
  triathlon_140_6:   { swim: 0.11, bike: 0.53 },
}

function estimateTriSplit(raceType, totalDurationMinutes) {
  const share = TRI_SPLIT_SHARES[raceType]
  if (!share) return null
  return {
    swim: Math.round(totalDurationMinutes * share.swim),
    bike: Math.round(totalDurationMinutes * share.bike),
  }
}

/**
 * The stretches of the race in which gels can be taken, as [{ start, end }]
 * in minutes from the start (both inclusive).
 *   Single sport: first intake → finish minus a buffer.
 *   Triathlon:    bike (after T1, until shortly before T2) and run (after
 *                 settling in, until shortly before the finish). Nothing in the swim.
 */
function buildIntakeWindows(totalDurationMinutes, triSplit) {
  const lastIntake = totalDurationMinutes - finishBufferMin(totalDurationMinutes)

  if (!triSplit) {
    const first = getFirstIntakeMin(totalDurationMinutes)
    return [{ start: first, end: Math.max(first, lastIntake) }]
  }

  const runStart = triSplit.swim + triSplit.bike
  const windows  = []
  const bike = { start: triSplit.swim + T1_SETTLE_MIN, end: Math.min(runStart - T2_CLEAR_MIN, lastIntake), bike: true }
  if (bike.end >= bike.start) windows.push(bike)
  const run = { start: runStart + RUN_SETTLE_MIN, end: lastIntake }
  if (run.end >= run.start) windows.push(run)
  if (windows.length === 0) {
    const first = Math.min(triSplit.swim + T1_SETTLE_MIN, totalDurationMinutes - 1)
    windows.push({ start: first, end: first })
  }
  return windows
}

/** Spacing used inside a window: regular gels (minGap ≤ 20) may be closer on the bike. */
function windowGap(w, minGap) {
  return w.bike && minGap <= 20 ? Math.min(minGap, BIKE_MIN_GAP) : minGap
}

/** How many slots fit in [start, end] at the window's spacing. */
function windowCapacity(w, minGap) {
  return Math.floor((w.end - w.start) / windowGap(w, minGap)) + 1
}

/**
 * Place n slots across the intake windows, never closer than minGap
 * (BIKE_MIN_GAP for regular gels on the bike; minGap across the bike → run boundary). Windows get slots in proportion
 * to their length; within a window the slots are spread evenly from start to end.
 * Returns sorted, distinct minute values. May return fewer than n if the
 * windows can't hold them at minGap spacing.
 */
function distributeSlots(n, windows, minGap) {
  if (n <= 0 || windows.length === 0) return []

  const totalCap = windows.reduce((s, w) => s + windowCapacity(w, minGap), 0)
  n = Math.min(n, totalCap)

  // Proportional allocation (largest remainder), capped per window.
  const lens   = windows.map(w => Math.max(1, w.end - w.start))
  const sumLen = lens.reduce((a, b) => a + b, 0)
  const raw    = lens.map(l => (n * l) / sumLen)
  const counts = raw.map((r, i) => Math.min(Math.floor(r), windowCapacity(windows[i], minGap)))
  let left = n - counts.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i)
  while (left > 0) {
    let placed = false
    for (const i of order) {
      if (left > 0 && counts[i] < windowCapacity(windows[i], minGap)) { counts[i]++; left--; placed = true }
    }
    if (!placed) break
  }

  const slots = []
  let carry = 0
  for (let i = 0; i < windows.length; i++) {
    const w     = windows[i]
    const gap   = windowGap(w, minGap)
    const prev  = slots.length ? slots[slots.length - 1] : -Infinity
    const start = Math.max(w.start, prev + minGap)
    let k = counts[i] + carry
    carry = 0
    if (k === 0) continue
    if (start > w.end) { carry = k; continue }
    const cap = Math.floor((w.end - start) / gap) + 1
    if (k > cap) { carry = k - cap; k = cap }
    if (k === 1) {
      slots.push(start)
    } else {
      for (let j = 0; j < k; j++) slots.push(Math.round(start + (j * (w.end - start)) / (k - 1)))
    }
  }
  return slots
}

/**
 * Gel slots for one pool of gels (regular or ultra).
 * Quantity = ceil(totalCarbs / avg carbs per gel), capped by what fits.
 */
function buildGelSlots(totalCarbs, gels, windows, minGap) {
  if (gels.length === 0 || totalCarbs <= 0) return []
  const avgCarbs = gels.reduce((sum, g) => sum + g.carbs_per_unit, 0) / gels.length
  return distributeSlots(Math.max(1, Math.ceil(totalCarbs / avgCarbs)), windows, minGap)
}

/**
 * Slots for a mixed ultra gel + regular gel plan.
 *
 * Ultra gels cover ~70% of the carb target, regular gels the rest. All slots
 * are laid out together at regular-gel spacing, then the ultra gels take
 * evenly spaced positions in that sequence (at least ultra min_interval apart)
 * and regular gels fill the slots in between.
 *
 * Returns { ultraSlots, regSlots } — both as arrays of minute values.
 */
function buildMixedGelSlots(totalCarbs, ultraGels, regularGels, windows, timingRules, ultraGelRules) {
  const minGap      = timingRules.during.min_interval_min
  const ultraGap    = ultraGelRules.min_interval_min
  const avgUltra    = ultraGels.reduce((s, g) => s + g.carbs_per_unit, 0) / ultraGels.length
  const avgReg      = regularGels.reduce((s, g) => s + g.carbs_per_unit, 0) / regularGels.length

  const ultraCap    = windows.reduce((s, w) => s + windowCapacity(w, ultraGap), 0)
  const ultraWanted = Math.max(1, Math.min(Math.ceil((totalCarbs * 0.70) / avgUltra), ultraCap))
  const regWanted   = Math.max(0, Math.ceil((totalCarbs - ultraWanted * avgUltra) / avgReg))

  const all = distributeSlots(ultraWanted + regWanted, windows, minGap)

  const ultraSlots = []
  const regSlots   = []
  const n          = all.length
  const ultraCount = Math.min(ultraWanted, n)
  const ultraIdx   = new Set(
    ultraCount <= 1 ? [0] : Array.from({ length: ultraCount }, (_, i) => Math.round((i * (n - 1)) / (ultraCount - 1)))
  )
  for (let i = 0; i < n; i++) {
    const t = all[i]
    const lastUltra = ultraSlots.length ? ultraSlots[ultraSlots.length - 1] : -Infinity
    if (ultraIdx.has(i) && t - lastUltra >= ultraGap) ultraSlots.push(t)
    else regSlots.push(t)
  }

  return { ultraSlots, regSlots }
}

function formatMin(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? `${h}h${m.toString().padStart(2, '0')}` : `${m}min`
}
