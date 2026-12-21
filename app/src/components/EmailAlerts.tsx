import { useState } from 'preact/hooks';
import { emailEnabled, setEmailEnabled } from '../alerts';

export function EmailAlerts() {
  const [config,show] = useState<{ready:boolean;tag?:string}>();
  const [enabled,set] = useState(emailEnabled);
  const [message,status] = useState('');
  const [busy,working] = useState(false);
  async function check(test:boolean) {
    working(true);
    status('');
    try {
      const res = await fetch('/api/alerts',test ? {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'} : {cache:'no-store'});
      const data = await res.json();
      if (!res.ok) throw new Error();
      if (test) status(data.accepted ? 'Test accepted. Check your mailbox.' : 'Test failed.');
      else show(data);
    } catch { status('Could not reach the email service. Check the configuration.'); }
    finally { working(false); }
  }
  return <details onToggle={e=>{ if(e.currentTarget.open) void check(false); }} style={{marginBottom:20}}>
    <summary style={{cursor:'pointer',color:'var(--accent)'}}>Email alerts</summary>
    {config && !config.ready && <p>To enable email, configure HYVAULT_RESEND_KEY in Pages production secrets and set HYVAULT_AGENT. Redeploy after changes.</p>}
    {config?.ready && <>
      <p>Send a short signal to your own sign-in email after each dashboard save from this browser. No task or note content is sent.</p>
      <label class="switch"><input type="checkbox" checked={enabled} onChange={e=>{
        if (setEmailEnabled(e.currentTarget.checked)) set(e.currentTarget.checked);
        else status('This browser blocked local preferences.');
      }}/> Email me after changes</label>
      <p>Gmail filter <code>from:onboarding@resend.dev subject:"{config.tag}"</code> · Apply a label and skip the inbox.</p>
      <button class="btn btn-sm" disabled={busy} onClick={()=>void check(true)}>Send test</button>
    </>}
    <span role="status">{message}</span>
  </details>;
}
