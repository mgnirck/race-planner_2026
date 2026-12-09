/**
 * cart-tracking.js — attribution for planner cart links (client + server).
 *
 * Adds to a Shopify cart permalink:
 *   utm_source / utm_medium / utm_campaign — for Shopify's marketing reports
 *   attributes[plan_id]       — carried onto the order as a cart attribute
 *   attributes[lecka_planner] — which surface the link came from
 *
 * Cart attributes are the reliable part: Shopify copies them onto the order
 * ("Additional details" in admin, `customAttributes` / `note_attributes` in
 * the API), so each order can be joined to plans.id. UTMs on a cart permalink
 * are best-effort, as the visit goes straight to checkout.
 *
 * Pure function, no imports: used by the results pages and api/send-plan.js.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * @param {string} url
 * @param {{ source?: string, medium?: string, planId?: string|null }} [opts]
 *   source — utm_source, e.g. 'lecka_planner' or 'shopify_embed'
 *   medium — surface: 'planner' (results page) or 'email' (plan email)
 * @returns {string}
 */
export function appendCartTracking(url, { source = 'lecka_planner', medium = 'planner', planId = null } = {}) {
  if (!url) return url
  try {
    const u = new URL(url)
    if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', source)
    u.searchParams.set('utm_medium', medium)
    u.searchParams.set('utm_campaign', 'race_plan')
    // Attributes only mean something on a cart permalink, not a store homepage
    if (u.pathname.startsWith('/cart/')) {
      u.searchParams.set('attributes[lecka_planner]', medium)
      if (planId && UUID_RE.test(planId)) u.searchParams.set('attributes[plan_id]', planId)
    }
    return u.toString()
  } catch {
    return url
  }
}

/**
 * Log a cart-button click to our own DB, so clicks can be joined to plans
 * (click-through) and to Shopify orders via attributes[plan_id] (conversion).
 * Fire-and-forget; keepalive lets it finish while the store opens.
 *
 * @param {{ planId?: string|null, region?: string, placement: string, mode: 'pro'|'simple' }} click
 */
export function logCartClick({ planId = null, region = null, placement, mode }) {
  try {
    fetch('/api/record-plan', {
      method:    'POST',
      headers:   { 'Content-Type': 'application/json' },
      keepalive: true,
      body:      JSON.stringify({ event: 'cart_click', plan_id: planId, region, placement, mode }),
    }).catch(() => {})
  } catch {}
}
