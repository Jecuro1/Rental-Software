import { getToken } from './api.js';

/** Artikel-/Modellbilder: Verkleinern im Browser und Adresse zum Anzeigen (Anmeldung per ?token=, wie Downloads) */
export const IMAGE_MAX_PX = 1200;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Bildadresse für <img>; name = Dateiname aus der Datenbank (articles.image / models.image) */
export const imageUrl = (name) => (name ? `/api/images/${encodeURIComponent(name)}?token=${encodeURIComponent(getToken() || '')}` : null);

/** Eigenes Bild des Artikels, sonst das Bild seines Modells */
export const articleImage = (a) => a?.image || a?.model_image || null;

/** Zielmaße: längste Seite höchstens max, nie vergrößern */
export function fitSize(w, h, max = IMAGE_MAX_PX) {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Datei (Auswahl, Drag&Drop, Zwischenablage) → verkleinerte data-URL (WebP, sonst JPEG) */
export async function shrinkImage(file, max = IMAGE_MAX_PX) {
  if (!file || !IMAGE_TYPES.includes(file.type)) throw new Error('Nur Bilder im Format JPG, PNG oder WebP');
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Bild kann nicht gelesen werden');
  });
  const [w, h] = fitSize(bmp.width, bmp.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // durchsichtige PNGs auf Weiß (JPEG kennt keine Transparenz)
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  let url = canvas.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85);
  return url;
}

/** Erstes Bild aus einer Zwischenablage / einem Drop */
export function imageFromTransfer(dt) {
  for (const f of dt?.files || []) if (f.type.startsWith('image/')) return f;
  for (const it of dt?.items || []) if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
  return null;
}
