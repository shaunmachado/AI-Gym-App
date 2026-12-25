import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProtectedRoute } from '../components/ProtectedRoute'
import MealEditorPage from '../pages/nutrition/MealEditorPage'
import { api } from '../services/api'
import { useAuth } from './auth-context'
import { AuthProvider } from './AuthProvider'

const user = { id: 4, email: 'lifter@example.com', created_at: '2026-12-01T10:00:00Z', profile: {}, goals: [] }
const someoneElse = { ...user, id: 9, email: 'other@example.com' }
/** Where the meal editor keeps the unsaved new meal of user 4 (editorDraft.ts). */
const DRAFT = 'nutrition-draft:4:meal:new'
/** A draft as an editor keeps it. */
const kept = (name: string) => JSON.stringify({ v: 1, base: null, form: JSON.stringify({ name, rows: [] }) })

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const tokens = () => json(200, { access_token: 'fresh', token_type: 'bearer', expires_in: 900 })
const refused = () => json(401, { detail: 'Refresh token expired' })

/** The API as the app sees it: what it answers when the session is renewed, read and signed out of. */
function serve(answers: {
  refresh: () => Response | Promise<Response>
  me?: () => Response
  login?: () => Response
  logout?: () => Response | Promise<Response>
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.endsWith('/auth/refresh')) return answers.refresh()
    if (url.endsWith('/auth/login') && answers.login) return answers.login()
    if (url.endsWith('/users/me')) return (answers.me ?? (() => json(200, user)))()
    if (url.endsWith('/auth/logout')) return (answers.logout ?? (() => new Response(null, { status: 204 })))()
    throw new Error(`Unexpected request: ${url}`)
  })
}

function Shell() {
  const { logout } = useAuth()
  return (
    <>
      <button onClick={logout}>Log out</button>
      <Outlet />
    </>
  )
}

function SignIn() {
  const { user: signedIn, login } = useAuth()
  return (
    <>
      <h1>Sign in</h1>
      <button onClick={() => void login('other@example.com', 'not a real password')}>Sign in</button>
      {signedIn && <p>Signed in as {signedIn.email}</p>}
    </>
  )
}

/** The app around the new-meal editor: the provider, the sign-in screen and a Log out button. */
function renderApp() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/nutrition/meals/new']}>
        <Routes>
          <Route path="/login" element={<SignIn />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<Shell />}>
              <Route path="/nutrition/meals/new" element={<MealEditorPage />} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

const draftKeys = () => Object.keys(sessionStorage).filter((key) => key.startsWith('nutrition-draft:'))

afterEach(() => localStorage.clear())

