import { needsReview, slugOf, statusOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Disclosure, Empty, PageHeader } from '../components/ui';
import { setProjectStatus } from '../lib/actions';
import { fileHref, byType } from '../lib/data';
import { pausedUntil, plural } from '../lib/format';
import { clock, useStore } from '../store';

const STATUSES: Array<[string, string, string]> = [
  ['active', 'Active', 'Active'],
  ['permanent', 'Permanent', 'Permanent'],
  ['paused', 'Paused', 'Paused'],
  ['done', 'Completed', 'Completed'],
  ['dropped', 'Dropped', 'Dropped'],
];

const AREAS: Record<string, string> = { research: 'research', perso: 'personal', admin: 'admin', art: 'art', teaching: 'teaching', community: 'community', other: 'other' };

function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, '') + u.pathname).replace(/\/$/, '');
  } catch {
    return url;
  }
}

export function Projects() {
  const s = useStore();
  const items = s.snap!.items;
  const projects = byType(items, 'project').sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'en'));
  const openCount = new Map<string, number>();
  for (const t of byType(items, 'task')) {
    const st = statusOf(t);
    if (needsReview(t) || st === 'done' || st === 'dropped' || typeof t.fm.project !== 'string') continue;
    openCount.set(t.fm.project, (openCount.get(t.fm.project) ?? 0) + 1);
  }

  if (!projects.length)
    return (
      <>
        <PageHeader title="Projects" />
        <Empty>No projects yet.</Empty>
      </>
    );

  return (
    <>
      <PageHeader title="Projects" lead="Pause a project until you’re ready to return to it." />
      {STATUSES.map(([status, label]) => {
        const list = projects.filter((p) => (p.fm.status ?? 'active') === status);
        if (!list.length) return null;
        const cards = (
          <ul class="cards project-cards">
            {list.map((p) => (
              <ProjectCard key={p.path} p={p} open={openCount.get(slugOf(p.path)) ?? 0} />
            ))}
          </ul>
        );
        return (
          <section class="group" key={status} aria-labelledby={`ps-${status}`}>
            {status === 'active' || status === 'permanent' || status === 'paused' ? (
              <>
                <h2 class="group-title" id={`ps-${status}`}>
                  {label}
                </h2>
                {cards}
              </>
            ) : (
              <Disclosure label={<span id={`ps-${status}`}>{label}</span>}>{cards}</Disclosure>
            )}
          </section>
        );
      })}
    </>
  );
}

function ProjectCard({ p, open }: { p: Item; open: number }) {
  const links = Array.isArray(p.fm.links) ? (p.fm.links as unknown[]).map(String) : [];
  const area = typeof p.fm.area === 'string' ? AREAS[p.fm.area] ?? p.fm.area : undefined;
  const id = `status-${slugOf(p.path)}`;
  return (
    <li class={`card project status-${String(p.fm.status ?? 'active')}`}>
      <div class="project-head">
        <h3><a class="task-link" href={fileHref(p)}>{titleOf(p)}</a></h3>
        <label class="sr-only" for={id}>
          Status of {titleOf(p)}
        </label>
        <select id={id} class="input input-sm status-select" value={String(p.fm.status ?? 'active')} onChange={(e) => setProjectStatus(p, (e.target as HTMLSelectElement).value)}>
          {STATUSES.filter(([v]) => p.fm.status !== 'permanent' || v !== 'done').map(([v, , one]) => (
            <option key={v} value={v}>
              {one}
            </option>
          ))}
        </select>
      </div>
      {typeof p.fm.summary === 'string' && <p class="project-summary">{p.fm.summary}</p>}
      <p class="project-meta">
        {[p.fm.status === 'paused' && typeof p.fm.resume === 'string' ? pausedUntil(p.fm.resume, clock().date) : '', area, open ? plural(open, 'open task', 'open tasks') : ''].filter(Boolean).join(' · ')}
      </p>
      {links.length > 0 && (
        <ul class="project-links">
          {links.map((l) => (
            <li key={l}>
              <a href={l} target="_blank" rel="noopener noreferrer">
                {linkLabel(l)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
