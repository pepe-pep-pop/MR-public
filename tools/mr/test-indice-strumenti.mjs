#!/usr/bin/env node
/**
 * test-indice-strumenti.mjs — strumenti di codice nell'indice (MR 0.6-z47): regola `strumento:<glob>`,
 * commento di testa (`//`, blocco, `#`, docstring), shebang e import prima, file senza commento,
 * dati sensibili, path con segreti, regola assente, ricerca nel testo solo sull'intestazione, --type.
 *
 * Invocazione: node tools/mr/test-indice-strumenti.mjs   (exit 0 = tutti pass)
 */

import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromTsv, intestazioneCodice, cercaNelTesto } from './lib/indicedoc.mjs';
import { parseIgnore } from './lib/claims.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const write = (root, rel, c) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), c, 'utf-8'); };
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

console.log('\ntest-indice-strumenti.mjs\n');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'mr-strumenti-test-')));

function repoFinto(nome, regole) {
  const w = join(base, nome, 'app');
  write(w, 'README.md', '---\nmr_version: \'0.6\'\nid: app/readme\ntitle: "App"\ntype: runbook\nowner: app\nstatus: active\ncreated: \'2026-01-01\'\nlast_updated: \'2026-10-01\'\n---\n\n# App\n\nUn doc.\n');
  write(w, 'strumenti/sonda.mjs', '#!/usr/bin/env node\nimport { x } from "y";\nconst z = require("z");\n\n// Sonda di prova: controlla lo stato dei servizi.\n// Seconda riga con dettagli sulla diagnostica.\n\nconsole.log("parola_solo_nel_corpo");\n');
  write(w, 'strumenti/blocco.js', '"use strict";\n/**\n * Esporta i moduli del cruscotto.\n * Usa la cartella di lavoro.\n */\nexport const a = "altra_parola_nel_corpo";\n');
  write(w, 'strumenti/pulisci.sh', '#!/bin/bash\n# Pulisce i file temporanei.\n# Va lanciato a mano.\nset -e\nrm -f /tmp/x # corpo_sh\n');
  write(w, 'strumenti/docs.py', '#!/usr/bin/env python3\nimport os\nfrom sys import argv\n"""Calcola il riepilogo mensile.\n\nSecondo paragrafo.\n"""\nprint("corpo_py")\n');
  write(w, 'strumenti/cornice.sh', '#!/bin/bash\n# ==========================\n# Ruota i log del server.\n# ==========================\nset -e\n');
  write(w, 'strumenti/nudo.ts', 'export const n = 1;\nexport const m = "parola_nuda";\n');
  write(w, 'strumenti/contatto.mjs', '// Avvisa nome.cognome@example.com quando il servizio cade.\nexport const c = 1;\n');
  write(w, 'strumenti/chiave.mjs', '// Configura l\'accesso: password = "abcd1234efgh5678ijkl"\nexport const k = 1;\n');
  write(w, 'strumenti/.env.sh', '# non deve entrare\n');
  write(w, 'strumenti/dati.json', '{"a": 1}\n');
  write(w, 'strumenti/nota.md', '# nota\n');
  write(w, 'strumenti/lungo.mjs', `// ${'A'.repeat(150)} fine\n`);
  write(w, 'strumenti/studenti/x.mjs', '// Dati degli studenti\n');
  write(w, 'altro/fuori.mjs', '// Fuori dalla regola\n');
  if (regole) write(w, 'mr.claims.ignore', regole);
  execFileSync('git', ['init', '-q', w]);
  execFileSync('git', ['-C', w, 'add', '-A']);
  execFileSync('git', ['-C', w, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'x']);
  const idx = join(base, nome, 'indice.md');
  write(base, `${nome}/indice.md`, ['| slug | gruppo | path | note |', '|---|---|---|---|', `| \`app\` | software | \`${w}\` | — |`, ''].join('\n'));
  return { w, idx, dir: join(base, nome, 'indice-doc') };
}
const lancia = (r, ...a) => spawnSync(process.execPath, [MR, ...a], { cwd: base, encoding: 'utf-8', env: { ...process.env, MR_LOG: '0', MR_INDICE_DIR: r.dir, MR_INDICE_ARCH: r.idx } });
const indicizza = (r, ...extra) => {
  const o = lancia(r, 'indice', '--indice', r.idx, '--write', ...extra);
  assert(o.status === 0, o.stdout + o.stderr);
  return { out: o.stdout, voci: fromTsv(readFileSync(join(r.dir, 'INDICE_DOC.tsv'), 'utf-8')) };
};

const con = repoFinto('con', 'strumento:strumenti/**\n');
const { out, voci } = indicizza(con);
const str = voci.filter((v) => v.type === 'strumento');
const v = (n) => str.find((x) => x.percorso.endsWith(n));

test('regola parsata come le altre; senza regola nessuna voce strumento', () => {
  const r = parseIgnore('strumento:strumenti/**\nregistro:a/*.tsv\n');
  assert(r[0].kind === 'strumento' && r[0].re.test('strumenti/a/b.mjs'), JSON.stringify(r[0]));
  const senza = repoFinto('senza', null);
  const s = indicizza(senza);
  assert(!s.voci.some((x) => x.type === 'strumento') && s.voci.length === 2, JSON.stringify(s.voci.map((x) => x.percorso)));
});

