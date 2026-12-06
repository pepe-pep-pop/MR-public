/**
 * rimozione.mjs — rimozione o passato dichiarati altrove nel doc (0.6-z39, fix 4 del giro 8).
 *
 * Il verbo legato al nome (verbo.mjs) guarda il paragrafo del nome; il titolo della sezione lo guarda
 * segnalazione.mjs. Nel giro 8 sei affermazioni false avevano la rimozione detta altrove:
 *   - nel titolo del doc: frontmatter `title` o primo «# » con «ritirata», «dismessa», «non attiva»;
 *   - nel paragrafo subito dopo: «il paragrafo … qui sopra vale solo come storia»;
 *   - in un'altra riga del doc che cita lo stesso nome (o, per un path, il suo nome di file o una sua
 *     cartella di almeno 6 caratteri) con «Fatto», «tolto», «rimosso», «andato via», «→ 404»;
 *   - nella stessa frase: «`x` non si legge più», «`x` non è più usato».
 * Funzione pura, nessun I/O. Ritorna il motivo (testo breve) o null.
 */

const TITOLO_RITIRATO = /\b(ritirat[oaie]|dismess[oaie])\b|\bnon\s+(?:più\s+)?attiv[oaie]\b/i;
const QUI_SOPRA_STORIA = /\bqui sopra\b[^.]{0,60}(?:\bvale solo come storia\b|\s(?:è|sono) (?:solo )?storia\b|\s(?:è|sono) storic[oaie]\b)/i;
const RIGA_RIMOZIONE = /\*\*fatt[oa]\b|\|\s*fatt[oa]\b|\btolt[oaie]\b|\brimoss[oaie]\b|\bandat[oaie] via\b|→\s*404\b/i;

function esc(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** titolo del doc: `title:` del frontmatter e primo «# » */
function titoli(lines) {
  const out = [];
  let i = 0;
  if (lines[0] === '---') {
    for (i = 1; i < lines.length && lines[i] !== '---'; i++) {
      const m = lines[i].match(/^title\s*:\s*(.+)$/);
      if (m) out.push(m[1]);
    }
    i++;
  }
  let fence = false;
  for (; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    const h = !fence && lines[i].match(/^#\s+(.+)$/);
    if (h) { out.push(h[1]); break; }
  }
  return out;
}

const vuota = (l) => !l || !l.replace(/^\s*(?:>\s?)*/, '').trim();

/** il code span cita lo stesso nome? per i path anche il nome del file o una cartella (≥ 6 caratteri) */
function stessoNome(span, claim, kind) {
  if (span === claim) return true;
  if (kind !== 'path') return false;
  const s = span.replace(/^\.?\/+/, '').replace(/\/+$/, '');
  const c = claim.replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (!s) return false;
  if (c.endsWith('/' + s) || s.endsWith('/' + c)) return true;
  const base = c.split('/').pop();
  if (s === base && base.includes('.')) return true;
  // cartella del path: «/guide-pdf/» per «public/guide-pdf/medicina.pdf»
  if (span.endsWith('/') || span.startsWith('/')) {
    const dirs = c.split('/').slice(0, -1).join('/');
    return s.length >= 6 && (dirs === s || dirs.endsWith('/' + s) || dirs.startsWith(s + '/') || dirs.includes('/' + s + '/'));
  }
  return false;
}

/**
 * @param {string[]} lines - righe del doc
 * @param {number} lineNo - riga del nome (da 1)
 * @param {string} claim - testo del nome
 * @param {string} kind - tipo del claim
 * @returns {string|null}
 */
export function rimozioneNelDoc(lines, lineNo, claim, kind) {
  if (!lines || !lines.length || !claim) return null;
  const at = lineNo - 1;

  // stessa frase: «`x` non si legge più», «`x` non è più usato»
  const qui = [lines[at] || '', lines[at + 1] || ''].map((l) => l.replace(/^\s*(?:>\s?)*/, '')).join(' ');
  if (new RegExp(`\`${esc(claim)}\`(?:\\s+[^\\s.;]+){0,2}?\\s+non\\s+(?:[^\\s.;]+\\s+){0,2}più(?![\\wàèéìòù])`, 'i').test(qui)) return '«non … più» detto di questo nome';

  // titolo del doc
  const t = titoli(lines).find((x) => TITOLO_RITIRATO.test(x));
  if (t) return `il titolo del doc dice «${t.match(TITOLO_RITIRATO)[0]}»`;

  // paragrafo subito dopo quello del nome: «… qui sopra vale solo come storia»
  let j = at;
  while (j < lines.length && !vuota(lines[j]) && !/^#{1,6}\s/.test(lines[j])) j++;
  while (j < lines.length && vuota(lines[j])) j++;
  if (j < lines.length && !/^#{1,6}\s/.test(lines[j])) {
    const par = [];
    for (let k = j; k < lines.length && !vuota(lines[k]) && !/^#{1,6}\s/.test(lines[k]); k++) par.push(lines[k].replace(/^\s*(?:>\s?)*/, ''));
    if (QUI_SOPRA_STORIA.test(par.join(' '))) return 'il paragrafo dopo dice che quello del nome vale solo come storia';
  }

  // un'altra riga del doc con lo stesso nome e «Fatto», «tolto», «andato via»…
  let fence = false;
  for (let k = 0; k < lines.length; k++) {
    if (/^\s*(```|~~~)/.test(lines[k])) { fence = !fence; continue; }
    if (fence || k === at) continue;
    const l = lines[k];
    if (!RIGA_RIMOZIONE.test(l.replace(/`[^`]*`/g, ' '))) continue;
    const spans = [...l.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    if (spans.some((s) => stessoNome(s, claim, kind))) return `riga ${k + 1}: «${l.replace(/`[^`]*`/g, ' ').match(RIGA_RIMOZIONE)[0].replace(/[*|]/g, '').trim()}» per lo stesso nome`;
  }
  return null;
}
