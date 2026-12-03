import type { ProjectSummary } from '@mintage/core/light'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Projects } from '../src/pages/Projects.tsx'
import { fakeApi, renderRoute } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const summary = (name: string, configVersion: number, outputs: ProjectSummary['outputs']): ProjectSummary => ({
  name,
  configVersion,
  outputs,
  sourceSlots: 4,
  updatedAt: '2026-12-01T10:00:00.000Z',
})

const LIST = [
  summary('tote-notes', 12, { done: 24, pending: 0, failed: 0 }),
  summary('keyring-notes', 5, { done: 15, pending: 3, failed: 0 }),
  summary('wirebound', 3, { done: 8, pending: 0, failed: 1 }),
]

test('projects list renders status counts', async () => {
  fakeApi({ 'GET /projects': LIST })
  renderRoute('/', '/', <Projects />)

  const keyring = await screen.findByRole('link', { name: /keyring-notes/ })
  expect(keyring.getAttribute('href')).toBe('/p/keyring-notes')
  expect(within(keyring).getByText('생성 중 3')).toBeTruthy()
  expect(within(keyring).getByText('산출물 15 / 18')).toBeTruthy()
  expect(within(keyring).getByText('설정 v5')).toBeTruthy()
  expect(within(screen.getByRole('link', { name: /tote-notes/ })).getByText('모두 최신')).toBeTruthy()
  expect(within(screen.getByRole('link', { name: /wirebound/ })).getByText('실패 1')).toBeTruthy()
})

test('projects search filters cards', async () => {
  fakeApi({ 'GET /projects': LIST })
  renderRoute('/', '/', <Projects />)
  await screen.findByRole('link', { name: /tote-notes/ })
  await userEvent.setup().type(screen.getByRole('searchbox', { name: '프로젝트 검색' }), 'wire')
  expect(screen.queryByRole('link', { name: /tote-notes/ })).toBeNull()
  expect(screen.getByRole('link', { name: /wirebound/ })).toBeTruthy()
})

test('create project validates name', async () => {
  const api = fakeApi({ 'GET /projects': LIST, 'PUT /projects/new-app': { slug: 'new-app' } })
  const user = userEvent.setup()
  renderRoute('/', '/', <Projects />, { '/p/:p': '개요 화면' })
  await screen.findByRole('link', { name: /tote-notes/ })

  await user.click(screen.getByRole('button', { name: '새 프로젝트' }))
  const dialog = screen.getByRole('dialog', { name: '새 프로젝트' })
  const name = within(dialog).getByLabelText('프로젝트 이름')
  await user.type(name, 'Bad Name')
  await user.click(within(dialog).getByRole('button', { name: '만들기' }))
  expect(within(dialog).getByRole('alert').textContent).toContain('영문 소문자')
  expect(api.find('PUT', '/projects/Bad Name')).toHaveLength(0)
  expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)

  await user.clear(name)
  await user.type(name, 'tote-notes')
  await user.click(within(dialog).getByRole('button', { name: '만들기' }))
  expect(within(dialog).getByRole('alert').textContent).toContain('이미 있는')
  expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)

  await user.clear(name)
  await user.type(name, 'new-app')
  await user.click(within(dialog).getByRole('button', { name: '만들기' }))
  expect(await screen.findByText('개요 화면')).toBeTruthy()
  const [put] = api.find('PUT', '/projects/new-app')
  expect(new Headers(put.init.headers).get('X-Mintage-Client')).toBe('web')
})

test('create project dialog closes on Escape', async () => {
  fakeApi({ 'GET /projects': LIST })
  const user = userEvent.setup()
  renderRoute('/', '/', <Projects />)
  await screen.findByRole('link', { name: /tote-notes/ })
  await user.click(screen.getByRole('button', { name: '새 프로젝트' }))
  expect(document.activeElement).toBe(screen.getByLabelText('프로젝트 이름'))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
})
