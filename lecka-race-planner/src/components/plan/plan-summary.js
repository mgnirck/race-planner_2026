// One plain sentence a first-timer can act on, e.g.
// "1 bar before the start · 5 gels during the race, one every ~60 min · drink 672 ml per hour"
function summaryKind(product) {
  const type = product?.type
  if (type === 'gel' || type === 'ultra_gel' || type === 'variety_pack') return 'gel'
  if (type === 'bar' || type === 'bar_variety_pack') return 'bar'
  return 'item'
}

export function buildPlanSummary(timeline, fluidPerHour, t) {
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
