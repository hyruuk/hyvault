import { useEffect } from 'preact/hooks';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Backlinks } from '../components/Backlinks';
import { Empty, Markdown } from '../components/ui';
import { AddPhoto, LockButton, Text } from '../components/Workspace';
import { fileHref, fileTitle, linkResolver } from '../lib/data';

function FileList({ files }: { files: Item[] }) {
  return (
    <ul class="file-list">
      {files.map((item) => (
        <li key={item.path}>
          <a href={fileHref(item)}>{fileTitle(item)}<small>{item.path}</small></a>
        </li>
      ))}
    </ul>
  );
}

/** Any file without a page of its own: a project, a journal day, a brief… */
export function File({ sub, items }: { sub: string; items: Item[] }) {
  const file = items.find((i) => encodeURIComponent(i.path) === sub);
  // briefs, messages and watches are written by the assistant
  const mine = file?.type === 'project' || file?.type === 'journal';
  useEffect(() => {
    if (file) document.title = `${fileTitle(file)} · hyvault`;
  }, [file]);
  const related = file?.type === 'project' ? items.filter((i) => i.fm.project === slugOf(file.path)) : [];
  return (
    <>
      <a class="back" href="#/search">← Search</a>
      {!file ? <Empty>File not found.</Empty> : (
        <>
          <header class="note-head"><h1 class="note-title">{fileTitle(file)}</h1>
            {mine && <div class="note-head-actions"><AddPhoto item={file} /><LockButton item={file} /></div>}
          </header>
          <p class="muted small file-path">{file.path}</p>
          {typeof file.fm.summary === 'string' && <p>{file.fm.summary}</p>}
          {mine ? <Text key={file.path} item={file} class="note-body" placeholder="Write…" /> : <Markdown text={file.body} path={file.path} resolve={linkResolver(items, file)} class="note-body" />}
          <Backlinks item={file} items={items} />
          {related.length > 0 && <section class="section"><h2 class="group-title">Project files</h2><FileList files={related} /></section>}
        </>
      )}
    </>
  );
}
