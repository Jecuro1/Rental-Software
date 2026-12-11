import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useToast } from './ui.jsx';
import { shrinkImage, imageFromTransfer, imageUrl } from '../lib/images.js';

/**
 * Bildfeld (Artikel-Fenster, Modell): Datei wählen, hineinziehen oder Strg+V. Das Bild wird im Browser verkleinert und
 * über onUpload(dataUrl) gespeichert. image = eigenes Bild (Dateiname), fallback = geerbtes Bild (Modell) als Ersatz.
 * pending = noch nicht gespeichertes Bild (data-URL, z. B. bei neuem Artikel).
 */
export default function ImageBox({ image, pending, fallback, fallbackText = 'Bild vom Modell', disabled, onUpload, onRemove, label = 'Bild' }) {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const take = async (file) => {
    if (!file || disabled || busy) return;
    setBusy(true);
    try {
      await onUpload(await shrinkImage(file));
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const takeRef = useRef(take);
  takeRef.current = take;
  // Strg+V im offenen Fenster: Bild aus der Zwischenablage übernehmen (Text einfügen bleibt unberührt)
  useEffect(() => {
    if (disabled) return;
    const h = (e) => {
      const f = imageFromTransfer(e.clipboardData);
      if (!f) return;
      e.preventDefault();
      takeRef.current(f);
    };
    window.addEventListener('paste', h);
    return () => window.removeEventListener('paste', h);
  }, [disabled]);
  const src = pending || imageUrl(image) || imageUrl(fallback);
  const inherited = !pending && !image && !!fallback;
  return (
    <div
      className={`img-box${over ? ' over' : ''}${src ? '' : ' empty'}`}
      data-testid="image-box"
      onDragOver={(e) => { if (!disabled) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(imageFromTransfer(e.dataTransfer)); }}
    >
      <button type="button" className="img-frame" disabled={disabled || busy} onClick={() => input.current?.click()} aria-label={src ? `${label} ersetzen` : `${label} einfügen`}
        title={disabled ? undefined : 'Klicken, Bild hineinziehen oder Strg+V'}>
        {src ? <img src={src} alt={label} /> : <span className="img-ph"><ImagePlus size={22} />{disabled ? 'kein Bild' : <>Bild einfügen<small>Klick, ziehen oder Strg+V</small></>}</span>}
        {busy && <span className="img-busy">wird verkleinert …</span>}
      </button>
      {inherited && <span className="img-note">{fallbackText}</span>}
      {!disabled && (image || pending) && (
        <button type="button" className="img-del" onClick={onRemove} aria-label={`${label} entfernen`} title={`${label} entfernen`}><Trash2 size={14} /></button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden data-testid="image-input" aria-label={`${label}datei wählen`}
        onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

/** Kleines Vorschaubild (Liste, Verleihmaske) */
export function Thumb({ name, size = 32, alt = '' }) {
  if (!name) return <span className="img-thumb none" style={{ width: size, height: size }} />;
  return <img className="img-thumb" src={imageUrl(name)} alt={alt} width={size} height={size} loading="lazy" />;
}
