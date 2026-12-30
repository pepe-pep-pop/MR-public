---
mr_version: '0.6'
id: mr/tools-mr-readme
title: "mr — collegamento codice ↔ documentazione"
type: reference
owner: rnd
status: active
created: '2026-10-03'
last_updated: '2026-11-14'
depends_on:
  - id: mr/formato-v06-delta
    reason: "descrive i comandi del formato 0.6 (code_refs, ancore)"
---

# mr — collegamento codice ↔ documentazione (v0.6)

Comando Node per le fasi 0.6-a, b e c del PRD
`PRD_MR_v0.6_codice-doc.md` (requisiti interni, non pubblicati). Nessuna rete, nessun LLM.
`claims`, `scan` e `impact` sono **sempre in sola lettura**; `verify`, `suggest-links` e `remap`
scrivono **solo con `--write` e solo nei doc indicati**, mai nel codice. Un'unica dipendenza: `yaml`
(`npm ci --prefix tools/mr`).

```bash
node tools/mr/mr.mjs claims <doc|dir> [...] [flag]   # affermazioni del doc verificate sul codice (R5)
node tools/mr/mr.mjs scan   <doc|dir> [...] [flag]   # claims + deriva dei code_refs e delle ancore (R1-R4)
node tools/mr/mr.mjs impact <commit|a..b|--staged|path> [--docs <dir>] [--fail]   # doc da ricontrollare (R6)
node tools/mr/mr.mjs impact <commit|a..b|--staged> --riga [--json]   # al massimo una riga per l'hook, filtro stretto (0.6-z49); exit sempre 0
node tools/mr/mr.mjs verify <doc>[#sezione] [--write]   # codice e diff dei link; --write aggiorna verified (R7)
node tools/mr/mr.mjs suggest-links <doc|dir> [--write]  # ancore proposte, alla funzione (R8)
node tools/mr/mr.mjs remap <doc|dir> [--commit-map <f>] [--write] [--accept-fallback]   # dopo filter-repo (A16)
node tools/mr/mr.mjs coverage [<repo>] [--docs <dir>]   # punti d'ingresso che nessun doc cita (R9)
node tools/mr/mr.mjs env [<repo>] [--docs <dir>] [--rev <c>] [--fail]   # variabili lette dal codice ↔ elenchi (0.6-z9)
node tools/mr/mr.mjs stato [<repo>] [--rev <c>] [--indice <f>]        # onboarding: livello, cosa manca, prossimo passo (0.6-z11)
node tools/mr/mr.mjs indice [--write] [--indice <f>] [--ignore-dir <d>]  # indice dei doc dei workspace (0.6-z17)
node tools/mr/mr.mjs trova <parole|id> [--owner o] [--type t] [--repo r] [--max n] [--testo] [--tutti] [--parole] [--senza-rinnovo] [--json]  # ricerca nell'indice, in prova (0.6-z17), corta dalla 0.6-z48; indice più vecchio di un giorno rigenerato (0.6-z24)
MR_CASELLA=<casella> node tools/mr/mr.mjs trova <parole|id> --posta [--tutti] [--senza-rinnovo] [--json]  # posta degli agenti, solo su richiesta (0.6-z50)
node tools/mr/uso.mjs [--settimane n] [--tsv]                          # uso di MR a settimana dai transcript (0.6-z17)
node tools/mr/uso.mjs --log [--mesi n]                              # totali dal log locale ~/.mr/uso/ per comando, casella e giorno (0.6-z41)
```

Formati: `--format md|json`, e per `claims`/`scan` anche `--format segnalazione` (R11): una
segnalazione `doc-stale` per doc nel formato del template di `_arch`, su stdout, con path:riga e
commit che ha causato ogni segnale (nota A20). `mr` non scrive in `_arch`: il file lo apre arch.

Flag comuni: `--rev <commit>` (doc e codice letti a quel commit, senza checkout),
`--code-repo <dir>` (ripetibile), `--code-rev <c>`, `--ignore-file <f>`, `--format md|json`,
`--all`; per `scan`, `--subjects` (oggetto dei commit).
**MR segnala, non blocca (0.6-z10).** Ogni report in markdown comincia con una riga che lo dice: la
task in corso viene prima, subito solo per dati personali o segreti in chiaro, o per un doc che la
propria modifica ha reso falso. Nelle segnalazioni `Severita` è diventato **`Peso`** (alto, medio,
basso: quanto lavoro chiede il doc) con accanto **`Quando:`** dopo la task in corso.
Exit code (R11, 0.6-z10; 0.6-z55): `0` anche con segnali, senza risultati o troncato · `1` solo con `--fail`
(claims, scan, impact, env, stato) · `2` argomenti non validi, path o commit non trovato, ricerca rifiutata ·
`3` guasto interno di MR (con `--json` anche un JSON con `errore`). `verify` e `remap` danno ancora `1` se
restano link non verificabili o non risolti.

**Contratto della riga di comando (0.6-z55),** per chi chiama MR da programma (un harness di agenti), su tutti i comandi:
- ogni uscita `--json` ha in testa `formato` (oggi `1`): un cambio incompatibile alza il numero e si annuncia
  nelle note di rilascio;
