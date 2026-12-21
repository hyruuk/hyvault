import { useEffect, useState } from 'preact/hooks';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Backlinks } from '../components/Backlinks';
import { Empty, Markdown, PageHeader } from '../components/ui';
import { fileHref, fileTitle, linkResolver } from '../lib/data';
import { fold } from '../lib/search';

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

export function Files({ sub, items }: { sub: string; items: Item[] }) {
  const [query, setQuery] = useState('');
  const file = items.find((i) => encodeURIComponent(i.path) === sub);
  useEffect(() => {
    if (file) document.title = `${fileTitle(file)} · hyvault`;
  }, [file]);
  if (sub) {
    const related = file?.type === 'project' ? items.filter((i) => i.fm.project === slugOf(file.path)) : [];
    return (
      <>
        <a class="back" href="#/files">← Files</a>
        {!file ? <Empty>File not found.</Empty> : (
          <>
            <header class="note-head"><h1 class="note-title">{fileTitle(file)}</h1></header>
            <p class="muted small">{file.path}</p>
            {typeof file.fm.summary === 'string' && <p>{file.fm.summary}</p>}
            <Markdown text={file.body} resolve={linkResolver(items, file)} class="note-body" />
            <Backlinks item={file} items={items} />
            {related.length > 0 && <section class="section"><h2 class="group-title">Project files</h2><FileList files={related} /></section>}
          </>
        )}
      </>
    );
  }
  const q = fold(query.trim());
  const files = items.filter((i) => !q || fold(i.path + ' ' + fileTitle(i)).includes(q)).sort((a,b) => a.path.localeCompare(b.path));
  return (
    <>
      <PageHeader title="Files" />
      <input class="input" type="search" aria-label="Find files" placeholder="Find by title or path…" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      {files.length ? <FileList files={files} /> : <Empty>No matching files.</Empty>}
    </>
  );
}
