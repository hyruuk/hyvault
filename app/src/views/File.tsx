import { useEffect } from 'preact/hooks';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Backlinks } from '../components/Backlinks';
import { PhotoButton } from '../components/PhotoButton';
import { Empty, Markdown } from '../components/ui';
import { Editor, useEditor } from '../components/Workspace';
import { addPhoto, tickStep } from '../lib/actions';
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
  const { editing, edit } = useEditor(file);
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
            {mine && !editing && <div class="note-head-actions"><PhotoButton onPhoto={(picture) => addPhoto(file, picture)} /><button type="button" class="btn btn-sm note-edit-btn" onClick={edit} title="Edit (e)" aria-keyshortcuts="e">Edit</button></div>}
          </header>
          <p class="muted small file-path">{file.path}</p>
          {typeof file.fm.summary === 'string' && <p>{file.fm.summary}</p>}
          {editing ? <Editor item={file} /> : <Markdown text={file.body} path={file.path} resolve={linkResolver(items, file)} class="note-body" onStep={mine ? (index, done) => tickStep(file, index, done) : undefined} />}
          <Backlinks item={file} items={items} />
          {related.length > 0 && <section class="section"><h2 class="group-title">Project files</h2><FileList files={related} /></section>}
        </>
      )}
    </>
  );
}