- `--max-righe <n>`: nessun elenco del JSON oltre `n` voci, a qualunque profondità; nessuna uscita testo oltre
  `n` righe (l'ultima dice quante ne mancano). Se taglia, il JSON ha `troncato: true`, `mancanti: <voci tolte>`,
  `motivo: "max-righe"`; se non taglia, l'uscita è identica a senza;
- `--timeout <ms>` (da 1 a 600000): il comando gira in un processo figlio, fermato allo scadere. Exit `0` e
  `troncato: true`, `mancanti: null`, `motivo: "timeout"`; testo: una riga; `impact --riga` senza `--json`:
  niente. Non si usa con `--write`. Il log d'uso lo conta il figlio, una volta sola. Un figlio fermato da fuori
  (kill, memoria finita) è un guasto, exit `3`, non un timeout. Se si ferma il padre, il figlio va avanti: il
  gruppo di processi lo deve fermare chi chiama;
- per i test: `MR_PROVA_GUASTO=<comando>` (o `impact --riga`) simula un guasto, `MR_PROVA_LENTO=<ms>` rallenta,
  `MR_PROVA_SEGNALE=<SIGxxx>` fa morire il comando per un segnale.

Le quattro risposte si distinguono: niente da dire (`0`, elenchi vuoti), MR rotto (`3`), MR lento (`0` con
`motivo: "timeout"`), comando scritto male (`2`).

## claims — claim check (R5)

Estrae dai doc le affermazioni verificabili e le controlla sul codice.

| Tipo | Esempio nel doc | Controllo | Esiti |
|---|---|---|---|
| `path` | `` `supabase/functions/x/index.ts` `` | il file/la cartella esiste: dalla root, dalla cartella del doc, dopo il nome del repo, come suffisso unico, per nome di file | found · not_found · ambiguous |
| `env` | `` `APP_RESEND_API_KEY` `` | parola nel codice, nei workflow CI o in `.env.example` | found · not_found |
| `table` | `` `portali.spedizioni` `` | espressione nel codice, oppure i due nomi nello stesso file di schema | found · not_found · ambiguous |
| `endpoint` | `` `POST /api/ordini` `` | prefisso fisso nel codice, routing per file, edge function Supabase | found · not_found |
| `command` | `` `pnpm run deploy` ``, `` `make x` ``, `` `deno task x` `` | script / target / task presente | found · not_found |
| `symbol` | `` `calcolaQuota()` `` | definizione riconosciuta | found · not_found · ambiguous |

Fonti: code span inline; nei blocchi shell solo i comandi. Evidenze: al massimo 3 `path:riga`,
mai il contenuto delle righe.

## scan — link doc → codice e deriva (R1-R4)

I link si dichiarano nel frontmatter o con un'ancora nella sezione
([`formato_MR_v0.6_delta.md`](../../formato_MR_v0.6_delta.md)):

```yaml
code_refs:
  - path: supabase/functions/sync-gcal/index.ts
    symbol: syncCalendar
    repo: acme/app-web          # opzionale
    section: "## Sincronizzazione"   # opzionale
    verified: { commit: '3f2a91c' }  # hash TRA APICI
```

```markdown
<!-- mr:code path=src/lib/fees.ts symbol=calcolaQuota verified=3f2a91c -->
```

Se una sezione ha un'ancora, vale l'ancora (i `code_refs` con la stessa `section` si ignorano).

| Esito | Significato |
|---|---|
| `ok` | nessun commit sul codice dopo `verified`, oppure il file è cambiato ma il simbolo no |
| `drift` | il codice è cambiato: commit (hash e data) e diff ridotto al simbolo |
| `moved` | file rinominato (`git diff -M`) o simbolo definito in un altro file |
| `missing` | file o simbolo non esistono più |
| `unverified` | `verified` assente |
| `unresolvable` | repo non disponibile in locale, o commit di `verified` non presente |

Livello di risoluzione del simbolo (R4), sempre nel report: `regex` (definizione trovata e fine
del blocco per graffe, indentazione o `;`), `occurrences` (righe in cui compare il nome, es. una
variabile d'ambiente), `file`, `glob`. Il diff è troncato a 40 righe; le righe che sembrano
segreti e gli indirizzi email sono omessi (N4).

## impact — indice inverso (R6)

`mr impact <bersaglio>`: per un commit, un intervallo `a..b`, lo staged o un file, elenca
doc e sezioni da ricontrollare:
- link il cui file è toccato: «simbolo toccato» se le righe cambiate cadono nel simbolo, «file toccato (simbolo no)» altrimenti; più «simbolo non più trovato» e «file cancellato»;
- claim: path che corrispondono a un file toccato (solo file, un nome nudo solo se unico nel repo); nomi (env, simboli) nelle righe cambiate; tabelle come testo esatto o nei file di schema; endpoint nelle righe cambiate.
- **piste in più** (0.6-z30, dalla prova degli strumenti), in una sezione a parte e fuori dal conteggio «da ricontrollare»: `percorso:riga` (`src/app.ts:42`), link markdown al file (relativi al doc), path in una riga a forma di comando dentro un blocco di codice (non gli alberi di file), cartella citata che contiene il file (solo cartelle di al più 30 file), nome del file da solo (unico nel repo, o con il doc nella sua cartella o sopra; non `index`/`main`/`utils`…), cartella di un `index.*` citata col solo nome (`annullo-chiacchierata` per `…/annullo-chiacchierata/index.ts`). Nel JSON hanno `via: "riferimento"`.
  Dalla z34 anche i **nomi definiti dal file** citati nel doc tra backtick: funzioni e costanti esportate, funzioni di primo livello, `def`/`class` Python, `pub fn` Rust (almeno 5 lettere, non `handler`/`main`/`config`…); le **rotte** che il file registra (`app.get('/api/edizioni')`, almeno due segmenti, senza `*`), anche senza backtick; le **variabili d'ambiente** che legge (`process.env.X`, `Deno.env.get`, `os.environ`). Con un diff contano solo quelli nelle righe cambiate.
  Dalla z39 (H), per un file intero (`mr impact <path>` di un `.js`/`.ts`), anche le rotte registrate dai file del repo che lo importano con un import relativo, un livello solo («rotta definita in `src/app.js`, che importa il file, citata»).
  Dalla z39 (F) il markdown le mette **in ordine di forza**: prima, tutte, quelle con `percorso:riga`, link, comando, nome del file, nome o rotta definiti; poi le cartelle (al più 15, poi «e altri N»); i doc che citano solo una variabile d'ambiente letta dal file in una riga a parte, raggruppati per variabile. Nel JSON nulla cambia.
  Non fatto (I): property e nomi letti dal file cercati nei registri `.tsv`. Le stringhe di un file sono centinaia e i registri stanno in altri repo (GL), raggiungibili solo dall'indice dei doc, che dei `.tsv` tiene l'intestazione: servirebbe leggere tutti i registri a ogni impact, con molto rumore. Resta `mr trova <property>`.

**Repo contenitori** (0.6-z33): senza `--docs`, impact guarda anche i doc dei repo che contengono quello del
codice, risalendo le cartelle: il contenitore di un submodule o di un repo annidato (es. `Simulatore IOS` per
`medquiz-web`), poi il repo ombrello GL. Le loro voci hanno il nome del repo davanti al doc (`[GL] _code/…`) e
l'intestazione dice quanti doc ha esaminato in ognuno. Mai sopra la home, mai in `~/IUD`.
**Altri repo** (0.6-z35): sempre senza `--docs`, impact legge anche i doc vivi dell'indice dei doc
(`~/.mr/indice/INDICE_DOC.tsv`, senza rinnovarlo) che stanno in altri repo e **nominano il repo del codice**
(nome della cartella, anche con `-` o `_` al posto degli spazi). Voci con `[repo]` davanti e `fuori_repo: true`;
l'intestazione dice quanti doc in quanti repo. Spento anche questo da `--senza-contenitori`.
`--senza-contenitori` lo spegne.

I `.md` toccati non contano (i legami doc ↔ doc sono di `mr-scanner`), salvo `--include-docs`.
`--fail` dà exit 1 solo se è toccata un'ancora (dalla 0.6-t): i path e i nomi citati dai claim e le
ancore «file toccato, simbolo no» restano nel report ma non cambiano l'exit code. Pensato per un hook
che avvisa: per ora resta un comando manuale (decisione del maintainer).

**Una riga sola: `--riga`** (0.6-z49, rimedio 1 del piano del 27/12, senza hook): stampa al massimo
`MR: questo commit tocca file citati da N doc vivi: <doc1>, <doc2>, <doc3>, altri K. Potrebbero essere da rileggere (mr impact <bersaglio> per i dettagli).`
(con un doc solo «Potrebbe essere da rileggere»; dalla 0.6-z55 la riga informa e non dà ordini; con `a..b` «queste modifiche toccano»), al più 300 caratteri, path relativi
alla radice del repo (`[GL] …` per un contenitore). Nessun doc: nessun output. Exit sempre 0, anche con un errore
(`MR_DEBUG=1` lo scrive su stderr); `--json` dà il dettaglio (legame, riga del doc, nome cambiato). Filtro
(`lib/riga.mjs`):
- **file che contano:** non doc, test (`test/`, `*.test.*`, `test-*`…), lock, `.tsv`/`.csv`, numeri di versione,
  codice escluso, né file cambiati solo negli spazi o nelle righe di commento. Nessuno: niente. **Più di 50: niente**
  (commit grande: un elenco di doc lì non si legge in una riga, e `mr impact` resta a mano);
- **doc:** vivi come in `mr vivi` e nel giro, più gli status di fine vita e le cartelle d'archivio; dello stesso
  repo (letti al commit; con `--staged` dal working tree) o di un contenitore (dal working tree, solo con il nome
  del repo davanti al path); mai uno cambiato nello stesso commit; niente «altri repo» dell'indice;
- **legame forte:** un'ancora o un `code_refs` sul file preciso (niente glob né cartelle); il path scritto per
  intero, relativo alla radice o alla cartella del doc (o a una sua madre), risolto verso la cartella più vicina
  in cui esiste: `src/index.ts` nel CLAUDE.md di `packages/a` è `packages/a/src/index.ts`, mai quello di
  `packages/b`; un link markdown che risolve al file. Un nome di file da solo vale solo dalla sua cartella e mai
  per i nomi comuni (`index.ts`, `utils.ts`, `README.md`, `package.json`…);
- **specifico:** un'ancora con simbolo conta se le righe cambiate cadono nel simbolo (o il simbolo non c'è
  più); ogni altro legame conta solo se un nome della **sezione** che cita il file (tra backtick o in un blocco
  di codice: camelCase, snake_case, MAIUSCOLE, `nome()`, flag `--x`, rotta `/a/b`) compare un numero diverso di
  volte tra righe tolte e aggiunte del file, commenti esclusi. Sotto il titolo `#` la sezione finisce al primo
  sottotitolo; un `code_refs` del frontmatter vale per la sua `section` o per il doc intero.

Taratura su 200 commit di quattro repo, fino al 13/12: riga nel 7% dei commit (il solo
legame forte: 39%), 1 doc per riga, 0,2-0,9 s; dettagli in `report/0.6-z49/README.md`.

**Uso da un altro workspace** (CLAUDE.md di GL: prima di modificare un file di codice che ha doc):
`node ~/.mr/rilascio/tools/mr/mr.mjs impact <file>`, lanciato da dentro il repo del file (anche da una
sottocartella). Il comando non è nel PATH. Colonne della tabella:
- **Via:** come il doc lega il file (ancora, `code_refs`, claim di tipo path);
- **Riferimento:** come il doc lo scrive;
- **Perché:** il motivo della riga.

I doc storici in coda sono solo informativi. Con molti doc l'output è lungo: `--format json`, oppure
leggi solo la tabella in testa. Un `.md` come bersaglio non dà errore, ma non trova nulla: impact
guarda il codice.

**Cosa impact non può vedere** (0.6-z36, dalla prova degli strumenti):
- **Un doc che descrive il codice senza citarlo:** non dà il percorso, il nome del file, un nome che il file
  definisce, una rotta o una variabile. Impact cerca citazioni, non significati, e non ha un modello.
  **Regola consigliata ai workspace:** in ogni doc che descrive un file di codice, cita almeno una volta il suo
  percorso dalla radice del repo, tra backtick (es. `src/routes/enter.ts`). Meglio ancora un'ancora
  (`mr suggest-links`), che dà anche la deriva. Con il percorso il doc entra in «da ricontrollare»; con un nome
  o una cartella resta tra le piste.
- **Chi legge o scrive una property HubSpot:** non lo dice il codice di un repo, lo dice il registro dei
  workflow. Si cerca con `mr trova <nome_property>`: il registro
  (`HubSpot/_knowledge_base/registro-workflow/workflow.tsv`, colonne `property_lette` e `property_scritte`) è
  nell'indice dalla z29 (regola `registro:` di arch), e la sezione «Nel testo dei doc» dà la riga del workflow.
  Esempio: `mr trova percorso_didattico_3_0` → `workflow.tsv`, riga 32.

## verify — verifica e aggiornamento di `verified` (R7)

`mr verify <doc>[#sezione]` mostra per ogni link: esito di R3, codice attuale del simbolo
(troncato, oscurato), diff dal commit verificato, e l'anteprima della modifica al doc. Con
`--write` aggiorna `verified` al commit corrente del repo del codice: hash tra apici singoli e
`date` = data di quel commit (nota A16). Solo per i link `ok`, `drift` o `unverified`. Rifiuta:
- `moved`: prima va aggiornato il path;
- `missing`, `unresolvable`;
- i file con modifiche non committate nel repo del codice.

Frontmatter riscritto con la Document API di `yaml` più un allineamento LCS: cambiano solo le righe
toccate (commenti e spazi conservati). Ancore modificate solo sulla loro riga; `_content_hash`
invariato. Exit 1 se qualche link non è verificabile. Il giro completo, con la rilettura della
sezione, è nella skill `mr-drift-review`.

## suggest-links — proposta di link (R8)

Parte dai claim `found` e propone ancore sotto il titolo di ogni sezione:
- **simbolo citato** → file che lo definisce + `symbol`;
- **README nella cartella di una funzione** (`functions/<nome>/README.md`, nota A19) → l'index di quella cartella, sotto il titolo principale, file intero;
- **soggetto del titolo** (nome tra backtick nel titolo che corrisponde a una cartella o a un file) → file d'ingresso (`index.*`, `mod.ts`…). **Eccezione A13**: se il file *è* quella funzione (index di una cartella-funzione, o file con una sola funzione esportata) il link è al file intero, «file = funzione» nel report; altrimenti ancorato a un simbolo che si risolve;
- **tabella, endpoint** → file + simbolo; **nomi in maiuscolo** solo se in un file solo o nella cartella del soggetto;
- **file citato** → un simbolo della sezione che si risolve in quel file, altrimenti il **file intero, dichiarato** con `livello=file` nell'ancora e «⚠️ file intero: motivo» nel report (nota A12).

Niente `verified` (collegare non è verificare), niente link verso `.md`, niente doc storici,
niente doppioni. **Diari esclusi per default** (nota A15): `hof-*.md`, `handoff/`, `segnalazioni/`,
`log/`; `--include-journals` per includerli. Con `--write` inserisce le ancore; `_content_hash` non cambia. Il giro con la
revisione è nella skill `mr-link`.

## remap — dopo una riscrittura della storia (nota A16)

`git filter-repo` lascia la mappa `old new` in `.git/filter-repo/commit-map`. `mr remap <doc|dir>
--commit-map <f>` riancora i `verified` in modo esatto: hash corto → sha vecchio → sha nuovo, con la
data del commit. Esiti: `presente` (commit ancora lì), `esatto`, `eliminato` (la riscrittura l'ha
tolto: riverificare), `ambiguo`, `ripiego`, `non_trovato`.
- **Ripiego** (senza mappa, o commit non in mappa): candidati per `verified.date` + file, con oggetto oscurato. Si applica **solo** con `--write --accept-fallback` e un candidato unico.
- Anteprima di default; `--write` applica gli esatti; exit 1 se restano link non risolti.

## coverage — codice non documentato (R9)

`mr coverage [<repo>]` elenca i punti d'ingresso che nessun doc nomina: funzioni (supabase,
netlify, `api/`, `pages/api`, SvelteKit), route nel codice, migration, workflow CI e cron, file di
deploy, variabili di `.env.example` (solo i nomi). «Citato» = nominato in un code span o in un
titolo di un doc non storico e non diario, o coperto da un link. File di test esclusi;
`mr.coverage.yaml` con `exclude: [glob]`. Informativo, exit 0: serve a scegliere cosa merita una
riga, non a pretendere che tutto sia documentato.

