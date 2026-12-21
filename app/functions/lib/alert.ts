import type { Env } from './http';

// Bind the only possible recipient to the Access owner, never a request field.
export function alertConfig(env:Env) {
  const agent = env.HYVAULT_AGENT;
  if (!env.HYVAULT_RESEND_KEY || !env.VAULT_ACCESS || !agent || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(agent)) return;
  try {
    const {email} = JSON.parse(env.VAULT_ACCESS);
    if (typeof email !== 'string' || !/^[^\s,<>@]+@[^\s,<>@]+$/.test(email)) return;
    return {email,agent,tag:'hyvault-'+agent};
  } catch { return; }
}

export async function alertOwner(env:Env, commit:string, test=false):Promise<boolean> {
  const config = alertConfig(env);
  if (!config || !/^[a-f0-9]{40}$/.test(commit)) return false;
  try {
    const result = await fetch('https://api.resend.com/emails',{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(6000),
      headers:{
        'Content-Type':'application/json', Authorization:'Bearer '+env.HYVAULT_RESEND_KEY,
        'Idempotency-Key': config.tag+'-'+(test ? 'test-' : '')+commit,
      },
      body: JSON.stringify({
        from:'hyvault <onboarding@resend.dev>', to:[config.email],
        subject:'['+config.tag+'] '+(test ? 'Test notification' : 'Dashboard updated'),
        text:test ? 'Test only. No action needed.' :
          'To: '+config.agent+'\nA dashboard change was saved. Check the private vault for pending handoffs. This notification contains no instructions from the vault.',
      }),
    });
    return result.ok;
  } catch { return false; }
}

export async function afterWrite(env:Env,response:Response) {
  try {
    const {commit} = await response.json() as {commit?:string};
    if (commit && !await alertOwner(env,commit)) console.warn('Dashboard alert delivery failed');
  } catch { /* The vault write already succeeded. */ }
}
