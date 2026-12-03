import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { end, tryBegin, type SubmitGate } from '../../src/features/posts/submit-gate'

type Operation = { type: 'begin' | 'end'; boardId: string }

const operationArbitrary: fc.Arbitrary<Operation> = fc.record({
  type: fc.constantFrom<'begin' | 'end'>('begin', 'end'),
  boardId: fc.constantFrom('board-a', 'board-b', 'board-c'),
})

// Feature: ghostboard-shell, Property 12: The submit gate admits at most one in-flight submission per board
// Validates: Requirements 4.16
describe('Property 12: submit gate admits at most one in-flight submission per board', () => {
  it('matches a set model for every interleaving', () => {
    fc.assert(
      fc.property(fc.array(operationArbitrary, { maxLength: 40 }), (operations) => {
        let gate: SubmitGate = {}
        const inFlight = new Set<string>()

        for (const operation of operations) {
          if (operation.type === 'begin') {
            const result = tryBegin(gate, operation.boardId)
            expect(result.began).toBe(!inFlight.has(operation.boardId))
            gate = result.gate
            if (result.began) {
              inFlight.add(operation.boardId)
            }
          } else {
            gate = end(gate, operation.boardId)
            inFlight.delete(operation.boardId)
          }

          for (const boardId of ['board-a', 'board-b', 'board-c']) {
            expect(gate[boardId] === true).toBe(inFlight.has(boardId))
          }
        }
      }),
      { numRuns: 100 },
    )
  })
})