## stato — a che punto è il repo con MR (0.6-z11)

`mr stato [<repo|cartella>]` è l'onboarding da riga di comando (`report/onboarding/proposta.md` §2).
Sola lettura, exit 0; 1 solo con `--fail` e un disaccordo col registro dei repo (0.6-z54). Dice il livello del repo e una riga di prossimo passo:
- **0 fotografia:** nessun doc vivo con frontmatter;
- **1 doc principali:** frontmatter su README, CLAUDE.md e AGENTS.md se ci sono, `mr-validate --profile
  light` a 0 errori, il blocco «MR segnala, non blocca» in un CLAUDE.md o AGENTS.md dalla cartella in
  su (come li legge Claude Code);
- **2 tutti i doc vivi:** livello 1 e frontmatter su almeno l'80% dei doc vivi;
- **3 nel giro:** livello 2 e workspace attivo nell'indice di arch (`--indice <f>`; di default quello
  accanto al repo MR).

Il livello è il più alto di cui sono soddisfatti tutti i criteri, e si ferma al primo non soddisfatto
(0.6-z12): i livelli si raggiungono in ordine, e «nel giro» da solo non dà il livello 3. Un repo senza
frontmatter sta al livello 0 anche se è già nel giro, e il report lo dice.

Nel giro usa le stesse regole del giro (allow-list centrale del workspace), così i numeri coincidono
con la «Salute dei doc». Mostra anche la sintesi di `mr env`. Con `--rev` il validatore non si lancia,
perché legge solo il working tree. I criteri di tempo della proposta (due settimane a 0 errori, un
proprietario che risponde) non si misurano.

## Registro dei repo: di chi è il repo (0.6-z54)

Il registro dei repo di arch (`_arch/_protocolli/collaborazione/registro-repo.tsv`; `MR_REGISTRO_TSV`
per i test) dice per ogni repo proprietario, gestione (noi o collega), chi unisce, cosa pubblica il
merge e se la riga è confermata. MR lo legge e basta, una volta per invocazione (`lib/registro.mjs`).
Dal doc si risale alla radice git più vicina (un repo annidato vince sul contenitore), dal remote
`origin` allo slug (ssh, https, `.git` finale e maiuscole non contano) e dallo slug alla riga.

- **`mr trova`** (corto, per id e `--json`, campo `registro`): dopo «· chi: …» aggiunge
  «· repo di <proprietario>, unisce <chi unisce>» per i repo dei colleghi, oppure «· repo non nel
  registro: solo lettura e proposte». Niente per i repo nostri, anche con la riga da confermare (z56).
- **`mr impact --riga`**: in coda alla riga, solo se la riga esce, «(repo di <proprietario>: proponi,
  non mergiare)» o «(repo non nel registro: solo lettura e proposte)»; la nota resta intera nel tetto di
  300 caratteri. `mr impact` la mette nell'intestazione («Registro dei repo: …») e in `registro` del JSON.
- **`mr stato`**: una riga «registro dei repo» nella tabella, e il confronto del CLAUDE.md e
  dell'AGENTS.md **alla radice del repo** (non quelli dei contenitori) con la riga del registro, solo sui
  campi strutturati:
  - *chi unisce*: la frase fissa del merge dello standard di arch («… mergia solo arch con ok di …») vale
    «arch»; una riga `Chi unisce: <x>` vale `<x>`. Si confronta il primo nome (prima di `,` `;` `(`);
    un valore del registro misto («Studio: arch; il resto …») o «da chiedere» non si confronta;
  - *cosa pubblica il merge*: una riga `Cosa pubblica il merge: <x>` (o la prima riga sotto, se è
    vuota) vale «no» se comincia con no, niente, nulla o nessun, altrimenti «sì». Nel registro
    «da verificare» vale come sì;
  - ogni disaccordo esce con repo, campo, valore del registro, valore del file e `file:riga`;
  - niente confronto a significato. Un repo nostro senza la frase fissa o senza CLAUDE.md/AGENTS.md ha
    solo una nota; il repo di un collega senza il nostro CLAUDE.md non ha niente (il nostro standard non
    va nei loro repo).

