# MR — Relational Metadata

**MR** gives Markdown documentation two things:

1. **Frontmatter with relations.** Every doc declares what it is (`type`, `status`, `owner`), when it was last updated, and which other docs it depends on. A scanner computes inverse relations, freshness and the document registry.
2. **Documentation ↔ code checks.** The `mr` command reads the claims a doc makes (paths, commands, environment variables, endpoints, tables, function names) and looks for them in the code. It tells you which docs have fallen behind and which docs to recheck after a code change.

Everything is deterministic: no LLM API, no server, no writes without `--write`. The judgment-heavy part (proposing frontmatter, re-reading drift) is done by the [Claude Code](https://claude.com/claude-code) skills in `.claude/skills/`, always with the user's approval.

> **Status:** experimental, format 0.6. Used daily on a few dozen repositories, but the command interface may still change. The version is in `tools/mr/package.json`.

**Documentation and messages are in Italian.**

## Requirements

- Node.js 18 or higher (CI tests 20 and 22)
- git
- Python 3.10 or higher, only for the knowledge graph (`tools/mr-kg`)

## Installation

Dependencies are local to each tool and pinned by lockfiles:

```bash
npm ci --prefix tools/mr-validate && npm ci --prefix tools/mr-scanner && npm ci --prefix tools/mr
python3 -m venv .venv && .venv/bin/pip install -r tools/mr-kg/requirements.txt -r tools/mr/requirements-test.txt
```

## Usage in short

```bash
# frontmatter: validation (always read-only)
node tools/mr-validate/mr-validate.mjs --profile light <directory>

# registry and freshness: preview; with --write updates matrix.md and mr-status.json
node tools/mr-scanner/mr-scanner.mjs <directory> [--write --profile light]

# doc ↔ code (read-only)
node tools/mr/mr.mjs claims <doc|directory> [--code-repo <dir>]   # doc claims searched in the code
node tools/mr/mr.mjs scan   <doc|directory>                        # claims + doc → code anchor drift
node tools/mr/mr.mjs impact <commit|a..b|--staged>                # docs to recheck after a change
node tools/mr/mr.mjs coverage [<repo>]                            # entry points no doc cites
node tools/mr/mr.mjs env [<repo>]                                 # variables read from code ↔ lists (.env*.example or docs)
node tools/mr/mr.mjs stato [<repo>]                               # where the repo stands with MR and the next step
node tools/mr/mr.mjs vivi <repo> --senza-frontmatter              # live docs still without frontmatter
node tools/mr/mr.mjs date <doc|directory>                         # created and last_updated from git

# writes, only with --write and only in the listed docs
node tools/mr/mr.mjs verify <doc>[#section] [--write]            # anchors verified at the current commit
node tools/mr/mr.mjs suggest-links <doc|directory> [--write]     # anchors proposed by claims
node tools/mr/mr.mjs rivisto <doc> [--write]                     # doc re-read and still true: last_updated
```

The full guide is in [`docs/guida.md`](docs/guida.md); command details are in [`tools/mr/README.md`](tools/mr/README.md).

## Frontmatter example (light profile)

```yaml
---
mr_version: '0.6'
id: app/deploy-guide
title: "Deploy guide"
type: how-to
owner: team-app
status: active
created: '2026-05-12'
last_updated: '2026-09-30'
depends_on:
  - id: app/architecture
    reason: describes the services the deploy updates
---
```

## Structure

| Path | Contents |
|---|---|
| [`matrix.md`](matrix.md) | schema, vocabulary, rules and operational instructions: the source of truth for the format |
| `formato_MR_v0.3.md`, `formato_MR_v0.*_delta.md` | format specification and per-version changes |
| `tools/mr-validate/` | frontmatter validator (JSON Schema, integrity, freshness) |
| `tools/mr-scanner/` | document registry, inverse relations, freshness propagation |
| `tools/mr/` | `mr` command (doc ↔ code) and `giro.mjs` (periodic multi-repo check) |
| `tools/mr-kg/` | deterministic RDF knowledge graph and SPARQL querying |
| `.claude/skills/` | Claude Code skills: `mr-tag`, `mr-link`, `mr-drift-review`, `mr-giro`, `mr-query` |
| `docs/guida.md` | usage guide |

## Where this repo comes from

This repo is the **public copy** of a private development repo and is updated from it every day. In the public copy:

- project, organization and path names in examples and tests are **placeholders** (`acme/app-web`, `portale-b`, `/home/user/…`);
- references to `report/`, `handoff/` or a PRD point to internal development notes that are not published.

## Contributing

Issues and pull requests are welcome: read [`CONTRIBUTING.md`](CONTRIBUTING.md). For a vulnerability, see [`SECURITY.md`](SECURITY.md). Participants follow the [code of conduct](CODE_OF_CONDUCT.md).

## License

[Apache License 2.0](LICENSE). See also [`NOTICE`](NOTICE).

---

# MR — Metadati Relazionali

**MR** dà alla documentazione markdown due cose:

1. **Un frontmatter con relazioni.** Ogni doc dichiara cosa è (`type`, `status`, `owner`), quando è
   stato aggiornato e da quali altri doc dipende. Uno scanner calcola le relazioni inverse, la
   freschezza e il registro dei doc.
2. **Un controllo doc ↔ codice.** Il comando `mr` legge le affermazioni dei doc (path, comandi,
   variabili d'ambiente, endpoint, tabelle, nomi di funzione) e le cerca nel codice. Così dice quali
   doc sono rimasti indietro, e quali doc ricontrollare dopo una modifica al codice.

Tutto è deterministico: nessuna API LLM, nessun server, nessuna scrittura senza `--write`. La parte
che richiede giudizio (proporre un frontmatter, rileggere una deriva) la fanno le skill di
[Claude Code](https://claude.com/claude-code) in `.claude/skills/`, sempre con l'ok di chi le usa.

> **Stato:** sperimentale, formato 0.6. Usato ogni giorno su qualche decina di repo, ma l'interfaccia
> dei comandi può ancora cambiare. La versione è in `tools/mr/package.json`.

## Requisiti

- Node.js 18 o superiore (la CI prova 20 e 22)
- git
- Python 3.10 o superiore, solo per il knowledge graph (`tools/mr-kg`)

## Installazione

Le dipendenze sono locali a ogni strumento e fissate dai lockfile:

```bash
npm ci --prefix tools/mr-validate && npm ci --prefix tools/mr-scanner && npm ci --prefix tools/mr
python3 -m venv .venv && .venv/bin/pip install -r tools/mr-kg/requirements.txt -r tools/mr/requirements-test.txt
```

## Uso in breve

```bash
# frontmatter: validazione (sempre sola lettura)
node tools/mr-validate/mr-validate.mjs --profile light <cartella>

# registro e freschezza: anteprima; con --write aggiorna matrix.md e mr-status.json
node tools/mr-scanner/mr-scanner.mjs <cartella> [--write --profile light]

# doc ↔ codice (sola lettura)
node tools/mr/mr.mjs claims <doc|cartella> [--code-repo <dir>]   # affermazioni del doc cercate nel codice
node tools/mr/mr.mjs scan   <doc|cartella>                        # claims + deriva delle ancore doc → codice
node tools/mr/mr.mjs impact <commit|a..b|--staged>                # doc da ricontrollare dopo una modifica
node tools/mr/mr.mjs coverage [<repo>]                            # punti d'ingresso che nessun doc cita
node tools/mr/mr.mjs env [<repo>]                                 # variabili lette dal codice ↔ elenchi (.env*.example o doc)
node tools/mr/mr.mjs stato [<repo>]                               # a che punto è il repo con MR e qual è il passo dopo
node tools/mr/mr.mjs vivi <repo> --senza-frontmatter              # doc vivi ancora senza frontmatter
node tools/mr/mr.mjs date <doc|cartella>                          # created e last_updated da git

# scritture, solo con --write e solo nei doc indicati
node tools/mr/mr.mjs verify <doc>[#sezione] [--write]            # ancore verificate al commit corrente
node tools/mr/mr.mjs suggest-links <doc|cartella> [--write]       # ancore proposte dalle affermazioni
node tools/mr/mr.mjs rivisto <doc> [--write]                      # doc riletto e ancora vero: last_updated
```

La guida completa è in [`docs/guida.md`](docs/guida.md); il dettaglio dei comandi è in
[`tools/mr/README.md`](tools/mr/README.md).

## Un esempio di frontmatter (profilo light)

```yaml
---
mr_version: '0.6'
id: app/guida-deploy
title: "Guida al deploy"
type: how-to
owner: team-app
status: active
created: '2026-05-12'
last_updated: '2026-09-30'
depends_on:
  - id: app/architettura
    reason: descrive i servizi che il deploy aggiorna
---
```

## Struttura

| Path | Cosa contiene |
|---|---|
| [`matrix.md`](matrix.md) | schema, vocabolario, regole e istruzioni operative: la sorgente di verità del formato |
| `formato_MR_v0.3.md`, `formato_MR_v0.*_delta.md` | specifica del formato e modifiche per versione |
| `tools/mr-validate/` | validatore del frontmatter (JSON Schema, integrità, freschezza) |
| `tools/mr-scanner/` | registro dei doc, relazioni inverse, propagazione della freschezza |
| `tools/mr/` | comando `mr` (doc ↔ codice) e `giro.mjs` (controllo periodico su più repo) |
| `tools/mr-kg/` | knowledge graph RDF deterministico e query SPARQL |
| `.claude/skills/` | skill di Claude Code: `mr-tag`, `mr-link`, `mr-drift-review`, `mr-giro`, `mr-query` |
| `docs/guida.md` | guida d'uso |

## Da dove viene questo repo

Questo repo è la **copia pubblica** di un repo di sviluppo privato, e si aggiorna da lì ogni giorno.
Nella copia pubblica:
- i nomi di progetti, organizzazioni e percorsi negli esempi e nei test sono **segnaposto**
  (`acme/app-web`, `portale-b`, `/home/utente/…`);
- i rimandi a `report/`, `handoff/` o a un PRD indicano note di sviluppo interne, non pubblicate.

## Contribuire

Issue e pull request sono benvenute: leggi [`CONTRIBUTING.md`](CONTRIBUTING.md). Per una
vulnerabilità vedi [`SECURITY.md`](SECURITY.md). Chi partecipa segue il
[codice di condotta](CODE_OF_CONDUCT.md).

## Licenza

[Apache License 2.0](LICENSE). Vedi anche [`NOTICE`](NOTICE).
