import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export function Modal({ title, children, onClose, busy = false, className = '' }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const inlineRef = useRef<HTMLElement | null>(null)
  const nested = useState(() => Boolean(document.querySelector('dialog[open]')))[0]
  const titleId = useId()
  const closeRef = useRef(onClose)
  const busyRef = useRef(busy)
  closeRef.current = onClose
  busyRef.current = busy
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    if (!nested) ref.current?.showModal()
    else inlineRef.current?.focus()
    return () => { previous?.focus() }
  }, [nested])
  useEffect(() => {
    if (!nested) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (!busyRef.current) closeRef.current() } }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [nested])
  if (nested) return <section ref={inlineRef} className="nested-panel" role="region" aria-labelledby={titleId} tabIndex={-1}>
    <div className="modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" aria-label="Cerrar formulario" disabled={busy} onClick={onClose}>×</button></div>
    {children}
  </section>
  return <dialog ref={ref} className={className} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" aria-label="Cerrar formulario" disabled={busy} onClick={onClose}>×</button></div>
    {children}
  </dialog>
}
