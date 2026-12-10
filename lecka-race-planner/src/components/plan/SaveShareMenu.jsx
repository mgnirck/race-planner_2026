import React, { useState, useRef, useEffect } from 'react'

// ── SaveShareMenu ─────────────────────────────────────────────────────────────
// One "Save & share" button instead of four (Copy, PDF, Email, Share).
// align: 'left' | 'right' | 'responsive' (left on mobile, right from lg up).
export default function SaveShareMenu({ label, items, buttonClassName, align = 'right' }) {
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
             className={`absolute ${align === 'right' ? 'right-0' : align === 'left' ? 'left-0' : 'left-0 lg:left-auto lg:right-0'} mt-2 w-56 z-30 bg-white rounded-xl shadow-lg border border-gray-100 py-1`}>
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
