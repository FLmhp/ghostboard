import { describe, expect, it } from 'vitest'

import { end, tryBegin, type SubmitGate } from '../../src/features/posts/submit-gate'

const emptyGate: SubmitGate = {}

describe('submit gate', () => {
  it('admits the first begin and rejects a second before end', () => {
    const first = tryBegin(emptyGate, 'b1')
    expect(first.began).toBe(true)

    const second = tryBegin(first.gate, 'b1')
    expect(second.began).toBe(false)
    expect(second.gate).toBe(first.gate)
  })

  it('admits again after end', () => {
    const first = tryBegin(emptyGate, 'b1')
    const released = end(first.gate, 'b1')

    expect(tryBegin(released, 'b1').began).toBe(true)
  })

  it('keeps gates for different board ids independent', () => {
    const first = tryBegin(emptyGate, 'b1')
    const second = tryBegin(first.gate, 'b2')

    expect(second.began).toBe(true)
    expect(tryBegin(second.gate, 'b1').began).toBe(false)
  })

  it('treats end on an absent board id as a no-op', () => {
    const gate = tryBegin(emptyGate, 'b1').gate

    expect(end(gate, 'other')).toBe(gate)
    expect(end(emptyGate, 'b1')).toBe(emptyGate)
  })
})