test('commento // dopo shebang e import; titolo = prima riga, riassunto = commento', () => {
  const x = v('sonda.mjs');
  assert(x && x.titolo === 'Sonda di prova: controlla lo stato dei servizi.', JSON.stringify(x));
  assert(x.riassunto.includes('diagnostica') && x.stato === 'vivo' && x.owner === '' && x.id === '', JSON.stringify(x));
});
test('commento a blocco dopo "use strict"', () => {
  const x = v('blocco.js');
  assert(x && x.titolo === 'Esporta i moduli del cruscotto.' && x.riassunto === 'Esporta i moduli del cruscotto. Usa la cartella di lavoro.', JSON.stringify(x));
});
test('commento # dopo shebang (set -e fuori) e docstring Python dopo import', () => {
  assert(v('pulisci.sh').titolo === 'Pulisce i file temporanei.' && v('pulisci.sh').riassunto === 'Pulisce i file temporanei. Va lanciato a mano.', JSON.stringify(v('pulisci.sh')));
  assert(v('cornice.sh').titolo === 'Ruota i log del server.', 'cornice: titolo dalla prima riga con lettere ' + JSON.stringify(v('cornice.sh')));
  assert(v('docs.py').titolo === 'Calcola il riepilogo mensile.' && v('docs.py').riassunto.includes('Secondo paragrafo'), JSON.stringify(v('docs.py')));
});
test('file senza commento: entra col titolo dal path, riassunto vuoto, contato', () => {
  const x = v('nudo.ts');
  assert(x && x.titolo === 'strumenti/nudo' && x.riassunto === '', JSON.stringify(x));
  assert(/strumenti senza intestazione 1/.test(out), out);
});
test('email o segreto nel commento: riassunto vuoto, titolo dal path; contati', () => {
  for (const n of ['contatto.mjs', 'chiave.mjs']) {
    assert(v(n) && v(n).riassunto === '' && v(n).titolo.startsWith('strumenti/'), JSON.stringify(v(n)));
  }
  assert(!readFileSync(join(con.dir, 'INDICE_DOC.tsv'), 'utf-8').includes('example.com'), 'email nell\'indice');
  assert(/riassunto svuotato \(dati sensibili\) 2/.test(out), out);
});
test('titolo al massimo 100 caratteri; estensioni, segreti, cartelle personali e path fuori regola esclusi', () => {
  assert(v('lungo.mjs').titolo.length <= 100, String(v('lungo.mjs').titolo.length));
  for (const n of ['.env.sh', 'dati.json', 'nota.md', 'studenti/x.mjs', 'fuori.mjs']) assert(!str.some((x) => x.percorso.endsWith(n)), `entrato: ${n}`);
  assert(str.length === 9, String(str.length)); // 0.6-z48: più cornice.sh
});

test('cercaNelTesto: trova una parola nell\'intestazione, non una che sta solo nel corpo', () => {
  const cerca = (p) => cercaNelTesto(str, { frasi: [], parole: [p] }).risultati.map((x) => x.percorso.split('/').pop());
  const a = cercaNelTesto(str, { frasi: [], parole: ['diagnostica'] }).risultati;
  assert(a.length === 1 && a[0].percorso.endsWith('sonda.mjs') && a[0].riga === 6, JSON.stringify(a.map((x) => [x.percorso, x.riga])));
  for (const p of ['parola_solo_nel_corpo', 'altra_parola_nel_corpo', 'corpo_sh', 'corpo_py', 'parola_nuda']) assert(cerca(p).length === 0, `trovata nel corpo: ${p}`);
  assert(cerca('cruscotto').includes('blocco.js'), 'intestazione a blocco non trovata');
});
test('mr trova: voce segnata «strumento», senza owner; --type strumento filtra', () => {
  const o = lancia(con, 'trova', 'sonda', '--senza-rinnovo', '--tutti');
  assert(o.status === 0 && /sonda\.mjs/.test(o.stdout) && /— strumento/.test(o.stdout) && !/owner \?/.test(o.stdout.split('\n').filter((l) => /sonda/.test(l) && /\*\*/.test(l)).join('\n')), o.stdout + o.stderr);
  const j = JSON.parse(lancia(con, 'trova', 'servizi', '--type', 'strumento', '--senza-rinnovo', '--json').stdout);
  assert(j.risultati.length >= 1 && j.risultati.every((x) => x.type === 'strumento'), JSON.stringify(j.risultati.map((x) => x.type)));
  const k = JSON.parse(lancia(con, 'trova', 'App', '--type', 'strumento', '--senza-rinnovo', '--json').stdout);
  assert(!k.risultati.some((x) => x.type !== 'strumento'), 'type non filtrato');
  const t = JSON.parse(lancia(con, 'trova', 'parola_solo_nel_corpo', '--senza-rinnovo', '--json').stdout);
  assert(!t.testo.risultati.length && !t.risultati.length, 'corpo del codice cercato');
});
test('intestazioneCodice: righe lette 60, commento al massimo 40 righe', () => {
  const t = intestazioneCodice(`${'// riga\n'.repeat(80)}x`);
  assert(t.righe.length === 40 && t.inizio === 1, String(t.righe.length));
  const tardi = intestazioneCodice(`${'\n'.repeat(70)}// troppo in basso\n`);
  assert(!tardi.righe.length, 'commento oltre la riga 60');
});

const ok = results.filter(Boolean).length;
console.log(`\nRisultato: ${ok}/${results.length} PASS\n`);
process.exitCode = ok === results.length ? 0 : 1;
