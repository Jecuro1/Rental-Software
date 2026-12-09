// Einstieg für `node --test test/` bzw. `node --test client/test`: Node 22 nimmt ein Verzeichnis als Modulpfad und lädt
// dann diese Datei. Sie lädt alle *.test.js dieses Ordners (die Tests melden sich beim Laden selbst an).
import { readdirSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
for (const f of readdirSync(dir).filter((x) => x.endsWith('.test.js')).sort()) await import(new URL(f, dir));
