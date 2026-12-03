/** Detect credentials that must never be passed through Vite's public environment. */
export function isPrivilegedSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) {
    return true
  }
  const parts = key.split('.')
  if (parts.length !== 3 || !parts[1]) {
    return false
  }
  try {
    const decoded: unknown = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')))
    return typeof decoded === 'object' && decoded !== null
      && 'role' in decoded && decoded.role === 'service_role'
  } catch {
    return false
  }
}
