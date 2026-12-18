import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthState } from '../stores/auth-context'
import { LoginPage } from './AuthPages'

function renderLogin(overrides: Partial<AuthState> = {}) {
  const auth: AuthState = {
    user: null,
    loading: false,
    login: vi.fn().mockResolvedValue(undefined),
    register: vi.fn(),
    logout: vi.fn(),
    reloadUser: vi.fn(),
    ...overrides,
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  return auth
}

describe('LoginPage', () => {
  it('submits the email and password', async () => {
    const auth = renderLogin()
    await userEvent.type(screen.getByLabelText('Email'), 'lifter@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'Sup3rSecret!')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(auth.login).toHaveBeenCalledWith('lifter@example.com', 'Sup3rSecret!')
  })

  it('shows the error message when login fails', async () => {
    renderLogin({ login: vi.fn().mockRejectedValue(new Error('network down')) })
    await userEvent.type(screen.getByLabelText('Email'), 'lifter@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server')
  })
})
