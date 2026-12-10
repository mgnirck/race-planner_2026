import React, { useState } from 'react'

// A closed-by-default section on the plan page: a title, one line saying
// what's inside, and the content once opened. Replaces the old tab bars, so
// desktop and mobile share one scrolling page in the same order.
export default function PlanSection({ title, hint, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border border-gray-100 rounded-2xl bg-white">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left min-h-[56px]"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-[#1B1B1B]">{title}</span>
          {hint && <span className="block text-xs text-gray-400 mt-0.5">{hint}</span>}
        </span>
        <svg className={`w-4 h-4 flex-shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
             viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </button>
      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-gray-100">
          {children}
        </div>
      )}
    </section>
  )
}
