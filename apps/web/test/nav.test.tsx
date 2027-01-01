import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

import { Nav } from '../src/layout/Nav.tsx'

function renderNav(path: string, onLogout = () => {}, onChangePassword = () => {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Nav account={{ username: 'mina', onLogout, onChangePassword }} />
    </MemoryRouter>,
  )
}

test('nav marks current page', () => {
  renderNav('/p/tote-notes/config')
  const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page')
  expect(current.map((a) => a.textContent)).toEqual(['설정 · 프로필'])
  expect(screen.getByRole('link', { name: '개요' }).getAttribute('href')).toBe('/p/tote-notes')
  expect(screen.getByText('tote-notes')).toBeTruthy()
})

test('nav shows only global links outside a project', () => {
  renderNav('/')
  const names = screen.getAllByRole('link').map((a) => a.textContent)
  expect(names).toEqual(['프로젝트', '프리셋', '토큰', '계정 보안'])
  expect(screen.getByRole('link', { name: '프로젝트' }).getAttribute('aria-current')).toBe('page')
})

test('nav lists the six project pages in order', () => {
  renderNav('/p/demo')
  const names = screen.getAllByRole('link').map((a) => a.textContent)
  expect(names).toEqual(['프로젝트', '프리셋', '토큰', '계정 보안', '개요', '원본', '설정 · 프로필', '산출물', '템플릿', '저장소 연결'])
  expect(screen.getByRole('link', { name: '개요' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('link', { name: '프로젝트' }).getAttribute('aria-current')).toBeNull()
})

test('nav logout button calls onLogout', async () => {
  const onLogout = vi.fn()
  renderNav('/tokens', onLogout)
  await userEvent.setup().click(screen.getByRole('button', { name: '로그아웃' }))
  expect(onLogout).toHaveBeenCalledOnce()
})

test('nav says who is signed in and opens the password dialog', async () => {
  const onChangePassword = vi.fn()
  renderNav('/tokens', () => {}, onChangePassword)
  expect(screen.getByText('mina')).toBeTruthy()
  await userEvent.setup().click(screen.getByRole('button', { name: '비밀번호 변경' }))
  expect(onChangePassword).toHaveBeenCalledOnce()
})
