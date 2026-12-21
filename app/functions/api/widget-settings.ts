import { defaultWidgetSettings, parseWidgetSettings } from '../../shared/widget';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { conflict } from '../lib/github';
import { invalidateSnapshot } from '../lib/snapshot';
import { WIDGET_PATH } from '../lib/widget-config';

export async function onRequestGet({ env }: Ctx) {
  try {
    const file = await github(env).getFile(WIDGET_PATH, refOf(env));
    return json({
      settings: file ? parseWidgetSettings(JSON.parse(file.text)) : defaultWidgetSettings,
      sha: file?.sha ?? null,
    });
  } catch (err) {
    return fail(err);
  }
}

export async function onRequestPost({ request, env }: Ctx) {
  try {
    const input = await readJson<{settings: unknown; sha: string | null; ref?: string}>(request);
    if (!input || !(input.sha === null || typeof input.sha === 'string') || !input.ref)
      throw bad('Expected settings, ref and current sha');
    checkRef(input, env);
    let settings;
    try { settings = parseWidgetSettings(input.settings); }
    catch { throw bad('Invalid widget settings'); }
    const gh = github(env);
    const ref = refOf(env);
    const cur = await gh.getFile(WIDGET_PATH, ref);
    if ((cur?.sha ?? null) !== input.sha) throw conflict('Settings changed. Reload before saving.');
    const text = JSON.stringify(settings, null, 2) + '\n';
    if (cur?.text === text) return json({ settings, sha: cur.sha, commit: '' });
    const result = await gh.putFile(WIDGET_PATH, text, appMessage('update widget settings'), ref, cur?.sha);
    invalidateSnapshot();
    return json({ settings, ...result });
  } catch (err) {
    return fail(err);
  }
}
