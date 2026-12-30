#!/usr/bin/env node
/**
 * test-pacchetto.mjs — 0.6-z60: la copia di MR dentro un'app, con pacchetto.json nella sua radice.
 * Si prova su una copia di tools/ in una cartella temporanea (pacchetto.json non si scrive mai nel repo).
 * Ogni MR_* va ignorata tranne casella, «solo i miei» e quella interna di --timeout; ~/.mr/config.json non
 * conta; la posta dell'app ha il segno dell'app e non è la posta di GL. Nomi inventati.
 */

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, realpathSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }
const write = (p, t) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-pacchetto-')));
const COPIA = join(tmp, 'app', 'mr');
// la copia di MR: tools/ senza il grafo (che ha CodeGraph) e senza .venv
cpSync(TOOLS, join(COPIA, 'tools'), { recursive: true, filter: (s) => !/\/tools\/grafo(\/|$)|\/\.venv(\/|$)/.test(s) });
const MR = join(COPIA, 'tools', 'mr', 'mr.mjs');
const DATI = join(tmp, 'app', 'dati');
const radice = join(DATI, 'radice');
const POSTA = join(DATI, 'posta');
write(join(radice, '_code/_arch/tool/posta/sessioni.tsv'), '# casella\tid\nalfa\tlocal_1\nbeta\tlocal_2\n');
write(join(POSTA, SEGNO()), '');
write(join(POSTA, 'alfa/nuovi/20261201-090000_beta_saluto-k7m2p9x4q1w8z5n3.md'), '# Saluto\n\nil melograno dell\'app\n');
function SEGNO() { return '.mr-posta-app'; }
const CONF = join(DATI, 'mr-config.json');
const accesa = (posta = POSTA) => ({ formato: 1, radice, percorsi: { posta }, posta: { ricerca: true, escluse: [], storia: [{ si: true, data: '2026-12-29T10:00:00+01:00', cartella: posta }] } });
write(CONF, JSON.stringify(accesa()));
const pacchetto = (d) => write(join(COPIA, 'pacchetto.json'), JSON.stringify(d));
pacchetto({ formato: 1, config: CONF, indice: join(DATI, 'indice'), uso: join(DATI, 'uso') });

