import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

import { Nav } from '../src/layout/Nav.tsx'

function renderNav(path: string, onLogout = () => {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Nav onLogout={onLogout} />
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
  expect(names).toEqual(['프로젝트', '프리셋', '토큰'])
  expect(screen.getByRole('link', { name: '프로젝트' }).getAttribute('aria-current')).toBe('page')
})

test('nav lists the six project pages in order', () => {
  renderNav('/p/demo')
  const names = screen.getAllByRole('link').map((a) => a.textContent)
  expect(names).toEqual(['프로젝트', '프리셋', '토큰', '개요', '원본', '설정 · 프로필', '산출물', '템플릿', '저장소 연결'])
  expect(screen.getByRole('link', { name: '개요' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('link', { name: '프로젝트' }).getAttribute('aria-current')).toBeNull()
})

test('nav logout button calls onLogout', async () => {
  const onLogout = vi.fn()
  renderNav('/tokens', onLogout)
  await userEvent.setup().click(screen.getByRole('button', { name: '로그아웃' }))
  expect(onLogout).toHaveBeenCalledOnce()
})
