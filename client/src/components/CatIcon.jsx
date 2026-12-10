/**
 * Kategorie-Symbol als Inline-SVG (offline, keine Bilder), einfarbig in der Textfarbe.
 * Strichstärke und Raster wie die lucide-Symbole.
 */
const P = {
  ski: (
    <>
      <path d="M3.5 18.5 15.2 6.8c1.1-1.1 2.7-1.3 3.8-.5" />
      <path d="M6.5 21.5 18.2 9.8c1.1-1.1 2.7-1.3 3.8-.5" />
      <path d="M8 12.5l2 2M11 15.5l2 2" />
    </>
  ),
  xc: (
    <>
      <path d="M2.5 16.5h15.2c1.6 0 2.8-.8 3.5-2.2" />
      <path d="M2.5 20.5h15.2c1.6 0 2.8-.8 3.5-2.2" />
      <path d="M7 3.5 9.5 14M15 3.5 12.5 14" />
    </>
  ),
  tour: (
    <>
      <path d="m3 19 6.5-11 3.5 5.5 2-3 6 8.5Z" />
      <path d="m7.7 11.2 1.8 1.4 1.6-1.2" />
    </>
  ),
  board: (
    <g transform="rotate(45 12 12)">
      <rect x="8.6" y="1.8" width="6.8" height="20.4" rx="3.4" />
      <path d="M10.2 8.6h3.6M10.2 15.4h3.6" />
    </g>
  ),
  boot: (
    <>
      <path d="M6.5 3.5h6.5v7.6l5.4 2.6A3 3 0 0 1 20 16.4V18.5H6.5Z" />
      <path d="M5 21h16" />
      <path d="M9.5 6.8H13M9.5 9.8H13" />
    </>
  ),
  helmet: (
    <>
      <path d="M3.5 16.5a8.5 8.5 0 0 1 17 0Z" />
      <path d="M3.5 16.5h17v.5a2 2 0 0 1-2 2h-6" />
      <path d="M12 8v3.2M8.2 9.6l1.4 2.2M15.8 9.6l-1.4 2.2" />
    </>
  ),
  bike: (
    <>
      <circle cx="5.5" cy="16.5" r="3.5" />
      <circle cx="18.5" cy="16.5" r="3.5" />
      <path d="M5.5 16.5 9.5 9h6l3 7.5M9.5 9l3 7.5h-7M14.5 5.5h2.5l-1.5 3.5" />
    </>
  ),
  ebike: (
    <>
      <circle cx="5.5" cy="16.5" r="3.5" />
      <circle cx="18.5" cy="16.5" r="3.5" />
      <path d="M5.5 16.5 9.5 9h6l3 7.5M9.5 9l3 7.5h-7" />
      <path d="m14.6 2.5-2 3.2h2.6l-1.9 3" />
    </>
  ),
  kidbike: (
    <>
      <circle cx="6.5" cy="17" r="3" />
      <circle cx="17.5" cy="17" r="3" />
      <path d="M6.5 17 10 11h5l2.5 6M10 11l2.5 6h-6M14.5 7.5h2" />
    </>
  ),
  other: (
    <>
      <path d="M21 8 12 3 3 8l9 5 9-5Z" />
      <path d="M3 8v8l9 5 9-5V8M12 13v8" />
    </>
  )
};

/** Kategorie-Name → Symbol */
function catKind(name = '') {
  const n = String(name).toLowerCase();
  if (n.includes('e-bike') || n.includes('ebike')) return 'ebike';
  if (n.includes('kinderbike') || n.includes('laufrad')) return 'kidbike';
  if (n.includes('helm')) return 'helmet';
  if (n.includes('bike') || n.includes('rad')) return 'bike';
  if (n.includes('schuh') || n.includes('boot')) return 'boot';
  if (n.includes('board')) return 'board';
  if (n.includes('langlauf')) return 'xc';
  if (n.includes('touren')) return 'tour';
  if (n.includes('ski')) return 'ski';
  return 'other';
}

export default function CatIcon({ name, size = 18, strokeWidth = 1.8 }) {
  return (
    <svg className="cat-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[catKind(name)]}
    </svg>
  );
}

/**
 * Kategorie-Symbol als kleines Quadrat (DESIGN-B §4.5): hell in der Kategoriefarbe mit weißem Symbol,
 * dunkel Graphit mit hellem Symbol; ohne Kategoriefarbe neutral. big: 32 px für zweizeilige Listen.
 */
export function CatSquare({ name, color, big = false }) {
  return (
    <span className={`cat-sq${big ? ' big' : ''}${color ? '' : ' neutral'}`} style={color ? { '--c': color } : undefined}>
      <CatIcon name={name} size={big ? 17 : 14} strokeWidth={2} />
    </span>
  );
}
