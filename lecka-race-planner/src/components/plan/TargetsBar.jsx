import React from 'react'

// ── TargetsBar ────────────────────────────────────────────────────────────────
// One compact row: hourly target per nutrient, and underneath what the plan
// actually provides (coloured by how close it is to the target).
export default function TargetsBar({ tiles }) {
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
