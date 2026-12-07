// Called only after the server explicitly confirms account deletion.
export async function clearDeletedAccount(auth,onCleared,redirect) {
  const {error}=await auth.signOut({scope:'local'})
  if(error) {
    const current=await auth.getSession()
    if(current.error || current.data?.session)throw error
  }
  onCleared()
  redirect()
}
