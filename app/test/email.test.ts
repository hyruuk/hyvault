import { afterEach,expect,it,vi } from 'vitest';
import { onRequest } from '../functions/api/_middleware';
import { onRequestPost } from '../functions/api/alerts';
import { alertOwner } from '../functions/lib/alert';

const env = { LOCAL_DEV:'1', HYVAULT_AGENT:'agent', HYVAULT_RESEND_KEY:'only-for-tests',
  VAULT_ACCESS:JSON.stringify({email:'owner@example.org'}) };
const commit='a'.repeat(40);
const request=(optIn:boolean)=>new Request('http://localhost/api/create',{method:'POST',
  headers:{'Content-Type':'application/json',...(optIn?{'X-Hyvault-Alert':'1'}:{})},
  body:JSON.stringify({to:'someone@example.org',note:'confidential contents'})});
const next=async()=>Response.json({commit,files:[{body:'confidential contents'}]});
afterEach(()=>vi.unstubAllGlobals());

it('alerts only after opted-in successful writes, to the owner, with no vault text',async()=>{
  const send=vi.fn().mockResolvedValue(Response.json({id:'sent'}));
  vi.stubGlobal('fetch',send);
  await onRequest({request:request(false),env,next});
  await onRequest({request:request(true),env,next:async()=>Response.json({commit:''})});
  await onRequest({request:request(true),env,next:async()=>Response.json({commit},{status:409})});
  expect(send).not.toHaveBeenCalled();
  const response=await onRequest({request:request(true),env,next});
  expect((await response.json()).commit).toBe(commit);
  expect(send).toHaveBeenCalledTimes(1);
  const options=send.mock.calls[0][1];
  expect(JSON.parse(options.body)).toMatchObject({to:['owner@example.org'],subject:'[hyvault-agent] Dashboard updated'});
  expect(options.body).not.toMatch(/confidential|someone|only-for-tests|aaaaaaaa/);
  expect(options.headers['Idempotency-Key']).toContain(commit);
});
it('never fails a write if the provider is down and requires a server key for tests',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('offline')));
  expect(await alertOwner(env,commit)).toBe(false);
  expect((await onRequest({request:request(true),env,next})).ok).toBe(true);
  expect((await onRequestPost({request:request(true),env:{}})).status).toBe(409);
});
