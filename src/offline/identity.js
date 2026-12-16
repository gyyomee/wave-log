const key = 'wave-log-offline-identity'
export function cachedIdentity() {
  try {
    const user = JSON.parse(localStorage.getItem(key))
    return typeof user?.id === 'string' ? user : null
  } catch { return null }
}
export function rememberIdentity(user) {
  try {
    if (user) localStorage.setItem(key, JSON.stringify({ id: user.id, user_metadata: { nickname:
      user.user_metadata?.nickname || user.user_metadata?.preferred_username || user.user_metadata?.name } }))
    else localStorage.removeItem(key)
  } catch { /* Storage failure does not change the actual auth session. */ }
}
export const identityKey = key
