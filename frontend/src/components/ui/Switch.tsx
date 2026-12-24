/** A yes/no choice that is saved as soon as it is tapped. */
export function Switch({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-12 items-center gap-3 py-1 font-medium">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-brand-700" />
      <span>
        {label}
        {hint && <span className="block text-sm font-normal text-muted">{hint}</span>}
      </span>
    </label>
  )
}
