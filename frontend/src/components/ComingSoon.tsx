import type { LucideIcon } from 'lucide-react'
import { Card } from './ui'

/** Describes a screen whose features arrive in a later roadmap phase. */
export function ComingSoon({ icon: Icon, title, phase, items }: {
  icon: LucideIcon
  title: string
  phase: string
  items: string[]
}) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <Card>
        <div className="mb-3 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-accent/15 text-accent">
            <Icon size={20} aria-hidden />
          </span>
          <p className="text-sm text-muted">Arrives in {phase}</p>
        </div>
        <ul className="list-inside list-disc space-y-1 text-sm text-neutral-300">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
