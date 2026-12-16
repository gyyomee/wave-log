export function retryMetadata(row, error, now = Date.now(), random = Math.random) {
  const code = error?.code ?? 'NETWORK'
  const attempts = row.attempts + 1
  const auth = ['AUTH_CHANGED','UNAUTHENTICATED','42501','bad_jwt','session_not_found','refresh_token_not_found','PGRST301'].includes(code)
  const blocked = /^(22|23)[0-9A-Z]{3}$/.test(code) ||
    ['PWL01','PWL02','PWL03','PWL04','PWL05','PWL06','PWL07','PGRST202','42883'].includes(code)
  return { attempts, code, state: blocked ? 'action' : attempts>=8 ? 'paused' : auth ? 'auth' : 'retry',
    next: now + (auth ? 60_000 : Math.min(300_000, 2500*2**Math.min(8, attempts-1))*(0.75+random()*0.25)) }
}
