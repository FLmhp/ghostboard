import { DIGEST_MAX_SOURCES } from './digest-schema.ts'
import type { Digest, DigestPostRow, DigestSource } from './digest-schema.ts'

export interface ResolvedDigest {
  digest: Digest
  sources: DigestSource[]
}

/**
 * Map the model's opaque refs back to real mutation ids, dropping unknown
 * refs and duplicates while preserving the model's order.
 */
export function mapSourceRefs(
  refs: readonly string[],
  refToMutationId: ReadonlyMap<string, string>,
): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const ref of refs) {
    const id = refToMutationId.get(ref.trim().toLowerCase())
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
    if (ids.length >= DIGEST_MAX_SOURCES) break
  }
  return ids
}

/**
 * Keep only source ids that belong to the exact posts supplied to the model.
 * Duplicate or fabricated ids are dropped, ids are canonicalized to the row's
 * uuid, and titles always come from the row rather than model output.
 */
export function resolveDigestSources(
  digest: Digest,
  rows: readonly DigestPostRow[],
): ResolvedDigest {
  const byId = new Map<string, DigestPostRow>()
  for (const row of rows) byId.set(row.mutation_id.toLowerCase(), row)

  const seen = new Set<string>()
  const ids: string[] = []
  const sources: DigestSource[] = []

  for (const candidate of digest.sourceMutationIds) {
    const row = byId.get(candidate.toLowerCase())
    if (!row) continue
    if (seen.has(row.mutation_id)) continue
    seen.add(row.mutation_id)
    ids.push(row.mutation_id)
    sources.push({ mutationId: row.mutation_id, title: row.title })
    if (ids.length >= DIGEST_MAX_SOURCES) break
  }

  return {
    digest: { ...digest, sourceMutationIds: ids },
    sources,
  }
}
