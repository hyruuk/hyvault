import { useRef, useState } from 'preact/hooks';
import { lighten } from '../lib/photo';
import { toast } from '../store';
import { Icon } from './ui';

/** Opens the camera of a phone, or the files of a computer. */
export function PhotoButton({ onPhoto, disabled, quiet }: { onPhoto: (base64: string) => Promise<unknown>; disabled?: boolean; quiet?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const take = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      await onPhoto(await lighten(file));
    } catch {
      toast('This photo could not be added.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <>
      <button type="button" class={quiet ? 'btn btn-quiet btn-icon' : 'btn btn-sm btn-icon note-photo-btn'} disabled={disabled || busy} aria-busy={busy}
        aria-label="Add a photo" title="Add a photo" onClick={() => input.current?.click()}>
        <Icon name="camera" size={17} />
      </button>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden aria-label="Photo" onChange={(e) => void take(e.currentTarget.files?.[0])} />
    </>
  );
}