describe('Unsaved editor drafts and the session', () => {
  it('keeps the draft of the signed-in user across a reload of the page', async () => {
    serve({ refresh: tokens })
    const first = renderApp()
    await userEvent.type(await screen.findByLabelText('Name'), 'Snack')
    expect(draftKeys()).toEqual([DRAFT])
    first.unmount()

    renderApp()
    expect(await screen.findByLabelText('Name')).toHaveValue('Snack')
    expect(screen.getByRole('status')).toHaveTextContent('This is the meal you had not saved yet.')
    expect(draftKeys()).toEqual([DRAFT])
  })

  it('drops every editor draft when the user signs out, and nothing else', async () => {
    const fetchMock = serve({ refresh: tokens })
    // The draft of another editor goes too.
    sessionStorage.setItem('nutrition-draft:4:recipe:3', kept('Oats'))
    sessionStorage.setItem('something-else', 'stays')
    localStorage.setItem('something-kept-longer', 'stays')
    renderApp()
    await userEvent.type(await screen.findByLabelText('Name'), 'Snack')
    expect(draftKeys().sort()).toEqual([DRAFT, 'nutrition-draft:4:recipe:3'])

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true)
    // The editor that was open went with the user, and did not keep its form once more on the way out.
    expect(draftKeys()).toEqual([])
    expect(sessionStorage.getItem('something-else')).toBe('stays')
    expect(localStorage.getItem('something-kept-longer')).toBe('stays')
  })

  it('drops them also when the server cannot be told about the sign-out', async () => {
    serve({ refresh: tokens, logout: () => Promise.reject(new TypeError('Failed to fetch')) })
    renderApp()
    await userEvent.type(await screen.findByLabelText('Name'), 'Snack')
    expect(draftKeys()).toEqual([DRAFT])

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(draftKeys()).toEqual([])
  })

  it('drops what the editor keeps while the sign-out request is still on its way', async () => {
    // The server answers the sign-out when the test says so.
    let answer!: (response: Response) => void
    const fetchMock = serve({ refresh: tokens, logout: () => new Promise<Response>((resolve) => (answer = resolve)) })
    renderApp()
    const name = await screen.findByLabelText('Name')
    await userEvent.type(name, 'Snack')
    expect(draftKeys()).toEqual([DRAFT])

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true)
    // Until the answer comes the editor is still on screen, and it keeps every keystroke as it always does.
    await userEvent.type(name, 's')
    expect(name).toHaveValue('Snacks')
    expect(sessionStorage.getItem(DRAFT)).toContain('Snacks')

    await act(async () => answer(new Response(null, { status: 204 })))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    // The drafts are dropped after the answer, so the one that was kept on the way is gone as well.
    expect(draftKeys()).toEqual([])
  })

  it('drops them when the session turns out to be over as the page loads', async () => {
    serve({ refresh: refused })
    sessionStorage.setItem(DRAFT, kept('Snack'))
    sessionStorage.setItem('something-else', 'stays')
    renderApp()

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(draftKeys()).toEqual([])
    expect(sessionStorage.getItem('something-else')).toBe('stays')
  })

  it('keeps them when the session could not be renewed for a reason that does not end it', async () => {
    // The server cannot be reached, or it is restarting: the user is asked to sign in, and the session may still be good.
    const answers = [() => Promise.reject(new TypeError('Failed to fetch')), () => json(503, { detail: 'Service unavailable' })]
    for (const refresh of answers) {
      vi.restoreAllMocks()
      serve({ refresh })
      sessionStorage.setItem(DRAFT, kept('Snack'))
      const app = renderApp()
      expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
      expect(draftKeys()).toEqual([DRAFT])
      app.unmount()
    }

    // The next reload finds the session again, and the draft with it.
    vi.restoreAllMocks()
    serve({ refresh: tokens })
    renderApp()
    expect(await screen.findByLabelText('Name')).toHaveValue('Snack')
  })

  it('drops what someone else left in the tab once another user signs in', async () => {
    // The server was not reached as the page loaded, so the drafts stayed. Now somebody else signs in.
    serve({ refresh: () => json(503, { detail: 'Service unavailable' }), login: tokens, me: () => json(200, someoneElse) })
    sessionStorage.setItem(DRAFT, kept('Snack'))
    sessionStorage.setItem('nutrition-draft:4:recipe:3', kept('Oats'))
    // What the user who signs in left here earlier is theirs to come back to.
    sessionStorage.setItem('nutrition-draft:9:recipe:new', kept('Soup'))
    sessionStorage.setItem('something-else', 'stays')
    renderApp()

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Signed in as other@example.com')).toBeInTheDocument()
    expect(draftKeys()).toEqual(['nutrition-draft:9:recipe:new'])
    expect(sessionStorage.getItem('something-else')).toBe('stays')
  })

  it('drops what someone else left in the tab when a reload finds another user signed in', async () => {
    // Somebody else signed in in another tab of this browser: the session this tab had is theirs now.
    serve({ refresh: tokens, me: () => json(200, someoneElse) })
    sessionStorage.setItem(DRAFT, kept('Snack'))
    sessionStorage.setItem('nutrition-draft:9:recipe:new', kept('Soup'))
    renderApp()

    expect(await screen.findByLabelText('Name')).toHaveValue('')
    expect(draftKeys()).toEqual(['nutrition-draft:9:recipe:new'])
  })

  it('drops them when the server stops renewing the session while the app is open', async () => {
    let over = false
    serve({ refresh: () => (over ? refused() : tokens()), me: () => (over ? json(401, { detail: 'Not authenticated' }) : json(200, user)) })
    renderApp()
    await userEvent.type(await screen.findByLabelText('Name'), 'Snack')
    expect(draftKeys()).toEqual([DRAFT])

    // The session ran out, or was signed out somewhere else: the next request finds out.
    over = true
    await act(async () => {
      await api.me().catch(() => undefined)
    })
    expect(draftKeys()).toEqual([])
  })

  it('stops listening for the end of the session once it is off the page', async () => {
    serve({ refresh: tokens })
    const app = renderApp()
    await screen.findByLabelText('Name')
    app.unmount()

    vi.restoreAllMocks()
    serve({ refresh: refused, me: () => json(401, { detail: 'Not authenticated' }) })
    sessionStorage.setItem(DRAFT, kept('Snack'))
    await api.me().catch(() => undefined)
    expect(draftKeys()).toEqual([DRAFT])
  })
})
