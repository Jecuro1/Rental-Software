import { useEffect, useRef, useState } from 'react';
import { Button } from './ui.jsx';

/** Unterschriftenfeld (Maus, Touch, Stift / Signaturpad) */
export default function SignaturePad({ onSave, onCancel }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  // nur Anzeige: Hinweis „Hier unterschreiben“ ausblenden, sobald gezeichnet wurde
  const [signed, setSigned] = useState(false);

  useEffect(() => {
    const c = ref.current;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
  }, []);

  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (e) => {
    drawing.current = true;
    const ctx = ref.current.getContext('2d');
    ctx.beginPath();
    ctx.moveTo(...pos(e));
    ref.current.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = ref.current.getContext('2d');
    ctx.lineTo(...pos(e));
    ctx.stroke();
    dirty.current = true;
    if (!signed) setSigned(true);
  };
  const up = () => (drawing.current = false);
  const clear = () => {
    const c = ref.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    dirty.current = false;
    setSigned(false);
  };

  return (
    <div className="col gap sig-wrap">
      {/* weißes „Papier“ mit Unterschriftslinie; Linie und Hinweis sind nur Hintergrund, nicht Teil der gespeicherten Unterschrift */}
      <div className={`sig-paper ${signed ? 'signed' : ''}`}>
        <span className="sig-hint" aria-hidden="true">Hier unterschreiben</span>
        <span className="sig-line" aria-hidden="true"><b>×</b></span>
        <canvas ref={ref} className="sig-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      </div>
      {/* gleiche Fußleiste wie alle Dialoge */}
      <div className="sig-foot">
        <Button variant="quiet" onClick={clear}>Löschen</Button>
        <div className="grow" />
        {onCancel && <Button variant="ghost" onClick={onCancel}>Abbrechen</Button>}
        <Button variant="primary" onClick={() => onSave(dirty.current ? ref.current.toDataURL('image/png') : null)}>Unterschrift übernehmen</Button>
      </div>
    </div>
  );
}
