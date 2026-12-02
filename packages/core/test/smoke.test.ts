import { CORE_VERSION } from '@mintage/core'
test('core loads', () => {
  expect(CORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
})
