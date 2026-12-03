/** Set of boardIds with a submission in flight. */
export type SubmitGate = Readonly<Record<string, true>>

export function tryBegin(
  gate: SubmitGate,
  boardId: string,
): { gate: SubmitGate; began: boolean } {
  if (gate[boardId] === true) {
    return { gate, began: false }
  }
  return { gate: { ...gate, [boardId]: true }, began: true }
}

export function end(gate: SubmitGate, boardId: string): SubmitGate {
  if (gate[boardId] !== true) {
    return gate
  }
  const next: Record<string, true> = { ...gate }
  delete next[boardId]
  return next
}
