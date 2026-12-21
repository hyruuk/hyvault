import { alertConfig, alertOwner } from '../lib/alert';
import { type Ctx, json } from '../lib/http';

export function onRequestGet({env}:Ctx) {
  const config = alertConfig(env);
  return json({ready:!!config,tag:config?.tag});
}

export async function onRequestPost({env}:Ctx) {
  if (!alertConfig(env)) return json({error:'not_configured'},409);
  const nonce = crypto.randomUUID().replaceAll('-','')+'00000000';
  const ok = await alertOwner(env,nonce,true);
  return json({accepted:ok},ok ? 200 : 502);
}
