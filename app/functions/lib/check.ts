// POST /widget {id, day}: the box ticked on the phone. The phone's credentials
// can do this one thing: finish a task that may appear on the widget.

import { parseFile } from '../../shared/frontmatter';
import { addDays, daysBetween, isDate, nowIn } from '../../shared/dates';
import { findRef, REF } from '../../shared/refs';
import { donePatch, isHiddenScheduled, slugOf, statusOf, titleOf } from '../../shared/tasks';
import { defaultWidgetSettings, parseWidgetSettings, visibleOnWidget } from '../../shared/widget';
import { fromUtf8, gitBlobSha } from './bytes';
import { type GitHub, HttpError } from './github';
import { appMessage, bad, json, readJson } from './http';
import { invalidateSnapshot } from './snapshot';
import { gunzip, parseTar, stripTop } from './tar';
import { WIDGET_PATH } from './widget-config';

export async function checkTask(request: Request, gh: Pick<GitHub, 'resolveRef' | 'tarball' | 'commitChanges'>, ref: string, timeZone?: string) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw bad('send JSON');
  const { id, day } = await readJson<{ id?: unknown; day?: unknown }>(request) ?? {};
  if (typeof id !== 'string' || !REF.test(id) || !id.startsWith('t')) throw bad('unknown id');
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || addDays(day, 0) !== day) throw bad('day must be a date');

  const { entries } = parseTar(await gunzip(await gh.tarball(await gh.resolveRef(ref))));
  const files = entries.filter((e) => e.kind === '0').map((e) => ({ path: stripTop(e.path), type: 'task', data: e.data }));
  const settings = files.find((f) => f.path === WIDGET_PATH);
  const { hidden } = settings ? parseWidgetSettings(JSON.parse(fromUtf8(settings.data))) : defaultWidgetSettings;
  const file = await findRef(files.filter((f) => /^tasks\/[^/.][^/]*\.md$/.test(f.path)), id);
  const parsed = file && parseFile(fromUtf8(file.data));
  const task = file && parsed && !parsed.error && parsed.fm.type === 'task'
    ? { path: file.path, type: 'task', fm: parsed.fm, body: '', sha: await gitBlobSha(file.data) } : undefined;
  if (!task || !visibleOnWidget(task) || hidden.includes(slugOf(task.path))) throw new HttpError(404, 'unknown_task', 'This task is no longer on the widget');

  // The phone sends a tick again when it got no answer, perhaps the next day.
  const { date: today, time } = nowIn(timeZone);
  const late = daysBetween(day, today);
  const when = late >= 0 && late <= 7 ? day : today;
  const before = ['done', 'dropped'].includes(statusOf(task)) || isHiddenScheduled(task, today) ||
    (isDate(task.fm.done) && String(task.fm.done).slice(0, 10) >= when);
  if (!before) {
    await gh.commitChanges([{ path: task.path, fm: donePatch(task.fm, when, `${today}T${time}`), sha: task.sha }], appMessage(`done task "${titleOf(task)}"`), ref);
    invalidateSnapshot();
  }
  return json({ done: true });
}
