// Colour + label for "what the plan provides" vs. the target.

export function nutritionStatusClass(provided, target) {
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

export function nutritionStatusLabel(provided, target, t) {
  if (!target) return ''
  const r = provided / target
  if (r >= 0.9 && r <= 1.1) return t('nutrition.status.onTarget')
  if (r > 1.3)               return t('nutrition.status.over')
  if (r > 1.1)               return t('nutrition.status.slightlyOver')
  if (r >= 0.75)             return t('nutrition.status.slightlyUnder')
  return t('nutrition.status.under')
}
