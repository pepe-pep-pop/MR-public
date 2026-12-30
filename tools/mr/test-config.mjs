#!/usr/bin/env node
/**
 * test-config.mjs — file di configurazione di MR (docs/configurazione.md, piano spike W53).
 *
 * Tutto in una cartella temporanea: radice finta, sessioni e posta finte, MR_CONFIG verso file finti,
 * MR_USO_DIR e MR_INDICE_DIR temporanei. Nessun ~/.mr/config.json vero viene letto: ogni prova imposta
 * MR_CONFIG, tranne quella della compatibilità, che toglie dall'ambiente le variabili MR_*.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MR = join(dirname(fileURLToPath(import.meta.url)), 'mr.mjs');
const results = [];
function test(name, fn) {
  try {
    fn();
    results.push(true);
    console.log(`  ✅ ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  ❌ ${name}\n     ${err.message}`);
  }
}
function assert(c, m) {
  if (!c) throw new Error(m);
}
const write = (p, t) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };

console.log('\ntest-config.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-config-')));
const radice = join(tmp, 'radice');
write(join(radice, '_code/_arch/tool/posta/sessioni.tsv'), '# casella\tid\nalfa\tlocal_1\nbeta\tlocal_2\n');
write(join(radice, '_posta/alfa/nuovi/20261201-090000_beta_saluto-a1b2.md'), '# Saluto\n\nil melograno è pronto\n');
const uso = join(tmp, 'uso');
const indice = join(tmp, 'indice');
// ambiente pulito: niente variabili MR_* ereditate, tranne quelle che ogni prova mette
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MR_')));
const conf = (nome, dati) => { const f = join(tmp, nome); write(f, typeof dati === 'string' ? dati : JSON.stringify(dati)); return f; };
function mr(args, e = {}) {
  // ogni prova è una sessione con la sua casella (alfa, salvo dove si dice): la casella non viene mai dal file
  const r = spawnSync(process.execPath, [MR, ...args], { cwd: tmp, encoding: 'utf-8', env: { ...base, MR_CASELLA: 'alfa', MR_USO_DIR: uso, MR_INDICE_DIR: indice, MR_LOG: '0', ...e } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const cfgJson = (e) => { const r = mr(['config', '--json'], e); assert(r.code === 0, `exit ${r.code} ${r.err}`); return JSON.parse(r.out); };

write(join(radice, '_posta/esclusa/nuovi/20261202-090000_beta_privato-b2c3.md'), '# Privato\n\nil melograno per la casella esclusa\n');
const POSTA = join(radice, '_posta');
const si = (cartella = POSTA) => ({ si: true, data: '2026-12-29T10:00:00+01:00', cartella });
const accesa = (extra = {}) => ({ formato: 1, radice, posta: { ricerca: true, escluse: ['esclusa'], storia: [si()], ...extra } });
const FILE = conf('config.json', accesa());

test('config --json: contratto z55; con il file la radice decide i 6 percorsi, fonte «file»', () => {
  const c = cfgJson({ MR_CONFIG: FILE });
  assert(c.formato === 1 && c.command === 'config' && c.esiste && c.esplicito, JSON.stringify(c).slice(0, 200));
  assert(c.valori.radice.valore === radice && c.valori.radice.fonte === 'file', JSON.stringify(c.valori.radice));
  assert(c.valori['percorsi.sessioni'].valore === join(radice, '_code/_arch/tool/posta/sessioni.tsv') && c.valori['percorsi.sessioni'].fonte === 'file' && c.valori['percorsi.sessioni'].esiste, JSON.stringify(c.valori['percorsi.sessioni']));
  assert(c.valori['percorsi.posta'].valore === join(radice, '_posta'), c.valori['percorsi.posta'].valore);
  assert(c.mancanti.join() === 'percorsi.indice_workspace,percorsi.agenti,percorsi.registro_repo', c.mancanti.join());
  assert(c.caselle.join() === 'alfa,beta' && c.casella_valida && c.posta.ricerca === true, JSON.stringify(c));
});
test('precedenza: la variabile vince sul file, il file sul default', () => {
  const c = cfgJson({ MR_CONFIG: FILE, MR_CASELLA: 'beta', MR_POSTA_DIR: join(tmp, 'altra-posta') });
  assert(c.valori.casella.valore === 'beta' && c.valori.casella.fonte === 'variabile', JSON.stringify(c.valori.casella));
  assert(c.valori['percorsi.posta'].fonte === 'variabile' && !c.valori['percorsi.posta'].esiste, JSON.stringify(c.valori['percorsi.posta']));
  assert(c.valori['percorsi.sessioni'].fonte === 'file', 'sessioni dal file');
});
test('percorsi: relativi alla radice, assoluti come sono, ~ è la home', () => {
  const f = conf('c-percorsi.json', { formato: 1, radice, percorsi: { sessioni: 'altrove/s.tsv', posta: join(tmp, 'p'), agenti: '~/a.tsv' } });
  const c = cfgJson({ MR_CONFIG: f });
  assert(c.valori['percorsi.sessioni'].valore === join(radice, 'altrove/s.tsv'), c.valori['percorsi.sessioni'].valore);
  assert(c.valori['percorsi.posta'].valore === join(tmp, 'p'), c.valori['percorsi.posta'].valore);
  assert(c.valori['percorsi.agenti'].valore.endsWith('/a.tsv') && !c.valori['percorsi.agenti'].valore.includes('~'), c.valori['percorsi.agenti'].valore);
});
test('trova --posta: accesa con ricerca, escluse e un sì per questa cartella; la casella esclusa non si cerca (S5)', () => {
  const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: FILE });
  assert(r.code === 0 && /posta: 1 di 1/.test(r.out) && !r.out.includes('esclusa'), `exit ${r.code} ${r.out} ${r.err}`);
});
test('trova --posta spenta (exit 2, niente indice), con il motivo: S3, S5, ricerca false o assente, ultimo no', () => {
  const casi = [
    ['c-no.json', accesa({ ricerca: false }), /posta\.ricerca non è true/],
    ['c-senza.json', { formato: 1, casella: 'alfa', radice }, /posta\.ricerca non è true/],
    ['c-escluse.json', { formato: 1, casella: 'alfa', radice, posta: { ricerca: true, storia: [si()] } }, /manca posta\.escluse/],
    ['c-ultimo-no.json', accesa({ storia: [si(), { si: false, data: '2026-12-30', cartella: POSTA }] }), /ultima voce di posta\.storia non è un sì/],
    ['c-altra.json', accesa({ storia: [si(join(tmp, 'altra-posta'))] }), /serve un sì nuovo/],
  ];
  for (const [nome, dati, re] of casi) {
    const ind = join(tmp, `indice-${nome}`);
    const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: conf(nome, dati), MR_INDICE_DIR: ind });
    assert(r.code === 2 && /ricerca nei messaggi degli agenti spenta/.test(r.err) && re.test(r.err) && !r.out.includes('melograno') && !existsSync(join(ind, 'INDICE_POSTA.tsv')), `${nome}: exit ${r.code} ${r.err}`);
  }
});
test('S3: il sì vale per la cartella vera, dopo i collegamenti; MR_POSTA_DIR verso un\'altra cartella lo spegne', () => {
  const link = join(tmp, 'posta-link');
  symlinkSync(POSTA, link);
  const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: conf('c-link.json', accesa({ storia: [si(link)] })) });
  assert(r.code === 0, `collegamento alla stessa cartella: exit ${r.code} ${r.err}`);
  const altra = join(tmp, 'altra');
  mkdirSync(join(altra, 'alfa/nuovi'), { recursive: true });
  const b = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: FILE, MR_POSTA_DIR: altra });
  assert(b.code === 2 && /serve un sì nuovo/.test(b.err), `exit ${b.code} ${b.err}`);
});
test('S2: un file da MR_CONFIG non accende la ricerca su una posta fuori dalla cartella temporanea', () => {
  const vera = '/percorso-che-non-esiste/_posta';
  const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: conf('c-vera.json', accesa({ storia: [si(vera)] })), MR_POSTA_DIR: vera });
  assert(r.code === 2 && /non accende la ricerca sulla posta vera/.test(r.err), `exit ${r.code} ${r.err}`);
});
test('S2 e T2: con TMPDIR sulla home, o HOME finta, MR_CONFIG non accende la posta vera (sulla posta vera vale solo il file della persona)', () => {
  const casa = userInfo().homedir;
  const vera = join(casa, 'percorso-che-non-esiste-mr-test', '_posta');
  const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: conf('c-home.json', accesa({ storia: [si(vera)] })), MR_POSTA_DIR: vera, TMPDIR: casa });
  assert(r.code === 2 && /non accende la ricerca sulla posta vera/.test(r.err), `TMPDIR: exit ${r.code} ${r.err}`);
  const finta = join(tmp, 'casa-finta');
  write(join(finta, '.mr/config.json'), JSON.stringify(accesa()));
  const c = cfgJson({ HOME: finta });
  assert(c.file === join(casa, '.mr', 'config.json'), `HOME finta non porta un altro file: ${c.file}`);
});
test('la casella è della sessione: due sessioni leggono ognuna i testi suoi; senza MR_CASELLA nessun testo; «casella» nel file si ignora', () => {
  write(join(radice, '_code/_arch/tool/posta/sessioni.tsv'), '# casella\tid\nalfa\tlocal_1\nbeta\tlocal_2\n');
  write(join(POSTA, 'beta/nuovi/20261203-090000_alfa_per-beta-c4d5.md'), '# Per beta\n\nil melograno di beta\n');
  write(join(POSTA, 'alfa/letti/20261204-090000_gamma_per-alfa-e6f7.md'), '# Da gamma\n\nil melograno da gamma\n');
  const f = conf('c-casella.json', { ...accesa(), casella: 'alfa' });
  const per = (c) => { const r = mr(['trova', '--posta', 'melograno', '--json'], { MR_CONFIG: f, MR_CASELLA: c }); assert(r.code === 0, `${c}: exit ${r.code} ${r.err}`); return JSON.parse(r.out); };
  const a = per('alfa');
  const b = per('beta');
  assert(a.casella === 'alfa' && b.casella === 'beta', `${a.casella} ${b.casella}`);
  // propri = ricevuti o mandati dalla sessione. Il messaggio di gamma ad alfa è di alfa, non di beta
  const propri = (x) => x.risultati.filter((t) => t.proprio).map((t) => `${t.casella}←${t.mittente}`).sort().join();
  assert(propri(a) === 'alfa←beta,alfa←gamma,beta←alfa' && propri(b) === 'alfa←beta,beta←alfa', `${propri(a)} | ${propri(b)}`);
  const altruiB = b.risultati.filter((t) => !t.proprio);
  assert(altruiB.length === 1 && altruiB[0].mittente === 'gamma' && altruiB[0].riga === undefined && altruiB[0].chiedi_a === 'alfa', JSON.stringify(altruiB));
  const n = mr(['trova', '--posta', 'melograno', '--json'], { MR_CONFIG: f, MR_CASELLA: '' });
  assert(n.code === 2 && /serve MR_CASELLA/.test(n.err) && n.out.indexOf('riga') === -1, `senza casella: exit ${n.code} ${n.err}`);
  const c = mr(['config', '--json'], { MR_CONFIG: f, MR_CASELLA: '' });
  assert(/«casella» si ignora/.test(c.err) && JSON.parse(c.out).valori.casella.valore === null, c.err);
  rmSync(join(POSTA, 'beta'), { recursive: true, force: true });
  rmSync(join(POSTA, 'alfa/letti'), { recursive: true, force: true });
});
test('N2: mr lanciato attraverso un collegamento risponde (prima usciva con 0 senza fare niente)', () => {
  const l = join(tmp, 'mr-link.mjs');
  symlinkSync(MR, l);
  const r = spawnSync(process.execPath, [l, 'config', '--json'], { cwd: tmp, encoding: 'utf-8', env: { ...base, MR_LOG: '0', MR_CONFIG: FILE } });
  assert(r.status === 0 && JSON.parse(r.stdout).formato === 1, `exit ${r.status} «${r.stdout.slice(0, 80)}»`);
});
test('escluse senza maiuscole; un nome che non è una casella della posta dà un avviso in mr config', () => {
  const f = conf('c-maiuscole.json', accesa({ escluse: ['ESCLUSA', 'refuso'] }));
  const r = mr(['trova', '--posta', 'melograno', '--json'], { MR_CONFIG: f, MR_INDICE_DIR: join(tmp, 'ind-maiuscole') });
  assert(r.code === 0 && JSON.parse(r.out).risultati.every((t) => t.casella !== 'esclusa'), `exit ${r.code} ${r.out.slice(0, 200)}`);
  const c = cfgJson({ MR_CONFIG: f });
  assert(c.posta.escluse.join() === 'esclusa,refuso' && c.posta.escluse_ignote.join() === 'refuso', JSON.stringify(c.posta));
  assert(/refuso non è una casella della posta/.test(mr(['config'], { MR_CONFIG: f }).out), 'avviso nel testo');
});
test('S6: tipi stretti in posta → exit 2', () => {
  for (const [nome, posta, re] of [
    ['t-ricerca.json', { ricerca: 'false' }, /posta\.ricerca» deve essere true o false/],
    ['t-storia.json', { ricerca: true, storia: [{ si: 'sì', data: 'x', cartella: POSTA }] }, /posta\.storia\[0\]\.si/],
    ['t-cartella.json', { ricerca: true, storia: [{ si: true, data: 'x' }] }, /posta\.storia\[0\]\.cartella/],
    ['t-escluse.json', { ricerca: true, escluse: 'ottavia' }, /posta\.escluse» deve essere un elenco/],
  ]) {
    const r = mr(['config'], { MR_CONFIG: conf(nome, { formato: 1, radice, posta }) });
    assert(r.code === 2 && re.test(r.err), `${nome}: exit ${r.code} ${r.err}`);
  }
});
test('S4: mr config dice dov\'è l\'indice della posta (INDICE_POSTA.tsv) e se c\'è ancora con la ricerca spenta', () => {
  const ind = join(tmp, 'indice-s4');
  mr(['trova', '--posta', 'melograno'], { MR_CONFIG: FILE, MR_INDICE_DIR: ind });
  assert(existsSync(join(ind, 'INDICE_POSTA.tsv')), 'indice fatto con la ricerca accesa');
  const c = cfgJson({ MR_CONFIG: conf('c-s4.json', accesa({ ricerca: false })), MR_INDICE_DIR: ind });
  assert(c.posta.ricerca === false && c.posta.indice === join(ind, 'INDICE_POSTA.tsv') && c.posta.indice_presente === true, JSON.stringify(c.posta));
  const t = mr(['config'], { MR_CONFIG: conf('c-s4.json', accesa({ ricerca: false })), MR_INDICE_DIR: ind });
  assert(/ancora presente con la ricerca spenta: .*INDICE_POSTA\.tsv \(va nel Cestino\)/.test(t.out), t.out);
});
test('condizione di arch: MR_CONFIG verso un file che manca, anche con MR_CASELLA valida → posta spenta, exit 2', () => {
  const r = mr(['trova', '--posta', 'melograno'], { MR_CONFIG: join(tmp, 'non-c-e.json'), MR_CASELLA: 'alfa', MR_GL_ROOT: radice, MR_SESSIONI_TSV: join(radice, '_code/_arch/tool/posta/sessioni.tsv'), MR_POSTA_DIR: join(radice, '_posta') });
  assert(r.code === 2 && /spenta \(MR_CONFIG indica .*non-c-e\.json, che non esiste\)/.test(r.err), `exit ${r.code} ${r.err}`);
  const c = cfgJson({ MR_CONFIG: join(tmp, 'non-c-e.json') });
  assert(!c.esiste && c.esplicito && c.posta.ricerca === false, JSON.stringify(c.posta));
});
test('S1: senza file e senza MR_CONFIG la posta resta spenta, anche con MR_CASELLA valida; il resto come prima', () => {
  // il file di default sta nella home dell'utente del sistema (userInfo, non HOME): se chi lancia i test ne
  // ha uno, questa prova non si può fare senza toccarlo, e si salta dicendolo
  const vero = join(userInfo().homedir, '.mr', 'config.json');
  if (existsSync(vero)) { console.log(`     (saltata: esiste ${vero})`); return; }
  const r = mr(['trova', '--posta', 'melograno'], { MR_SESSIONI_TSV: join(radice, '_code/_arch/tool/posta/sessioni.tsv'), MR_POSTA_DIR: POSTA });
  assert(r.code === 2 && /spenta \(nessun file di configurazione\)/.test(r.err), `exit ${r.code} ${r.err}`);
  const c = cfgJson({});
  assert(!c.esiste && !c.esplicito && c.valori.radice.fonte === 'default' && c.valori['percorsi.posta'].fonte === 'default', JSON.stringify(c.valori.radice));
});
test('errori: JSON rotto, formato sconosciuto, tipo sbagliato → exit 2 su ogni comando, con il percorso', () => {
  for (const [nome, testo, re] of [
    ['rotto.json', '{ formato: 1', /non è JSON valido/],
    ['f2.json', JSON.stringify({ formato: 2 }), /formato 2, questa versione di MR legge solo il formato 1/],
    ['senza-formato.json', JSON.stringify({ casella: 'alfa' }), /formato undefined/],
    ['tipo.json', JSON.stringify({ formato: 1, posta: { ricerca: 'sì' } }), /posta\.ricerca» deve essere true o false/],
    ['lista.json', '[1]', /deve contenere un oggetto JSON/],
  ]) {
    const f = conf(nome, testo);
    for (const args of [['config'], ['trova', 'melograno'], ['impact', '--staged'], ['impact', '--staged', '--riga', '--json']]) {
      const r = mr(args, { MR_CONFIG: f });
      assert(r.code === 2 && re.test(r.err) && r.err.includes(nome), `${nome} ${args.join(' ')}: exit ${r.code} ${r.err}`);
    }
  }
});
test('hook: con un file rotto impact --riga senza --json resta in silenzio con exit 0; con --json exit 2', () => {
  const f = conf('rotto-hook.json', '{ rotto');
  const a = mr(['impact', 'HEAD', '--riga'], { MR_CONFIG: f });
  assert(a.code === 0 && a.out === '' && a.err === '', `exit ${a.code} «${a.out}» «${a.err}»`);
  const b = mr(['impact', 'HEAD', '--riga', '--json'], { MR_CONFIG: f });
  assert(b.code === 2, `exit ${b.code}`);
});
test('chiave sconosciuta: avviso su stderr, si va avanti', () => {
  const f = conf('extra.json', { formato: 1, radice, nuova: 1, posta: { ricerca: false, altro: 1 }, percorsi: { strano: 'x' } });
  const r = mr(['config', '--json'], { MR_CONFIG: f });
  assert(r.code === 0 && /chiave sconosciuta «nuova»/.test(r.err) && /«posta\.altro»/.test(r.err) && /«percorsi\.strano»/.test(r.err), r.err);
  assert(JSON.parse(r.out).avvisi.length === 3, r.out);
});
test('log_uso false: nessun log d\'uso, anche senza MR_LOG', () => {
  const dir = join(tmp, 'uso-spento');
  const f = conf('log.json', { formato: 1, radice, log_uso: false });
  const env = { MR_CONFIG: f, MR_USO_DIR: dir };
  const r = spawnSync(process.execPath, [MR, 'config'], { cwd: tmp, encoding: 'utf-8', env: { ...base, MR_INDICE_DIR: indice, ...env } });
  assert(r.status === 0 && !existsSync(dir), `uso scritto: ${existsSync(dir) ? readdirSync(dir) : ''}`);
  const acceso = join(tmp, 'uso-acceso');
  spawnSync(process.execPath, [MR, 'config'], { cwd: tmp, encoding: 'utf-8', env: { ...base, MR_INDICE_DIR: indice, MR_CONFIG: FILE, MR_USO_DIR: acceso } });
  assert(existsSync(acceso), 'con log_uso assente il log a soli conteggi resta acceso');
});
test('--timeout: il processo figlio vede la stessa configurazione', () => {
  const r = mr(['config', '--json', '--timeout', '20000'], { MR_CONFIG: FILE });
  const c = JSON.parse(r.out);
  assert(r.code === 0 && c.valori.radice.valore === radice && c.posta.ricerca === true, r.out.slice(0, 200));
});
test('MR legge e basta: il file non cambia, nessun file scritto accanto', () => {
  const prima = readdirSync(tmp).sort().join();
  mr(['config'], { MR_CONFIG: FILE });
  mr(['trova', '--posta', 'melograno'], { MR_CONFIG: FILE });
  assert(readdirSync(tmp).sort().join() === prima, `${prima} → ${readdirSync(tmp).sort().join()}`);
});

rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\nRisultato: ${ok}/${results.length} ${ok === results.length ? 'PASS' : 'FAIL'}`);
process.exitCode = ok === results.length ? 0 : 1;
