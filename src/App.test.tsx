import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { App } from './App'
describe('Lesson 1 replacement browser shell',()=>{
 it('starts on the arrival beat before the spoken greeting',()=>{
  const markup=renderToStaticMarkup(<App/>)
  expect(markup).toContain('<main')
  expect(markup).toContain('data-view="arrival"')
  expect(markup).toContain('Continue')
  expect(markup).not.toContain('Choose the greeting')
  expect(markup).not.toContain('Привіт')
 })
})
