/**
 * Content for the static fuelling pages: which pages exist, the verified
 * sources, and the wording rules. Numbers never live here — they come from
 * the planner's own engine at build time (see build-fuel-pages.mjs).
 *
 * Claims policy: general guidance for healthy adults, not medical advice.
 * Never say sodium prevents cramps; for long races, drink to thirst.
 */

export const SITE = 'https://plan.getlecka.com'
export const MCP_URL = 'https://lecka-mcp.vercel.app/mcp'
export const STORE_URL = 'https://www.getlecka.com'

// Assumptions behind every page (shown on the page).
export const DEFAULT_INPUTS = {
  weight_kg: 70,
  gender: 'male',
  conditions: 'mild',
  effort: 'race_pace',
  athlete_profile: 'intermediate',
  sweat_profile: 'average',
  caffeine_ok: false,
}

// One page per race type, and one per listed goal time (minutes).
// `prefill` is the planner's ?race= value (src/utils/url-prefill.js).
export const RACES = [
  { id: '5k', slug: '5k', name: '5K', long: '5K run', km: 5, sport: 'run', prefill: '5k',
    times: [20, 25, 30, 35, 40] },
  { id: '10k', slug: '10k', name: '10K', long: '10K run', km: 10, sport: 'run', prefill: '10k',
    times: [40, 45, 50, 55, 60, 70] },
  { id: 'half_marathon', slug: 'half-marathon', name: 'Half marathon', long: 'half marathon', km: 21.1, sport: 'run', prefill: 'half_marathon',
    times: [90, 105, 120, 135, 150] },
  { id: 'marathon', slug: 'marathon', name: 'Marathon', long: 'marathon', km: 42.2, sport: 'run', prefill: 'marathon',
    times: [165, 180, 195, 210, 225, 240, 255, 270, 285, 300, 330] },
  { id: 'ultra_50k', slug: '50k-ultra', name: '50K ultra', long: '50K ultramarathon', km: 50, sport: 'run', prefill: 'ultra_50k',
    times: [240, 300, 360, 420] },
  { id: 'ultra_100k', slug: '100k-ultra', name: '100K ultra', long: '100K ultramarathon', km: 100, sport: 'run', prefill: 'ultra_100k',
    times: [600, 720, 900, 1080] },
  { id: 'cycling', slug: 'cycling', name: 'Cycling', long: 'cycling race or long ride', km: null, sport: 'bike', prefill: 'cycling',
    times: [120, 180, 240, 300, 360] },
  { id: 'triathlon_sprint', slug: 'sprint-triathlon', name: 'Sprint triathlon', long: 'sprint triathlon', km: 25.75, sport: 'tri', prefill: 'triathlon_sprint',
    times: [75, 90] },
  { id: 'triathlon_olympic', slug: 'olympic-triathlon', name: 'Olympic triathlon', long: 'Olympic-distance triathlon', km: 51.5, sport: 'tri', prefill: 'triathlon_olympic',
    times: [120, 150, 180] },
  { id: 'triathlon_70_3', slug: '70-3-triathlon', name: '70.3 triathlon', long: '70.3 (half-distance) triathlon', km: 113, sport: 'tri', prefill: 'triathlon_70_3',
    times: [300, 330, 360, 420] },
  { id: 'triathlon_140_6', slug: 'ironman-triathlon', name: 'Full-distance triathlon', long: 'full-distance (140.6) triathlon', km: 226, sport: 'tri', prefill: 'triathlon_140_6',
    times: [600, 720, 840, 960] },
]

// Typical swim / bike / run share of finish time, so triathlon schedules
// keep gels out of the swim (selectProducts takes the splits).
export const TRI_SPLITS = {
  triathlon_sprint:  { swim: 0.17, bike: 0.50, run: 0.33 },
  triathlon_olympic: { swim: 0.17, bike: 0.50, run: 0.33 },
  triathlon_70_3:    { swim: 0.11, bike: 0.53, run: 0.36 },
  triathlon_140_6:   { swim: 0.11, bike: 0.53, run: 0.36 },
}

