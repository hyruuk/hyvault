// {id, day}: what was ticked on the widget. It finishes a task that may appear
// there, or ticks a line of the assistant's note that was read, and nothing else.

import { parseFile } from '../../shared/frontmatter';
import { addDays, daysBetween, isDate, nowIn } from '../../shared/dates';
import { findRef, LINE, REF } from '../../shared/refs';
import { isStickySource, readLine, stickyBrief } from '../../shared/sticky';
import { donePatch, isHiddenScheduled, statusOf, titleOf } from '../../shared/tasks';
import { visibleOnWidget } from '../../shared/widget';
import { fromUtf8, gitBlobSha } from './bytes';
import { type GitHub, HttpError } from './github';
import { appMessage, bad, json, readJson } from './http';
import { invalidateSnapshot } from './snapshot';
import { gunzip, parseTar, stripTop } from './tar';

export async function checkTask(request: Request, gh: Pick<GitHub, 'resolveRef' | 'tarball' | 'commitChanges'>, ref: string, timeZone?: string) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw bad('send JSON');
  const { id, day } = await readJson<{ id?: unknown; day?: unknown }>(request) ?? {};
  if (typeof id !== 'string' || !(LINE.test(id) || REF.test(id) && id.startsWith('t'))) throw bad('unknown id');
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || addDays(day, 0) !== day) throw bad('day must be a date');

  const { entries } = parseTar(await gunzip(await gh.tarball(await gh.resolveRef(ref))));
  const files = entries.filter((e) => e.kind === '0').map((e) => ({ path: stripTop(e.path), type: 'task', data: e.data }));
  const { date: today, time } = nowIn(timeZone);
  if (LINE.test(id)) {
    const briefs = files.filter((f) => isStickySource(f.path, today)).map((f) => ({ ...parseFile(fromUtf8(f.data)), path: f.path, type: 'brief', sha: '' }));
    const brief = stickyBrief(briefs, today);
    const body = brief && await readLine(brief, id);
    if (!brief || body === undefined) throw new HttpError(404, 'unknown_line', 'This line is no longer on the widget');
    await gh.commitChanges([{ path: brief.path, body, sha: await gitBlobSha(files.find((f) => f.path === brief.path)!.data) }], appMessage('read a reminder'), ref);
    invalidateSnapshot();
    return json({ done: true });
  }
  const file = await findRef(files.filter((f) => /^tasks\/[^/.][^/]*\.md$/.test(f.path)), id);
  const parsed = file && parseFile(fromUtf8(file.data));
  const task = file && parsed && !parsed.error && parsed.fm.type === 'task'
    ? { path: file.path, type: 'task', fm: parsed.fm, body: '', sha: await gitBlobSha(file.data) } : undefined;
  if (!task || !visibleOnWidget(task)) throw new HttpError(404, 'unknown_task', 'This task is no longer on the widget');

  // The phone sends a tick again when it got no answer, perhaps the next day.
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
