/**
 * registro-uso.mjs — conteggi locali d'uso degli strumenti di MR (0.6-z41).
 *
 * SECONDA ECCEZIONE alla regola «nessuno scrive su disco senza --write» (il maintainer, 11/12, valida dal
 * merge; la prima è la rigenerazione dell'indice da `mr trova`). Ogni invocazione di un comando MR
 * incrementa UNA riga di `~/.mr/uso/AAAA-MM.tsv` (cartella `MR_USO_DIR`, per i test):
 *
 *   giorno<TAB>comando<TAB>casella<TAB>n        (giorno UTC, come `uso.mjs --dettaglio`)
 *
 * `mr trova` senza risultati conta anche una riga `trova-vuota` (0.6-z48); `mr trova --posta` conta anche
 * `trova-posta` (0.6-z50).
 * Mai argomenti, path, parole cercate o output. Casella: `MR_CASELLA`, altrimenti il nome della cartella
 * radice del repo git corrente (solo basename), altrimenti `-`; solo [A-Za-z0-9._-], al massimo 40.
 * Cartella 700, file 600 (anche se esistono già più larghi). Nessun log dalla cartella di IUD;
 * `MR_LOG=0` spegne tutto. Ogni errore è silenzioso: exit code e output del comando non cambiano mai.
 * Lettura-incremento-riscrittura con file temporaneo e rename: due invocazioni davvero simultanee
 * possono perdere un conteggio (accettato: è un indicatore, non un registro contabile).
 */
import { mkdirSync, chmodSync, readFileSync, writeFileSync, renameSync, unlinkSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { percorsoIUD } from './iud.mjs';

export const COMANDI_USO = ['claims', 'scan', 'impact', 'verify', 'trova', 'trova-vuota', 'trova-posta', 'indice', 'vivi', 'env', 'stato', 'date', 'rivisto', 'remap', 'coverage', 'suggest-links', 'giro', 'validate', 'config', 'posta'];

export function cartellaUso() {
  return process.env.MR_USO_DIR || join(homedir(), '.mr', 'uso');
}

export function pulisciCasella(s) {
  const t = String(s ?? '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 40);
  return t || '-';
}

function casellaCorrente() {
  const env = process.env.MR_CASELLA;
  if (env && env.trim()) return pulisciCasella(env.trim());
  try {
    const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf-8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
    const top = r.status === 0 ? r.stdout.trim() : '';
    if (top) return pulisciCasella(top.split('/').pop());
  } catch { /* nessun git: casella «-» */ }
  return '-';
}

function nellaCartellaIUD() {
  const cwd = process.cwd();
  let reale = cwd;
  try { reale = realpathSync(cwd); } catch { /* ignora */ }
  return percorsoIUD(cwd) || percorsoIUD(reale) || percorsoIUD(reale, realpathSync(homedir()));
}

/** Conta un'invocazione di `comando`. Non lancia mai, non scrive mai su stdout/stderr. */
export function contaUso(comando) {
  let tmp = null;
  try {
    if (process.env.MR_LOG === '0') return;
    if (!COMANDI_USO.includes(comando)) return;
    if (nellaCartellaIUD()) return;
    const dir = cartellaUso();
    const now = new Date();
    const giorno = now.toISOString().slice(0, 10);
    const casella = casellaCorrente();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const file = join(dir, `${giorno.slice(0, 7)}.tsv`);
    let righe = [];
    try { righe = readFileSync(file, 'utf-8').split('\n').filter(Boolean); } catch { /* file nuovo */ }
    const chiave = `${giorno}\t${comando}\t${casella}\t`;
    let trovata = false;
    righe = righe.map((r) => {
      if (!r.startsWith(chiave)) return r;
      const n = Number(r.slice(chiave.length));
      trovata = true;
      return chiave + (Number.isInteger(n) && n >= 0 ? n + 1 : 1);
    });
    if (!trovata) righe.push(chiave + '1');
    tmp = join(dir, `.${giorno.slice(0, 7)}.${process.pid}.tmp`);
    writeFileSync(tmp, righe.join('\n') + '\n', { encoding: 'utf-8', mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
    tmp = null;
    chmodSync(file, 0o600);
  } catch {
    if (tmp) { try { unlinkSync(tmp); } catch { /* ignora */ } }
  }
}

/** Legge i conteggi degli ultimi `mesi` mesi (sola lettura). Ritorna [{giorno, comando, casella, n}]. */
export function leggiUso(mesi = 1, dir = cartellaUso()) {
  const out = [];
  let nomi = [];
  try { nomi = readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.tsv$/.test(f)).sort().slice(-Math.max(1, mesi)); } catch { return out; }
  for (const f of nomi) {
    let t = '';
    try { t = readFileSync(join(dir, f), 'utf-8'); } catch { continue; }
    for (const r of t.split('\n')) {
      const [giorno, comando, casella, n] = r.split('\t');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno || '') || !comando || !casella || !/^\d+$/.test(n || '')) continue;
      out.push({ giorno, comando, casella, n: Number(n) });
    }
  }
  return out;
}