// Verified sources (DOI or publisher page checked, December 2026).
export const SOURCES = {
  jeukendrup2014: {
    cite: 'Jeukendrup A. A step towards personalized sports nutrition: carbohydrate intake during exercise. Sports Med. 2014;44 Suppl 1:S25–33.',
    url: 'https://doi.org/10.1007/s40279-014-0148-z',
    used: 'Carbohydrate per hour by event duration; multiple transportable carbohydrates above ~60 g/h.',
  },
  thomas2016: {
    cite: 'Thomas DT, Erdman KA, Burke LM. Nutrition and Athletic Performance (joint position of the Academy of Nutrition and Dietetics, Dietitians of Canada and ACSM). Med Sci Sports Exerc. 2016;48(3):543–568.',
    url: 'https://doi.org/10.1249/MSS.0000000000000852',
    used: 'General carbohydrate and fluid guidance during endurance exercise.',
  },
  burke2019: {
    cite: 'Burke LM, et al. International Association of Athletics Federations Consensus Statement 2019: Nutrition for Athletics. Int J Sport Nutr Exerc Metab. 2019;29(2):73–84.',
    url: 'https://doi.org/10.1123/ijsnem.2019-0065',
    used: 'Within-event carbohydrate and fluid strategies for distance running.',
  },
  carter2004: {
    cite: 'Carter JM, Jeukendrup AE, Jones DA. The effect of carbohydrate mouth rinse on 1-h cycle time trial performance. Med Sci Sports Exerc. 2004;36(12):2107–2111.',
    url: 'https://doi.org/10.1249/01.mss.0000147585.65709.6f',
    used: 'Why races under about an hour need little or no carbohydrate during the event.',
  },
  sawka2007: {
    cite: 'Sawka MN, et al. American College of Sports Medicine position stand. Exercise and fluid replacement. Med Sci Sports Exerc. 2007;39(2):377–390.',
    url: 'https://doi.org/10.1249/mss.0b013e31802ca597',
    used: 'Individual variation in sweat rate; fluid replacement planning.',
  },
  hewbutler2015: {
    cite: 'Hew-Butler T, et al. Statement of the 3rd International Exercise-Associated Hyponatremia Consensus Development Conference, Carlsbad, California, 2015. Br J Sports Med. 2015;49(22):1432–1446.',
    url: 'https://doi.org/10.1136/bjsports-2015-095004',
    used: 'Drinking to thirst; overdrinking as the main cause of low blood sodium.',
  },
  baker2017: {
    cite: 'Baker LB. Sweating rate and sweat sodium concentration in athletes: a review of methodology and intra/interindividual variability. Sports Med. 2017;47(Suppl 1):111–128.',
    url: 'https://doi.org/10.1007/s40279-017-0691-5',
    used: 'Range of sweat sodium concentrations behind the light / average / salty settings.',
  },
  barnes2019: {
    cite: 'Barnes KA, et al. Normative data for sweating rate, sweat sodium concentration, and sweat sodium loss in athletes: an update and analysis by sport. J Sports Sci. 2019;37(20):2356–2366.',
    url: 'https://doi.org/10.1080/02640414.2019.1633159',
    used: 'Typical sweat rates and sodium losses in endurance athletes.',
  },
  hoffman2015: {
    cite: 'Hoffman MD, Stuempfle KJ. Sodium supplementation and exercise-associated hyponatremia during prolonged exercise. Med Sci Sports Exerc. 2015;47(9):1781–1787.',
    url: 'https://doi.org/10.1249/MSS.0000000000000599',
    used: 'Sodium supplements did little to prevent low blood sodium; avoiding overdrinking did.',
  },
  schwellnus2011: {
    cite: 'Schwellnus MP, Drew N, Collins M. Increased running speed and previous cramps rather than dehydration or serum sodium changes predict exercise-associated muscle cramping: a prospective cohort study in 210 Ironman triathletes. Br J Sports Med. 2011;45(8):650–656.',
    url: 'https://doi.org/10.1136/bjsm.2010.078535',
    used: 'Why the plan does not claim that sodium prevents cramps.',
  },
  mccubbin2018: {
    cite: 'McCubbin AJ, Costa RJS. Impact of sodium ingestion during exercise on endurance performance: a systematic review. Int J Sports Sci. 2018;8(3):97–107.',
    url: 'https://research.monash.edu/en/publications/impact-of-sodium-ingestion-during-exercise-on-endurance-performan/',
    used: 'Limited evidence that sodium during exercise improves performance.',
  },
  delcoso2016: {
    cite: 'Del Coso J, et al. Effects of oral salt supplementation on physical performance during a half-ironman: a randomized controlled trial. Scand J Med Sci Sports. 2016;26(2):156–164.',
    url: 'https://doi.org/10.1111/sms.12427',
    used: 'Salt intake in a long triathlon: smaller body-mass loss and higher serum sodium.',
  },
}

export const DISCLAIMER = 'General guidance for healthy adults, not medical advice. Needs vary with your body, training and the day: test any fuelling plan in training before race day, and talk to a doctor or registered sports dietitian if you have a medical condition, are pregnant, or have had stomach problems or low blood sodium in a race.'

// Educational Knowledge Hub articles on getlecka.com, linked from the fuel
// pages by topic (internal links help Google find and index them).
const HUB = `${STORE_URL}/blogs/knowledge-hub`
export const BLOG = {
  trail50k:        { title: 'How to fuel for a 50K trail race: nutrition plan by terrain and elevation', url: `${HUB}/how-to-fuel-for-a-50k-trail-race-complete-nutrition-plan-by-terrain-elevation` },
  elevation:       { title: 'Elevation gain and nutrition needs', url: `${HUB}/how-elevation-gain-changes-nutrition-needs` },
  temperature:     { title: 'How race temperature influences nutrition needs', url: `${HUB}/how-race-temperature-influences-nutrition-needs` },
  sweatRate:       { title: 'Understanding sweat rate in runners', url: `${HUB}/understanding-sweat-rate-in-runners-why-it-matters-and-how-to-optimize-hydration` },
  carbTolerance:   { title: 'Understanding carbohydrate tolerance in runners', url: `${HUB}/understanding-carbohydrate-tolerance-in-runners-a-key-to-endurance-performance` },
  glucoseFructose: { title: 'Glucose to fructose ratio for endurance athletes: 2:1 vs 1:0.8', url: `${HUB}/why-the-glucose-fructose-ratio-matters-for-endurance-athletes-2` },
}

/** Which articles to suggest for a race (most specific first). */
export function blogKeysFor(raceId, carbPerHour = null) {
  const keys = []
  if (raceId === 'ultra_50k') keys.push('trail50k')
  if (raceId === 'ultra_50k' || raceId === 'ultra_100k' || raceId === 'cycling') keys.push('elevation')
  if (carbPerHour === null || carbPerHour > 0) keys.push('carbTolerance')
  if (carbPerHour === null || carbPerHour > 60) keys.push('glucoseFructose')
  keys.push('temperature', 'sweatRate')
  return keys
}
