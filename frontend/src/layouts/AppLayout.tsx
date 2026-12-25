import { Apple, Bot, Dumbbell, House, LineChart, ListChecks, LogOut } from 'lucide-react'
import { NavLink, Outlet } from 'react-router'
import { ActiveWorkoutBanner } from '../components/workout/ActiveWorkoutBanner'
import { useAuth } from '../stores/auth-context'

const TABS = [
  { to: '/', label: 'Home', icon: House },
  { to: '/workout', label: 'Workout', icon: Dumbbell },
  { to: '/programs', label: 'Programs', icon: ListChecks },
  { to: '/progress', label: 'Progress', icon: LineChart },
  { to: '/nutrition', label: 'Food', icon: Apple },
  { to: '/coach', label: 'AI Coach', icon: Bot },
]

export function AppLayout() {
  const { logout } = useAuth()
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-center justify-between px-5 pt-5 pb-2">
        <span className="text-lg font-bold tracking-tight">
          AI <span className="text-accent">Gym</span>
        </span>
        <button
          onClick={logout}
          className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-neutral-100"
        >
          <LogOut size={16} aria-hidden /> Log out
        </button>
      </header>

      <main className="flex-1 space-y-4 px-5 pt-2 pb-28">
        <ActiveWorkoutBanner />
        <Outlet />
      </main>

      {/* Bottom tab bar: thumb-reachable for one-handed use in the gym. */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-6">
          {TABS.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-tight whitespace-nowrap ${
                    isActive ? 'text-accent' : 'text-muted hover:text-neutral-200'
                  }`
                }
              >
                <Icon size={21} aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
