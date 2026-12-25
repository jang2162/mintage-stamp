import { Writable } from 'node:stream'
import { createLogger } from '@sillplate/telemetry'
import { expect, it } from 'vitest'
import { log, useLogger } from '../src/log.ts'

it('writes errors in any field as message and stack', () => {
  const lines: string[] = []
  const stream = new Writable({ write: (chunk, _, done) => (lines.push(String(chunk)), done()) })
  useLogger(createLogger({ level: 'info', format: 'json', name: 't' }, stream))
  log.info('hello')
  log.error('direct', new Error('one'))
  log.error('nested', { cause: new Error('two'), recordError: new Error('three') })
  const [info, direct, nested] = lines.map((l) => JSON.parse(l))
  expect(info).toMatchObject({ level: 30, msg: 'hello' })
  expect(direct).toMatchObject({ level: 50, msg: 'direct', err: { message: 'one' } })
  expect(nested).toMatchObject({ msg: 'nested', cause: { message: 'two' }, recordError: { message: 'three' } })
})
