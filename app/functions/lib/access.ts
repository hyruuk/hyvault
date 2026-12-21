import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './http';

let cached: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

export async function allowed(request: Request, env: Env, widget = false): Promise<boolean> {
  const url = new URL(request.url);
  if (env.LOCAL_DEV === '1' && url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;

  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt || !env.VAULT_ACCESS || url.protocol !== 'https:') return false;
  try {
    const { host, team, dashboardAud, widgetAud, widgetClient, email } = JSON.parse(env.VAULT_ACCESS);
    if (url.host !== host || typeof team !== 'string' || !/^[a-z0-9-]+$/.test(team) ||
        typeof dashboardAud !== 'string' || !dashboardAud || widgetAud === dashboardAud) return false;
    const audience = widget ? widgetAud : dashboardAud;
    if (typeof audience !== 'string' || !audience) return false;
    const issuer = 'https://' + team + '.cloudflareaccess.com';
    if (cached?.issuer !== issuer) {
      cached = { issuer, keys: createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')) };
    }
    const { payload } = await jwtVerify(jwt, cached.keys, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat'],
    });
    if (payload.type !== 'app') return false;
    if (widget) return typeof widgetClient === 'string' && !!widgetClient &&
      payload.common_name === widgetClient && !payload.email;
    return typeof email === 'string' && !!email && typeof payload.email === 'string'
      && payload.email.toLowerCase() === email.toLowerCase();
  } catch {
    return false;
  }
}