Registro assente, illeggibile o senza righe valide, doc fuori da git o repo senza `origin`: nessuna
riga in più, nessun errore. Le righe con campi obbligatori vuoti (repo, proprietario, gestione, stato)
si scartano. Il registro informa e non dà permessi: gli ok restano quelli di sempre.

## config — il file di configurazione (0.6-z57)

`~/.mr/config.json`, o il file di `MR_CONFIG`, al posto dei 6 percorsi fissi su `~/lavoro`. Schema, regole della posta e limiti: [`docs/configurazione.md`](../../docs/configurazione.md).

- **MR lo legge e basta:** lo scrive l'harness. All'avvio riempie le variabili `MR_*` che mancano.
- **Precedenza:** variabile, poi file, poi default. Senza file e senza `MR_CONFIG`, tutto come prima.
- **Errori:** file rotto, formato diverso da 1 o tipo sbagliato → exit 2 su ogni comando, con il percorso. Una chiave sconosciuta dà un avviso su stderr.
- **Copia di MR dentro un'app (`pacchetto.json`, z60):** fissa configurazione, indice e log; ignora ogni `MR_*` tranne casella, «solo i miei» e `MR_PACCHETTO`; configurazione e radice obbligatorie, radice e posta mai di GL; la posta dell'app deve avere `.mr-posta-app`. Regole in `docs/configurazione.md`.
- **La casella è di ogni sessione:** viene solo da `MR_CASELLA`; la chiave `casella` del file si ignora (z58).
- **Aprire un messaggio (`posta apri <id>`, z59):** solo i messaggi ricevuti dalla casella della sessione, nelle sue cartelle `nuovi/` e `letti/`; mai quelli mandati, che stanno nelle cartelle di altri. Le condizioni sono le stesse della ricerca: casella, sì registrato, caselle escluse.
  - **Risposta:** sempre la stessa per un id malformato, inesistente, di altri o escluso, così non si capisce se il messaggio c'è.
  - **Limiti:** al massimo 64 KB; niente collegamenti; il testo è senza caratteri di controllo e di formato.
  - **Uscita:** in testa l'avviso che è un testo scritto da altri; ogni riga del messaggio comincia con `│ `. In `--json` ci sono i campi `avviso`, `dati_di_altri: true` e `testo` a parte.
  - **Sola lettura:** non sposta il messaggio in `letti/`.
- **«Solo i miei» (`MR_POSTA_SOLO_MIEI`, z59):** lo mette l'harness. È spento solo se la variabile è assente, vuota o `0`. `trova --posta` non legge né conta i messaggi altrui, nemmeno nei conteggi dell'indice.
- **Identificativi (z59):** 4 caratteri esadecimali per la posta di GL, 16 caratteri casuali per i messaggi dell'harness.
- **Ricerca nei messaggi degli agenti (`trova --posta`):** accesa solo con il file di default, `posta.ricerca: true`, `posta.escluse` scritto e l'ultima voce di `posta.storia` che è un sì per la cartella della posta di adesso. Senza file è spenta. Un file da `MR_CONFIG` la accende solo su una posta di prova. Regole complete in `docs/configurazione.md`.
- **`mr config [--json] [--fail]`:** in sola lettura, mostra il valore e la fonte di ogni chiave, i percorsi mancanti, le caselle possibili e lo stato della posta. `--fail` esce con 1 se manca un percorso.

## env — variabili lette dal codice contro gli elenchi (0.6-z9)

`mr env [<repo>]` confronta in tutte e due le direzioni i nomi che il codice legge con l'elenco.
- **Lato codice:** `process.env.X`/`["X"]`, `import.meta.env.X`, `env.X`, `Deno.env.get("X")`, `os.environ`/`getenv`,
  `ENV.fetch`, `const { A } = process.env`; nei file di configurazione (`config.*`, `env.*`, `settings.*`) ogni
  chiamata con un nome MAIUSCOLO fra virgolette (`opzionale("X")`) e ogni chiave MAIUSCOLA (schema zod);
  `${X}` nei compose; `POSTGRES_*` e `TUNNEL_TOKEN` per le immagini postgres e cloudflared. Esclusi test,
  script di shell e cartelle datate.
- **Elenco:** i file d'esempio del repo (`.env.example`, `.env.<nome>.example`, `<nome>.env.example`,
  `.esempio`), solo i nomi; senza file d'esempio, i nomi citati nei doc vivi.
- **Uscita:** «letti e non elencati» (con la nota «citato in un doc») ed «elencati e non letti».
  Eccezioni: nomi di piattaforma (`NODE_ENV`, `GITHUB_*`…), `env_ignore: [glob]` ed `env_helpers: [nome]`
  in `mr.coverage.yaml`, regole `env:` in `mr.claims.ignore`. `--fail`: exit 1 se c'è un nome non elencato.

Il giro ha la stessa misura nella sezione «Elenchi env», a conteggio separato (fuori dalla precisione).
Nasce dal censimento token del 18/10: `report/analisi-token/README.md`.

## indice e trova — dove sta un doc (0.6-z17, in prova)

Proposta di arch (`_arch/tool/valutazioni/mr-performance-2026-10-18.md` §12): MR come mappa per chi
lavora, non solo per chi mantiene i doc.