// un'altra configurazione e un'altra posta, «di GL»: le variabili che le indicano non devono contare
const ALTRA = join(tmp, 'altra');
write(join(ALTRA, '_posta/alfa/nuovi/20261202-090000_beta_altro-a1b2.md'), '# Altro\n\nil melograno di fuori\n');
write(join(ALTRA, 'config.json'), JSON.stringify({ formato: 1, radice: ALTRA, posta: { ricerca: true, escluse: [], storia: [{ si: true, data: '2026-12-29', cartella: join(ALTRA, '_posta') }] } }));
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MR_')));
function mr(args, e = {}) {
  const r = spawnSync(process.execPath, [MR, ...args], { cwd: tmp, encoding: 'utf-8', env: { ...base, MR_CASELLA: 'alfa', ...e } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const cfg = (e) => { const r = mr(['config', '--json'], e); assert(r.code === 0, `exit ${r.code} ${r.err}`); return JSON.parse(r.out); };

console.log('\ntest-pacchetto.mjs\n');
test('con pacchetto.json: configurazione del pacchetto, ricerca accesa sulla posta dell\'app, indice e log fissati', () => {
  const c = cfg();
  assert(c.pacchetto === join(COPIA, 'pacchetto.json') && c.file === CONF && c.esplicito === false, JSON.stringify(c).slice(0, 300));
  assert(c.posta.ricerca === true && c.posta.cartella === POSTA, JSON.stringify(c.posta));
  const r = mr(['trova', '--posta', 'melograno', '--json']);
  assert(r.code === 0 && JSON.parse(r.out).risultati.length === 1, `exit ${r.code} ${r.err} ${r.out.slice(0, 200)}`);
  assert(existsSync(join(DATI, 'indice', 'INDICE_POSTA.tsv')), 'indice non nella cartella fissata');
});
test('ogni MR_* che sposta MR si ignora, una per una (config, radice, posta, sessioni, indice, uso, log)', () => {
  const vars = {
    MR_CONFIG: join(ALTRA, 'config.json'), MR_GL_ROOT: ALTRA, MR_POSTA_DIR: join(ALTRA, '_posta'), MR_SESSIONI_TSV: join(ALTRA, 'sessioni.tsv'),
    MR_INDICE_DIR: join(ALTRA, 'indice'), MR_USO_DIR: join(ALTRA, 'uso'), MR_LOG: '0', MR_AGENTI_TSV: join(ALTRA, 'a.tsv'),
    MR_INDICE_ARCH: join(ALTRA, 'i.md'), MR_REGISTRO_TSV: join(ALTRA, 'r.tsv'),
  };
  for (const [k, v] of Object.entries(vars)) {
    const c = cfg({ [k]: v });
    assert(c.file === CONF && c.posta.cartella === POSTA, `${k}: ${c.file} ${c.posta.cartella}`);
    assert(Object.values(c.valori).every((x) => x.fonte !== 'variabile' || x.variabile === 'MR_CASELLA'), `${k}: una variabile conta ancora`);
    const r = mr(['trova', '--posta', 'melograno', '--json'], { [k]: v });
    assert(r.code === 0 && !r.out.includes('di fuori') && JSON.parse(r.out).risultati.every((t) => t.hash !== 'a1b2'), `${k}: ${r.err}`);
  }
  assert(!existsSync(join(ALTRA, 'indice')) && !existsSync(join(ALTRA, 'uso')), 'scritto nella cartella indicata da una variabile');
});
test('restano la casella e «solo i miei»; --timeout funziona anche nella copia dell\'app', () => {
  assert(cfg({ MR_CASELLA: 'beta' }).valori.casella.valore === 'beta', 'casella');
  const sm = mr(['trova', '--posta', 'melograno', '--json'], { MR_POSTA_SOLO_MIEI: '1' });
  assert(sm.code === 0 && JSON.parse(sm.out).solo_miei === true, `solo i miei: ${sm.err}`);
  const r = mr(['config', '--json', '--timeout', '20000']);
  assert(r.code === 0 && JSON.parse(r.out).pacchetto, `--timeout: exit ${r.code} ${r.err}`);
});
test('posta dell\'app senza il segno dell\'app: spenta', () => {
  const senza = join(DATI, 'senza-segno');
  write(join(senza, 'alfa/nuovi/20261203-090000_beta_x-c3d4.md'), 'x\n');
  write(CONF, JSON.stringify(accesa(senza)));
  try {
    const c = cfg();
    assert(c.posta.ricerca === false && /non l'ha creata l'app/.test(c.posta.motivo), c.posta.motivo);
  } finally { write(CONF, JSON.stringify(accesa())); }
});
test('posta dell\'app che è, contiene o sta dentro la posta di GL: spenta', () => {
  const gl = join(userInfo().homedir, 'lavoro', '_posta');
  for (const cartella of [gl, join(gl, 'sotto'), join(userInfo().homedir, 'lavoro')]) {
    write(CONF, JSON.stringify(accesa(cartella)));
    const c = cfg();
    assert(c.posta.ricerca === false && /posta di GL/.test(c.posta.motivo), `${cartella}: ${c.posta.motivo}`);
  }
  write(CONF, JSON.stringify(accesa()));
});
test('pacchetto.json sbagliato: exit 2 con il motivo (formato, chiave sconosciuta, percorso relativo, JSON rotto)', () => {
  const buono = { formato: 1, config: CONF, indice: join(DATI, 'indice'), uso: join(DATI, 'uso') };
  for (const [d, re] of [[{ ...buono, formato: 2 }, /formato/], [{ ...buono, rete: 'x' }, /chiave sconosciuta/], [{ ...buono, indice: 'indice' }, /assoluto/]]) {
    pacchetto(d);
    const r = mr(['config', '--json']);
    assert(r.code === 2 && re.test(r.err), `${JSON.stringify(d).slice(0, 60)}: exit ${r.code} ${r.err}`);
  }
  write(join(COPIA, 'pacchetto.json'), '{rotto');
  assert(mr(['config']).code === 2, 'JSON rotto');
  pacchetto(buono);
});
test('Z1: con MR_PACCHETTO il pacchetto ci deve essere; un collegamento, anche rotto, è sempre exit 2', () => {
  const P = join(COPIA, 'pacchetto.json');
  assert(cfg({ MR_PACCHETTO: '1' }).file === CONF, 'con il pacchetto e MR_PACCHETTO');
  const buono = { formato: 1, config: CONF, indice: join(DATI, 'indice'), uso: join(DATI, 'uso') };
  rmSync(P);
  try {
    for (const v of ['1', 'si', 'true']) {
      const r = mr(['posta', 'apri', 'k7m2'], { MR_PACCHETTO: v });
      assert(r.code === 2 && /MR_PACCHETTO chiede/.test(r.err), `MR_PACCHETTO=${v}: exit ${r.code} ${r.err}`);
    }
    write(join(DATI, 'pacchetto-vero.json'), JSON.stringify(buono));
    symlinkSync(join(DATI, 'pacchetto-vero.json'), P);
    let r = mr(['config', '--json']);
    assert(r.code === 2 && /non è un file normale/.test(r.err), `collegamento: exit ${r.code} ${r.err}`);
    rmSync(P); symlinkSync(join(DATI, 'non-esiste.json'), P);
    r = mr(['config', '--json'], { MR_PACCHETTO: '1' });
    assert(r.code === 2 && /non è un file normale/.test(r.err), `collegamento rotto: exit ${r.code} ${r.err}`);
    r = mr(['config', '--json']);
    assert(r.code === 2, `collegamento rotto senza MR_PACCHETTO: exit ${r.code}`);
  } finally { rmSync(P, { force: true }); pacchetto(buono); }
});
// MR prende la home dall'utente del sistema, non da HOME: Z2 e Z3 usano i percorsi veri di GL, solo in lettura
const CASA = userInfo().homedir;
const GLV = join(CASA, 'lavoro');
test('Z2: con il pacchetto la configurazione e la radice ci devono essere, e la radice non è GL', () => {
  try {
    const { radice: _r, ...senza } = accesa();
    for (const [d, re] of [[senza, /radice» è obbligatoria/], [{ ...accesa(), radice: join(GLV, 'sotto') }, /non può essere GL/], [{ ...accesa(), radice: dirname(GLV) }, /non può essere GL/], [{ ...accesa(), radice: GLV }, /non può essere GL/]]) {
      write(CONF, JSON.stringify(d));
      const r = mr(['config', '--json']);
      assert(r.code === 2 && re.test(r.err), `${d.radice}: exit ${r.code} ${r.err}`);
    }
    rmSync(CONF);
    const r = mr(['config', '--json']);
    assert(r.code === 2 && /non esiste/.test(r.err), `configurazione mancante: exit ${r.code} ${r.err}`);
  } finally { write(CONF, JSON.stringify(accesa())); }
});
test('Z3: una radice dietro un collegamento verso una sottocartella di GL è GL, anche se la cartella non c\'è ancora (special)', () => {
  const sotto = join(GLV, '_code');
  if (!existsSync(sotto)) { console.log('     (qui non c\'è GL, saltato)'); return; }
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'mr-link-')));
  const link = join(base, 'scorciatoia');
  symlinkSync(sotto, link);
  try {
    for (const radice of [link, join(link, 'nuova'), join(link, 'nuova', 'ancora')]) {
      write(CONF, JSON.stringify({ ...accesa(), radice }));
      const r = mr(['config', '--json']);
      assert(r.code === 2 && /non può essere GL/.test(r.err), `${radice}: exit ${r.code} ${r.err}`);
    }
  } finally { write(CONF, JSON.stringify(accesa())); rmSync(base, { recursive: true, force: true }); }
});
test('Z3: la posta di GL scritta con un altro nome (maiuscole, /System/Volumes/Data) resta la posta di GL', () => {
  const gl = join(GLV, '_posta');
  const nomi = existsSync(gl) ? [join(CASA, GLV.slice(CASA.length + 1).toLowerCase(), '_POSTA'), `/System/Volumes/Data${gl}`].filter((n) => existsSync(n)) : [];
  try {
    for (const cartella of nomi) {
      write(CONF, JSON.stringify(accesa(cartella)));
      const c = cfg();
      assert(c.posta.ricerca === false && /posta di GL/.test(c.posta.motivo), `${cartella}: ${c.posta.motivo}`);
    }
    if (!nomi.length) console.log('     (Z3: qui non c\'è la posta di GL, provato solo il resto)');
  } finally { write(CONF, JSON.stringify(accesa())); }
});
test('senza pacchetto.json la copia si comporta come MR di sempre (MR_CONFIG conta)', () => {
  rmSync(join(COPIA, 'pacchetto.json'));
  const c = cfg({ MR_CONFIG: join(ALTRA, 'config.json') });
  assert(c.pacchetto === null && c.file === join(ALTRA, 'config.json') && c.esplicito === true, JSON.stringify(c).slice(0, 200));
});
rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\nRisultato: ${ok}/${results.length} ${ok === results.length ? 'PASS' : 'FAIL'}`);
process.exitCode = ok === results.length ? 0 : 1;
