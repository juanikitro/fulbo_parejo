/** Placeholder rows shaped like the roster and history cards. Decorative rows are hidden; the label stays for screen readers. */
export function SkeletonRows({ label, rows = 5, panel = false }: { label: string; rows?: number; panel?: boolean }) {
  return <section className={panel ? 'panel skeleton-block' : 'skeleton-block'} role="status" aria-live="polite" aria-busy="true">
    <span className="sr-only">{label}</span>
    <div className="skeleton-list" aria-hidden="true">{Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index}><i /><b /><em /></div>)}</div>
  </section>
}
