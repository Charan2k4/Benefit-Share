/** Unfinished forms: kept for this window, never sent on their own, gone after sending or logging out. */
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useDraft } from '@/hooks/useDraft'
import { drafts } from '@/utils/drafts'

const form = (name = 'help-new') => renderHook(() => useDraft(name, () => ({ amount: '', message: '' })))

it('puts back what was typed after a reload, and says so', () => {
  const first = form()
  expect(first.result.current.restored).toBe(false)
  act(() => first.result.current.update({ amount: '4000' }))
  first.unmount()
  const again = form()
  expect(again.result.current).toMatchObject({ restored: true, value: { amount: '4000', message: '' } })
  expect(form('approve-1').result.current.restored).toBe(false)
  expect(localStorage.length).toBe(1) // only the language: nothing typed outlives the window
})

it('forgets it after sending and after logging out', () => {
  const sent = form()
  act(() => sent.result.current.update({ message: 'My son needs medicine.' }))
  act(() => sent.result.current.clear())
  expect(form().result.current.restored).toBe(false)
  act(() => sent.result.current.update({ message: 'again' }))
  drafts.clearAll()
  expect(form().result.current.restored).toBe(false)
})
