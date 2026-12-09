// Entry for the server-side bundle the static page generator imports.
// Built by Vite (scripts/build-fuel-pages.mjs) so JSON imports and
// import.meta.env behave exactly as in the planner's own build.
export { calculateTargets } from '../../src/engine/nutrition-engine.js'
export { selectProducts } from '../../src/engine/product-selector.js'
export { default as products } from '../../src/config/products.json'
export { default as regions } from '../../src/config/regions.json'