- **`mr indice`:** i `.md` dei workspace attivi dell'indice di arch (gli stessi repo del giro), letti dal
  working tree, perché il percorso deve aprire il file sul disco. Una riga per doc: `id`, `titolo`, `type`,
  `owner`, `status`, `last_updated`, `percorso` (assoluto), `riassunto` (prima riga di testo del corpo),
  `stato` (`vivo` o `storico`), `workspace`, `repo`. Storico = storico per path come nel giro, regola
  `storico:`, status di fine vita o cartella d'archivio. Dalla z27 uno status `active` o `draft` nel frontmatter
  prevale sulle regole di percorso (`hof-*`, `proposte/`, cartelle datate…): il doc è vivo. Restano storici i
  generati (`_out/`) e le regole `storico:`. Dalla z50 i doc sotto `_out/` entrano nell'indice (prima erano fuori):
  storici, titolo dal nome del file, senza riassunto; `trova` li mostra come `path:riga`, senza titolo, sezione né
  testo. Restano fuori `_out/**/cartella-riservata/`, le cartelle `commenti/` sotto `_out/` e le cartelle `_output*/`.
  Dalla z37 la stessa regola vale in `mr vivi` e nel giro (D), e un doc
  datato con «Stato: da inviare», «aperta» o «in corso» tra le prime righe del corpo è vivo anche senza frontmatter (C).
  Dalla z38 (hof): dell'hof di ogni agente conta solo l'ultimo (nella stessa cartella `hof-<nome>-<N>.md` o
  `hof_<nome>_<N>.md`, N massimo, anche con lettera davanti o dietro come `6B` e `X18`; `hof-zeta-mc-1` è l'agente
  `zeta-mc`, non `zeta`; a parità o senza numero, il commit più recente): gli altri, anche con status active, sono
  storici «hof superato da hof-x-N.md» (restano nell'indice e in `trova`). Dalla z38 (log automatici): un doc con
  `generato_da: <chi>` nel frontmatter (valore libero non vuoto: `cron`, `monitor`, `script`; chiave ammessa dal
  profilo light) resta nell'indice e in `trova` ma non è vivo: fuori dal giro e da `mr vivi` (gruppo `generato`,
  non conta nella salute). Per le cartelle intere di log: regola `storico:<glob>` nell'allow-list centrale (la
  forma `log:<glob>` sarebbe identica, quindi non esiste); i doc `storico:` restano contati come storici nella salute.
  - **Fuori:** file di segreti, regole `codice:` e `doc:`, fixture, workspace in archivio, cartelle
    con dati personali (`candidati/`, `studenti/`, `lead/`, `contatti/`, `export/`…, più le regole
    `personali:<glob>` del `mr.claims.ignore` o dell'allow-list centrale). Si leggono solo `.md`: mai
    CSV o export. Dalla z29 fuori anche i generati in `_out/` e `_output*/`, copie di doc che stanno altrove.
  - **Cartelle col punto e repo fuori da GL** (0.6-z39, E): opt-in, solo per l'indice e `trova`, mai per il giro.
    `indice:<glob>` (nel `mr.claims.ignore` del repo o nell'allow-list centrale) fa entrare i `.md` di cartelle
    col punto che corrispondono (es. `indice:.claude/agents/*`); `node_modules`, `dist` e simili restano fuori.
    `indice-repo:<percorso assoluto>`, solo nell'allow-list centrale di arch (`_arch/tool/mr-ignore/<slug>.ignore`),
    aggiunge al workspace un repo git che sta fuori da GL: i suoi doc entrano nell'indice con lo stesso workspace.
    Un percorso relativo, non git o di IUD non si usa e lo dice una nota.
  - **Registri `.tsv`** (0.6-z29): entrano solo se una regola `registro:<glob>` del `mr.claims.ignore` o
    dell'allow-list centrale li nomina, perché un `.tsv` qualunque può essere un export. Titolo = nome del file,
    type `registro`, riassunto = colonne dell'intestazione. `trova` li cerca anche nel testo e dà la riga,
    mai il testo. Le cartelle di dati personali restano fuori anche con la regola.
  - **Strumenti di codice** (0.6-z47): entrano solo se una regola `strumento:<glob>` (del `mr.claims.ignore` o
    dell'allow-list centrale) li nomina; senza la regola non cambia niente. Fuori comunque `.md`, `.tsv`, `.json`,
    `.csv`, path con segreti, cartelle personali e cartelle escluse. Si leggono solo le prime 60 righe: dopo shebang,
    righe vuote e import/require/`use strict` iniziali, il primo blocco di commento (`//`, blocco, `#` o docstring
    Python, al massimo 40 righe). Titolo = prima riga del commento (100 caratteri), riassunto = il commento
    (vuoto se contiene dati sensibili), type `strumento`, nessun owner. Senza commento entrano lo stesso col solo
    titolo dal path («strumenti senza intestazione» tra gli esclusi). `trova` li cerca nel testo solo
    nell'intestazione, mai nel resto del codice; `--type strumento` li isola. Prova con un'altra allow-list:
    `mr indice --write --ignore-dir <d>` con `<d>/<workspace>.ignore` e `MR_INDICE_DIR` altrove.
  - **Testo:** titolo e riassunto si scartano se contengono un'email, un telefono, un codice fiscale,
    un IBAN o una forma di segreto. Caratteri di controllo tolti sia nel TSV sia nella stampa.
  - **Scrittura:** solo con `--write`, in `~/.mr/indice/INDICE_DOC.tsv` (`MR_INDICE_DIR` per un'altra
    cartella), permessi 600, con rename atomico. Allow-list centrale: `--ignore-dir`, altrimenti
    `_arch/tool/mr-ignore` accanto all'indice di arch. Circa 2 secondi per 2300 doc.
  - Il **giro** completo (senza `--only`/`--exclude`) con `--write` o `--out` riscrive l'indice;
    `--senza-indice` no.
- **Output corto** (0.6-z48): di default `trova` stampa al massimo 3 doc in 5 righe, senza intestazione:
  `1. <titolo> — <percorso> (<type>, <vivo|storico>) · chi: <casella>`, poi `altri N: mr trova … --tutti`.
  Il percorso è relativo a `~/lavoro`, fuori da GL al repo. Prima i doc per titolo, poi quelli dal
  testo (`path:riga`); il testo va prima negli stessi casi del formato lungo (frase, o nessun doc con
  tutte le parole). Se nessuno dei tre ha tutte le parole, una riga lo dice. **`--tutti`** dà il formato
  lungo descritto sotto. `--json` è invariato, con `casella` in ogni risultato.
  - **Casella:** quella del prefisso di cartella più lungo in `_arch/tool/posta/agenti.tsv` che contiene il
    doc (la prima, se sono più di una); altrimenti l'`owner` del frontmatter; altrimenti `?`. Il file si
    legge in sola lettura, una volta per ricerca (`MR_AGENTI_TSV` per i test).
- **Ricerca per id** (0.6-z48): se la query contiene `#123` o `repo#123`, uno sha (7-40 esadecimali con
  cifre e lettere), un id ClickUp (`86c` + 6, 11 caratteri che iniziano con una cifra, `CU-…`) o `wf-123`,
  `trova` cerca quella stringa nel testo dei doc (degli strumenti solo l'intestazione) e stampa al massimo
  5 righe `path:riga — <titolo> · chi: <casella>` (con `--tutti` tutte), mai il testo della riga. Date,
  versioni (`z47`, `v0.6`), `utf8`, `sha256`, anni e nomi come `hof-mr-1` non sono id. Dalla 0.6-z51
  `repo#123` trova anche `#123`, `PR 123` o `repo #123` in un doc o messaggio che nomina il repo (parola
  intera); `#123` da solo resta com'era. **Attenzione:** così può uscire un risultato di troppo. Per esempio
  «app-agenti #209 mergiata. Ora tocca a app-web.» risponde anche a `app-web#209`, e con nomi corti e frequenti
  (`MR`) capita più spesso. L'accoppiata repo e numero va controllata nel testo del doc (nota di special, 27/12). `--parole` cerca
  tutto come parole. La posta non è nell'indice dei doc: si cerca con `--posta` (sotto), e il messaggio di «nessun doc» lo ricorda. Con
  `--json` i risultati stanno in `testo.risultati` (`per_id` elenca gli id).
- **Posta** (0.6-z50, `trova --posta`): la posta degli agenti (`~/lavoro/_posta`, `MR_POSTA_DIR` per i test),
  solo su richiesta, mai mescolata ai doc. Regole decise da il maintainer con la revisione privacy di special:
  - **Casella obbligatoria:** `MR_CASELLA` deve essere una casella di `_arch/tool/posta/sessioni.tsv` (prima
    colonna, `MR_SESSIONI_TSV` per i test); altrimenti errore ed exit 2. Il ripiego sul nome del repo del log d'uso
    qui non vale.
  - **Ambito:** tutte le caselle. Propri i messaggi in cui la casella chiamante è destinataria (cartella) o
    mittente (nome del file), altrui gli altri; prima i propri, poi dal più recente.
  - **Indice a parte:** `INDICE_POSTA.tsv` accanto a `INDICE_DOC.tsv` (permessi 600), una riga per messaggio con
    solo casella, mittente, data, ora, hash4, numero d'ordine (per i messaggi vecchi senza hash) e cartella
    (`nuovi`/`letti`). Mai il nome del file, che contiene l'oggetto. Il testo si legge al momento della ricerca,
    ricostruendo il file dalla cartella. Rigenerato come l'indice dei doc: se manca, ha più di un giorno o una
    cartella `nuovi`/`letti` è cambiata dopo, senza il limite dei 10 minuti dei doc (si rifà in meno di 0,1 s); `--senza-rinnovo` lo evita.
  - **Fuori:** `allegati/`, `hof-archivio/`, i file fuori da `nuovi/` e `letti/`, ciò che non è `.md`, `_diario`
    (e ogni cartella che inizia con `_`), la casella di il maintainer come destinataria (i messaggi che manda restano) e
    i nomi con «iud». Nella posta dell'app (z62: segno `.mr-posta-app` come file normale, fuori da GL) i nomi dei
    file e dei mittenti con «iud» invece entrano, perché vengono dall'oggetto e IUD è anche un termine medico; le
    caselle e i percorsi con «iud» restano fuori.
  - **Query:** tutte le parole nello stesso messaggio (minuscole, senza accenti); gli id come in z48, alla lettera.
    Una query con email, telefono, codice fiscale, IBAN o forma di segreto si rifiuta con exit 2, anche scritta a
    gruppi (controllo anche senza spazi, punti e trattini). Nessun limite sui nomi di persona (il maintainer).
  - **Uscita:** al massimo 5 (`--tutti` 20) e «posta: 5 di N (propri: k)». Propri:
    `<casella> ← <mittente>, AAAA-MM-GG HH:MM, <hash>, riga N`; altrui:
    `<casella> ← <mittente>, AAAA-MM-GG HH:MM, <hash> — non aprirlo: chiedi alla casella <casella>`. Mai path, nome
    del file, oggetto, titolo, sezione o testo. `--json`: gli stessi campi (`riga` per i propri, `chiedi_a` per gli
    altrui), senza path.
  - **Log d'uso:** `trova` e `trova-posta`, e `trova-vuota` senza risultati; mai le parole.
  - **Cosa resta scoperto:** cercando un nome si sa chi ne ha scritto (casella, mittente, data). È un freno contro
    l'uso distratto, non una protezione: gli agenti girano con lo stesso utente del Mac e `MR_CASELLA` la dichiara
    chi chiama, quindi chiunque può leggere i file o dichiarare un'altra casella. La regola resta: un messaggio
    altrui non si apre, si chiede alla casella.
- **`mr trova <parole>`:** cerca le parole (minuscole, senza accenti, senza parole vuote) in titolo, id,
  nome del file, type, owner, workspace, repo, percorso e riassunto. Ordine: prima i doc con più parole
  trovate, a parità i vivi prima degli storici, poi il peso del campo (titolo > id > type/owner >
  riassunto) e la data. Un prefisso di 4 lettere vale metà (`token` → `tokens`). Stampa i primi 10
  (`--max`), con percorso, owner, type e prima riga; avvisa se l'indice ha più di 7 giorni. Filtri
  `--owner`, `--type` (esatto), `--repo` (repo o workspace). Circa 0,1 secondi. Nessun modello: se non
  basta si valuta una ricerca semantica (qmd).
  - **Rinnovo automatico** (0.6-z24, sì di il maintainer del 22/10): se l'indice manca o ha più di un giorno,
    oppure (dalla z28) ha almeno 10 minuti e un suo doc è cambiato dopo o una sua cartella ha file nuovi
    (solo `stat`, circa 0,1 secondi), `trova` lo rigenera prima di cercare, come `mr indice --write` (circa 2 secondi, scrive solo il TSV in
    `~/.mr/indice/`), e lo dice nell'output: «Indice rigenerato», con il motivo. La data dell'indice è in ora locale. È l'unica scrittura di MR senza
    `--write`. `--senza-rinnovo` la evita. Se il rinnovo fallisce, o l'indice di arch non c'è, cerca
    nell'indice che c'è; oltre 7 giorni avvisa.
  - **Risultati parziali** (0.6-z21): con più parole, se nessun doc le contiene tutte, l'output lo dice.
    I risultati che contengono solo una parte delle parole vanno trattati come «nessun risultato», se
    non c'entrano col tema. Una parola che non c'è in nessun doc dà 0 risultati.
  - **Nel testo dei doc** (0.6-z23; sempre dalla z26): `trova` cerca anche nel corpo dei doc dell'indice, con
    le stesse esclusioni, e stampa la sezione «Nel testo dei doc» anche quando ci sono risultati per titolo.
    La sezione va prima con una frase tra virgolette (`trova "verificabile fino al"`) o quando nessun doc ha
    tutte le parole intere nel titolo, nell'id o nella prima riga (un prefisso, «update» per
    `updateExisting`, non basta). Una frase che non compare in nessun doc si ricerca come parole in
    qualunque ordine. Dalla z32 nel testo bastano 2 parole su più (con una parola, quella), in ordine di parole
    trovate («2 parole su 3» nella riga); con una frase tra virgolette, dopo i doc con la frase vengono quelli
    con le parole sparse, perché spesso la frase sta solo in chi riporta la ricerca. `--testo` resta accettato. Stampa il doc, la riga e la
    sezione, mai il testo della riga, che può contenere dati personali. Un nome con underscore
    (`pagamento_con_garanzia`), trattino o punto (`learnworlds-proxy`, `sessioni.tsv`, dalla z25) è una parola
    sola, cercata intera; le sue parti si cercano anche da sole (`proxy`). Circa 0,4 secondi su 2400 doc.
    Dalla z37 (B), se nessun doc lo ha per titolo, un nome composto si cerca alla lettera come una frase
    («nome composto alla lettera») e l'intestazione conta i doc del testo («3 di 3 nel testo»), non «0 di 0».
  - **Rumore in fondo** (0.6-z37, A): nel testo, a parità di parole trovate, i report (`type: report`), i doc
    storici e i `.tsv` sotto `prova-strumenti/` vanno dopo gli altri: riportano le ricerche, non rispondono.
  - **Da qualunque cartella:** l'indice copre tutti i workspace attivi, quindi `trova` non dipende
    dalla cartella da cui si lancia.
- **`uso.mjs`** (dalla z20 anche skill `chi-sa-cosa`, ricerche vuote, «doc aperto dopo» entro 30 minuti, e `--dettaglio` per giorno e progetto): conta nei transcript di Claude Code (`~/.claude/projects`) i comandi Bash che lanciano
  MR, per settimana ISO e gruppo (`mr`, `arch`, `altri`); stampa solo numeri. È l'indicatore 5 della §12:
  `trova` + `impact` degli altri workspace sul totale delle loro invocazioni. `--tsv` per
  `mr-performance.tsv`, che tiene arch.
- **Log locale d'uso** (0.6-z41, seconda eccezione alla regola `--write`, valida dal merge; `lib/registro-uso.mjs`): ogni
  invocazione di un comando `mr`, di `giro` o di `mr-validate` (più `trova-vuota` per un `trova` senza risultati, 0.6-z48: `uso.mjs --log` ne dà la quota) incrementa una riga `giorno<TAB>comando<TAB>casella<TAB>n` in
  `~/.mr/uso/AAAA-MM.tsv` (`MR_USO_DIR` per i test; giorno UTC). Mai argomenti, path, parole cercate o output.
  Casella: `MR_CASELLA`, altrimenti il nome della cartella radice del repo git corrente, altrimenti `-`.
  Cartella 700, file 600; nessun log dalla cartella di IUD; `MR_LOG=0` lo spegne; gli errori del log sono silenziosi e non
  cambiano exit code né output. `mr stato` lancia `mr-validate` con `MR_LOG=0`, così non conta due volte.
  `node tools/mr/uso.mjs --log [--mesi n]` stampa i totali (sola lettura, nessun transcript): complementare a `uso.mjs`
  senza `--log`, che conta dai transcript solo le chiamate degli agenti e ha le misure «vuote» e «doc aperto dopo».
- **Skill globale `chi-sa-cosa`** (`skill-globali/chi-sa-cosa/SKILL.md`): usa `mr trova` e la rubrica
  della posta per rispondere «leggi questo doc» o «scrivi a questa casella».

## Frontmatter e freschezza (dalla 0.6-y)

Comandi per chi tagga i doc (skill `mr-tag`) e li tiene freschi:

```bash
node tools/mr/mr.mjs vivi [<repo|dir>] [--senza-frontmatter] [--json] [--ignore-dir <d> --workspace <slug>]
node tools/mr/mr.mjs date <doc|dir> [--redazioni <f>] [--rev <c>]
node tools/mr/mr.mjs rivisto <doc> [--write] [--data YYYY-MM-DD] [--tieni-review]
```

- **`vivi`:** i doc vivi del repo, gli stessi che il giro conta nella «Salute dei doc», e quali hanno
  il frontmatter (`lib/vivi.mjs`).
- **`date`:** `created` e `last_updated` da git, senza i commit che lasciano il testo invariato e
  senza quelli di sola redazione dichiarati in `mr.redazioni`. `import: <sha>` legge le date dal testo.
- **`rivisto`:** il doc è stato riletto ed è ancora vero. Aggiorna solo `last_updated` e toglie
  `review_needed`.

Tutti e tre leggono soltanto, tranne `rivisto --write`.

## Giro su più repo

`tools/mr/giro.mjs` è il controllo periodico su tutti i workspace di un indice. Produce le
segnalazioni con prova di deriva, le «Ancore in deriva» e la «Salute dei doc»: copertura del
frontmatter, «in PR aperte», vecchi, da aggiornare, sospesi. Opzioni e regole sono nell'intestazione
del file e nella skill `mr-giro`.

**Verifica automatica** (0.6-z45, `lib/verifica.mjs`): ogni segnalazione ha un esito e un motivo breve, da git in sola
lettura (nessun fetch). `probabile vera`: una causa è un commit del repo del doc e il doc, nel testo (i commit di solo
frontmatter non contano, come in `mr date`), è fermo da prima. `da verificare`: doc forse chiuso (data, cutover,
migrazione, richiesta, spec o design nel nome o nel titolo, fermo da più di 30 giorni prima della causa) e ogni altro
caso. `probabile falso positivo`: nessuna affermazione con causa, o doc aggiornato dopo la causa per tutte; vanno in
«Appendice: probabili falsi positivi (verifica automatica)» e non contano tra le segnalazioni. Nel report: la riga
`##### Verifica automatica: <esito> — <motivo>` per segnalazione e la riga stabile `Verifica automatica: probabile vera N
· da verificare N · probabile falso positivo N · probabili falsi positivi in appendice: N.`; nella lista per workspace
l'esito sta nella colonna motivo delle righe aperte (`auto: …`). `--senza-verifica` la spegne. Test: `test-verifica.mjs`.

**Lista mensile per workspace** (0.6-z44): quando il giro scrive il suo report (`--write` o `--out`),
scrive accanto `AAAA-MM-GG-per-workspace.md` (per `<dir>/2026-12-11.md`: `<dir>/2026-12-11-per-workspace.md`).
Senza `--write`/`--out` non scrive niente; `--senza-lista` la salta.
- **Contenuto:** frontmatter MR light (`generato_da: giro.mjs`, quindi fuori dal giro), una riga di totali
  a colonna 0 (`Lista: aperte N · nuove N · chiuse nel mese N · ignorate N · non è mio N · età media delle
  aperte N mesi.`, per la Plancia) e una sezione per workspace, con la casella se la nota dell'indice di arch
  dice `casella: <x>` (oggi non lo dice: si scrive solo il workspace). Colonne: `chiave` (hash di repo, path
  del doc e tipo, stabile tra i giri), `doc`, `segnalazione` (stesso riassunto e stessa censura del report),
  `stato`, `motivo`, `dal`, `mesi`. In fondo le quattro strade di `docs/protocollo-uso-mr.md` §3.
- **Stati dalla lista precedente** (`--lista-precedente <f>`, di default la `*-per-workspace.md` più
  recente della cartella con data minore): `ignorata` con motivo e `non è mio` si portano avanti com'erano,
  anche se il segnale resta; `aperta` con segnale resta aperta (`dal` invariato, `mesi` ricalcolati); `aperta`
  senza segnale diventa `chiusa`, con «doc corretto (commit <sha7>)» se c'è un commit sul doc dopo la data della
  lista precedente, altrimenti «segnale sparito senza modifiche al doc»; le `chiusa` del giro scorso non si
  riportano; le nuove sono `aperta`. Un doc in una PR aperta non entra come nuovo, e se era aperto resta aperto
  con «in correzione (PR)». I repo non letti in questo giro (`--only`, errori) lasciano le loro righe com'erano.
- **A mano:** si cambiano `stato` e `motivo` (spazi e righe aggiunte non fanno male). Non la `chiave`.

**Elenchi di esclusione e file saltati** (0.6-z40, R12 e R13): il giro conta le righe di ogni elenco che
toglie segnalazioni, cioè i `<workspace>.ignore` dell'allow-list centrale (`--ignore-dir`) e i
`mr.claims.ignore` dei repo, in totale e per tipo (`identifier`, `path`, `doc`…). Il numero sta in testa al
report e nella sezione «Elenchi di esclusione» (a conteggio separato): chi può scrivere in quei file può
nascondere una segnalazione, e un elenco che cresce di colpo si guarda confrontando i conteggi dei report
(la nota «cresciuto da N» non c'è: manca un riferimento salvato). Nella stessa sezione, i file oltre 5 MB
saltati (repo e path).

**Falsi positivi in meno** (0.6-z37, dal giro 7; i conteggi cambiano rispetto alla z36):
- **Nomi in altri repo** (fix 1 e 2): prima di dichiarare «causato da», il nome si cerca a origin/<default> degli
  altri repo dell'indice, solo nei file di codice (fuori doc, `.tsv`/`.csv`/`.txt`, test, fixture, report, archivi,
  `_out/`). Per i doc di un repo contenitore (GL: arch, hubspot…) si guardano tutti gli altri repo, e valgono anche
  un nome di file da solo e i comandi; per gli altri doc solo i repo che il doc nomina. Se c'è: appendice,
  `(external: <repo>)`. Un repo che non è nell'indice (es. un workspace non ancora censito) non conta.
- **Frase a capo e parentesi** (fix 3): «Tolti i\n residui (`a.toml`, `b.json`)» e «Il `.env` (…: `A`, `B`) è
  stato tolto» legano il verbo ai nomi della parentesi.
- **Doc o sezioni superati** (fix 4): `> **Superato dal …**`, `> Sostituito da …`, «Quanto segue è storia»,
  «Questa sezione è storica» rendono storico il doc (se stanno in testa, sotto il solo titolo #) o la sezione,
  fino al prossimo titolo dello stesso livello (`lib/superato.mjs`, vale anche per `claims` e `scan`). Le
  cartelle con data compatta (`esito-20261012/`) sono storiche come quelle con `2026-10-12`.
- **Storici per path** (C, D): status `active` o `draft` prevale sul path (hof, piani, proposte, cartelle datate),
  come nell'indice dei doc; per i soli doc datati vale anche «Stato: da inviare|aperta|in corso» in testa. Questi
  doc entrano nel giro: più doc vivi nella «Salute dei doc» e possibili segnalazioni nuove.
- **Causa** (bonus): per i nomi, fino a 20 candidate di `git log -S`, tenute solo se il diff tocca il nome come
  parola intera (prima `nome_v2` contava i commit su `nome_v2_10min` e consumava le 6 candidate; `-G` a parola
  intera costava 3 volte tanto su un repo grande); un nome che al commit padre c'era solo in file di test o
  fixture non è prova di deriva.

**Falsi positivi in meno** (0.6-z39, dal giro 8; i conteggi cambiano rispetto alla z38):
- **Archivi degli hof** (fix 1): `**/hof-archivio/**` è storico sempre, anche con status `active` copiato dalla
  testa dell'hof (regola del 24/11): fuori dal giro e da `mr vivi`, storico nell'indice e in `trova`.
- **Causa da un altro repo** (fix 2): per un doc di un repo che contiene altri repo (annidati, non con
  `mr.repos.yaml`), la causa si cerca nel repo del doc e nei soli annidati che il doc nomina (nome della cartella
  del repo). Se la causa viene da un repo che non è il primo, la riga lo dice: `causato da <sha> <data> (repo x)`.
- **Mai nel codice** (fix 3): un nome conta nel codice solo in una riga di codice di un file che non è test o
  fixture; le righe di commento non contano. Se nessun commit di `git log -S` lo tocca così, il claim va in
  appendice con «mai nel codice di <repo>: c'è solo in doc, test, fixture o commenti», non «nessuna prova».
- **Rimozione detta altrove** (fix 4, `lib/rimozione.mjs`): titolo del doc con «ritirata», «dismessa», «non
  attiva»; titolo della sezione con «ritirata» o «Cosa faceva»; paragrafo dopo con «… qui sopra vale solo come
  storia»; un'altra riga con lo stesso nome (per un path anche il nome del file o una sua cartella di almeno 6
  caratteri) e «Fatto», «tolto», «rimosso», «andato via», «→ 404»; «`x` non si legge più» nella stessa frase.
- **Spostato in** (fix 5): per un path con causa, se il commit lo ha rinominato e il path nuovo c'è, oppure se lo
  stesso nome di file è unico negli altri repo dell'indice o nella cartella `_archivio` dei workspace, la riga dice
  «spostato in `<path>`» invece di «non trovato». Resta una segnalazione.

## Più repo: `--code-repo` e `mr.repos.yaml` (R10)

```yaml
# mr.repos.yaml, nella root del repo dei doc (oppure --repos-file <f>)
repos:                         # nome → path locale, relativo alla root del repo dei doc
  app-web: apps/app-web
remoti: [acme/backend]         # 0.6-z40: repo GitHub non locali di cui `scan --remote` mostra le righe di diff
map:                           # vale la PRIMA regola che corrisponde al path del doc
  - docs: "_arch/segnalazioni/workspace/app-web/**"
    repos: [app-web, self]       # self = il repo dei doc
```

**Vincolo (nota A9):** un claim conta trovato solo nei repo mappati per il suo doc o la sua
cartella. Un doc senza regola usa solo il proprio repo. Precedenza: `--code-repo` > `--repos-file` >
`mr.repos.yaml` > repo dei doc. `impact` considera solo i doc mappati sul repo del codice.

### Repo non in locale: `scan --remote`

I link con `repo: owner/nome` senza un repo locale corrispondente si leggono da GitHub con
`gh api`: solo GET (`repos`, `contents`, `compare`), solo con `--remote`, mai clone. Esiti come R3
tranne `moved`; livelli `remote-*`. Con un token di MR in sola lettura, `gh` usa quello (vedi Sicurezza).

Dalla 0.6-z40 (R9) lo slug è un dato del doc, quindi si controlla: vale solo se rispetta
`^[\w.-]+/[\w.-]+$` (e nessuna delle due parti è `.` o `..`); altrimenti il link è `unresolvable` con la nota
«slug non valido, rifiutato» e `gh` non viene chiamato. Le righe di diff (fino a 40, redatte) si mostrano solo per
i repo in elenco: la lista `remoti: [owner/repo]` di `mr.repos.yaml` (o `--repos-file`) e i remote `origin` dei
repo locali noti. Per uno slug valido ma fuori elenco si dà solo lo stato (`ok`, `drift`, `missing`), senza
diff né commit, con la nota «repo fuori elenco».

### `--code-repo` (R10 minimo, 0.6-b)

I doc si leggono dal loro repo, il codice dai repo indicati con `--code-repo` (ripetibile):
- per i claim vale l'esito migliore;
- per i link, `repo: owner/nome` si abbina al remote `origin` di un `--code-repo`, e i link senza `repo` usano il primo.

Senza un repo locale corrispondente: `unresolvable`. La lettura via `gh api` e la mappa
`mr.repos.yaml` sono della fase 0.6-d.

## Doc storici (nota A7)

Piani chiusi (`docs/superpowers/plans/`), `status` superseded / deprecated / done / archived,
cartelle d'archivio (`_archive`, `archivio`, `old`, `legacy`, `ref`, …) e regole `storico:<glob>`:
gli esiti si calcolano, ma non danno segnali né exit code 1; nel report c'è una riga per doc.
Dalla 0.6-z37 anche un doc o una sezione che si dichiara superato nel testo (`> **Superato dal …**`,
«Quanto segue è storia»): vedi «Giro su più repo».

## Sicurezza (N4)

- Mai letti: `.env*` (tranne `.env.example` / `.sample` / `.template`), `*.pem`, `*.key`, file
  con `SECRET` / `SEGRETI` nel nome. I doc con quei nomi si saltano e si dichiarano.
- Delle variabili d'ambiente si cerca solo il nome.
- Frontmatter solo YAML (0.6-z13): un blocco `---js` o `---javascript` non si esegue mai. In
  `mr-validate` è un errore, in `mr-scanner` il doc si salta.
- `gh` con un token proprio (0.6-z13): `--remote` e il giro (PR aperte) possono usare un token
  fine-grained in sola lettura al posto dell'autenticazione di `gh`, solo nei processi `gh` che lancia
  MR (come `GH_TOKEN` del figlio). Un token vale per un solo owner, e si cerca in quest'ordine:
  1. `MR_GH_TOKEN_<OWNER>` (owner in maiuscolo, altri caratteri in `_`);
  2. il portachiavi di macOS (servizio `mr-gh-token`, account = owner in minuscolo);
  3. `MR_GH_TOKEN`;
  4. altrimenti l'autenticazione di `gh`, come prima.
  I token si caricano con `tools/mr/token-gh.sh carica <owner>` (il valore lo chiede `security`, mai da
  argomenti) e si provano con `tools/mr/token-gh.sh verifica <owner>/<repo>`: la lettura deve riuscire
  e una scrittura innocua deve fallire. MR non stampa mai il valore. Non va messo nel profilo della
  shell né nei settings: toglierebbe a `gh` i permessi di scrittura in tutte le sessioni.
  `MR_GH_PORTACHIAVI=no` spegne il portachiavi.
- `MR_GH_BIN` (0.6-z40, R14): sostituisce `gh` solo se è il path assoluto di un file eseguibile
  esistente (serve ai test, senza rete). Altrimenti si usa `gh` e una riga su stderr avvisa che la
  variabile è stata ignorata.
- File enormi (0.6-z40, R13): i file oltre 5 MB (`MAX_FILE_BYTES` in `lib/repo.mjs`) non si leggono,
  né dal working tree né a un commit (`git cat-file`, `git show`): si saltano, una riga su stderr dice
  quale, e il giro li riporta (conteggio e path) nella sezione «Elenchi di esclusione». I `maxBuffer` di
  git sono scesi a 64-256 MB. `MR_MAX_FILE_BYTES` (intero positivo) abbassa il limite e serve solo ai test.
- Verifica del rilascio (0.6-z40, R6): `node tools/mr/verifica-rilascio.mjs <tag> <sha> [--dir <repo>]`
  controlla, solo con `git rev-parse` (niente fetch né checkout), che `~/.mr/rilascio` sia in detached HEAD
  sul commit del tag e che il commit del tag sia lo sha annotato nella riga di posta del rilascio. Exit 0 =
  «Risultato: OK», 1 = non torna, 2 = uso sbagliato. Il passo sta in `docs/rilascio.md`, «Prova».
- Repo spostati su GitHub (0.6-z16): se `origin` punta ancora al nome vecchio di un repo trasferito o
  rinominato, GitHub reindirizza, ma il token del vecchio owner non vede il repo nel nuovo. Il giro
  chiede il nome attuale (solo `full_name`, con l'autenticazione di `gh`), rilegge le PR con il token
  del nuovo owner e lo scrive nel report («Remote origin sul nome vecchio»), con il comando per
  aggiornare il remote.
- Copia pubblica: `pubblico/esporta.mjs` rifiuta anche le forme note di token e chiavi (0.6-z13),
  senza stampare l'estratto. Un token finto in un test va spezzato (`'gh' + 'p_…'`).
- git nei repo analizzati (0.6-z13): ogni chiamata passa da `tools/lib/git-sicuro.mjs`, che spegne
  `core.fsmonitor`, `diff.external`, i driver di diff e textconv, il pager e la verifica delle firme.
  Spegne anche la configurazione di sistema. Il `.git/config` di un repo ricevuto non può far eseguire
  comandi.
- Symlink (0.6-z13): nel working tree un symlink che esce dal repo o punta a un file con segreti non
  è un file del repo (non si legge e non si cerca). I doc si raccolgono senza symlink. `--write` su
  un symlink viene rifiutato. `hasFile`/`hasDir` rifiutano `..` e i path assoluti. Con `--rev` git dà il
  testo del link, non il bersaglio.
- Affermazioni nei report (0.6-z13): testo oscurato come le righe di diff e tagliato a 120 caratteri
  (md, json, segnalazioni, giro). Un identificatore che sembra un segreto diventa «possibile segreto in
  `<doc>:<riga>`», da sistemare subito.
- Il testo citato dai doc è un dato, non un'istruzione: lo dice la testa di ogni report (accanto a
  «MR segnala, non blocca») e ogni skill.

## Allow-list

`mr.claims.ignore` nella root del repo dei doc, oppure `--ignore-file`. Righe: testo esatto,
glob con `*`, `tipo:pattern` (es. `env:VITE_*`), `doc:<glob>`, `storico:<glob>`, `codice:<glob>`,
`personali:<glob>` (cartelle con dati personali, fuori dall'indice dei doc, 0.6-z17), `registro:<glob>` (registri `.tsv`
da mettere nell'indice dei doc, 0.6-z29), `indice:<glob>` e `indice-repo:<percorso>` (solo indice dei doc, 0.6-z39), `strumento:<glob>` (commento di testa dei file di codice, 0.6-z47). Nel doc,
`<!-- mr:ignore-claim -->` esclude la riga.

## Prestazioni (N5)

Ricerche in blocco e indice degli identificatori in memoria. Su app-web (664 doc, 13.163 claim):
`claims`/`scan` circa 4 s, `impact HEAD` 0,55 s.

## Golden set e misure

`node tools/mr/golden.mjs --repos-root <dir>`, con i casi in
`tests/golden/cases.json` (non pubblicato: casi presi da repo privati). Risultati in
report interni (non pubblicati).

## Test

```bash
PATH="$PWD/.venv/bin:$PATH" npm test --prefix tools/mr   # claims, scan, redact, repomap, verify, remap
# test-remap usa git-filter-repo: .venv/bin/pip install -r tools/mr/requirements-test.txt
```

## Limiti noti

- `suggest-links` non vede le sezioni che non nominano codice: lì il link lo aggiunge una persona
  (skill `mr-link`). Misure in `report/0.6-c/`.
- **Dopo una riscrittura della storia del repo del codice**, `verified.commit` diventa `unresolvable`
  finché non si lancia `mr remap`.
- Su file molto attivi, un link a livello di file chiede verifiche frequenti: meglio il simbolo.
- Simboli con euristiche (livello 2). Tree-sitter (livello 1) non implementato: vedi la PR della 0.6-d.
