// A photo for a note: made lighter on the device, then kept in the vault.

/** Enough to read a page of handwriting, about half a megabyte. */
const SIDE = 1920, QUALITY = 0.82;

/**
 * A JPEG in base64, upright and without what a phone writes in the original:
 * the place, the time, the device.
 */
export async function lighten(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const paint = canvas.getContext('2d')!;
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', QUALITY);
    if (!data.startsWith('data:image/jpeg;base64,')) throw new Error('This picture could not be read.');
    return data.slice(data.indexOf(',') + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const shown = new Map<string, Promise<string>>();

/** Show a photo that has just been taken, before it is saved. */
export function remember(path: string, base64: string) {
  shown.set(path, Promise.resolve(`data:image/jpeg;base64,${base64}`));
}

/** The address of a picture of the vault for this page, read once. */
export function pictureUrl(path: string): Promise<string> {
  let url = shown.get(path);
  if (!url) {
    url = fetch(`/api/picture?path=${encodeURIComponent(path)}`, { credentials: 'same-origin' }).then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      return URL.createObjectURL(await res.blob());
    });
    url.catch(() => shown.delete(path));
    shown.set(path, url);
  }
  return url;
}
