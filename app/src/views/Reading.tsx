import { useState } from 'preact/hooks';
import { noteTitle } from '../../shared/paths';
import { readingGroups, sources } from '../../shared/reading';
import { PageHeader } from '../components/ui';
import { zettelId } from '../lib/actions';
import { noteWhen } from '../lib/format';
import { noteDate, noteHref, noteTitleOf } from '../lib/links';
import type { Item } from '../../shared/types';
import { clock, createItem, pathTaken, toast, useStore } from '../store';
import './reading.css';

/** `only`: one type of source, a branch of the tree. */
export function Reading({ only = '' }: { only?: string }) {
  const groups = readingGroups(useStore().snap!.items).filter(({ id }) => !only || id === only);
  const [kind, setKind] = useState<keyof typeof sources>('paper');
  const [structured, setStructured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState('');
  const talk = kind === 'conference' || kind === 'talk' || kind === 'course';
  const topics = talk ? ['Key Methods & Results','Q&A','Related Notes','Reflection','Follow-up'] :
    ['Key Points','Related Notes','Reflection','Future Work'];
  const save = async (form: HTMLFormElement) => {
    if (busy) return;
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    const title = value('title');
    const summary = value('summary');
    setError('');
    setExisting('');
    if (!title || !summary) {
      setError('Add a title and a short note.');
      return;
    }
    const filename = noteTitle(title, 60);
    const path = `notes/literature/${filename}.md`;
    if (pathTaken(path)) {
      setError('This filename already exists. Open the note or choose a distinct title.');
      setExisting(path);
      return;
    }
    const link = value('link');
    const doi = link.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
    const isDoi = /^10\.\d{4,9}\/\S+$/.test(doi);
    if (link && !isDoi && !/^https?:\/\/[^\s]+$/i.test(link)) {
      setError('Enter an HTTP or HTTPS link or a DOI.');
      return;
    }
    const url = isDoi ? 'https://doi.org/' + doi : link;
    const by = value('by');
    const event = talk ? value('event') : '';
    const sections = structured
      ? topics.map(topic => '## ' + topic + (value(topic) ? '\n\n' + value(topic) : ''))
      : [];
    const fm = {
      type:'note', kind:'literature', id:zettelId(), reading_type:kind,
      title, source:'app', created:clock().now, tags:[kind],
      ...(url && {url}), ...(isDoi && {doi}), ...(by && {attribution:by}), ...(event && {event}),
    };
    const body = [title !== filename && '# ' + title,
      talk && by ? '**Speaker** ' + by : by, event && '**Event** ' + event, url, structured ? '## Summary\n\n' + summary : summary, ...sections].filter(Boolean).join('\n\n');
    setBusy(true);
    try {
      if (!await createItem(path, fm, body, 'add literature note')) {
        setError('Could not save this note. Your draft is still here.');
        return;
      }
      form.reset();
      setKind('paper');
      setStructured(false);
      toast('Added to your reading log.');
    } catch {
      setError('Could not save this note. Your draft is still here.');
    } finally { setBusy(false); }
  };

  if (only) return <div class="reading-log">
    <a class="back" href="#/notes/reading">← Reading log</a>
    <PageHeader title={Object.hasOwn(sources, only) ? sources[only as keyof typeof sources] : 'Readings'} lead="One branch of your tree, newest first." />
    {groups[0] ? <Entries notes={groups[0].notes} /> : <p>Nothing here yet.</p>}
  </div>;
  return <div class="reading-log">
    <PageHeader title="Reading log" lead="A place for what you read, hear and want to remember.">
      <a class="btn btn-sm" href="#/today/tree">Knowledge growth ↗</a>
      <a class="btn btn-sm" href="#/notes">All notes</a>
    </PageHeader>
    <form onSubmit={e=>{ e.preventDefault(); void save(e.currentTarget); }}>
      <fieldset disabled={busy}>
        <legend class="sr-only">New literature note</legend>
        <div class="reading-fields">
          <label>Source
            <select class="input" value={kind} onChange={e=>setKind(e.currentTarget.value as keyof typeof sources)}>
              {Object.entries(sources).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label>Title<input class="input" name="title" required /></label>
        </div>
        <label>{talk ? 'Speaker' : 'Author or publication'}
          <input class="input" name="by" placeholder="Optional" /></label>
        <label style={{display: talk ? 'grid' : 'none'}}>Event
          <input class="input" name="event" placeholder="Optional" /></label>
        <label>Link or DOI<input class="input" name="link" placeholder="Optional" /></label>
        <label>Summary
          <textarea class="input" name="summary" rows={4} required placeholder="What stayed with you?" /></label>
        <label class="reading-toggle"><input type="checkbox" checked={structured}
          onChange={e=>setStructured(e.currentTarget.checked)} />
          Use the {talk ? 'talk and conference' : 'reading'} template
        </label>
        <div class="reading-sections" hidden={!structured}>
          {topics.map(topic=><label key={topic}>{topic}
            <textarea class="input" name={topic} rows={2} placeholder={topic==='Related Notes' ? '[[Note title]]' : 'Optional'}/>
          </label>)}
        </div>
        {error && <div role="alert">{error} {existing && <a href={noteHref(existing)}>Open note ↗</a>}</div>}
        <button class="btn btn-accent" type="submit">{busy ? 'Saving…' : 'Save note'}</button>
      </fieldset>
    </form>
    {groups.map(({label,notes})=><section key={label}>
      <h2>{label} <small>{notes.length}</small></h2>
      <Entries notes={notes} />
    </section>)}
    {!groups.length && <p>Your first note will grow a branch on the tree.</p>}
  </div>;
}

function Entries({ notes }: { notes: Item[] }) {
  return <>{notes.map(note=><a class="reading-entry" key={note.path} href={noteHref(note.path)}>
    <span>{String(note.fm.title || noteTitleOf(note))}</span>
    <small>{noteWhen(noteDate(note),clock().date)}</small>
  </a>)}</>;
}
