# Návrh: projekty, servery a prostredia v configu (časť 1)

Stav: návrh na schválenie · vetva `feature/projects-config` · 2026-12-13

## 1. Prečo

Couchman sa má stať jedným miestom na správu viacerých CouchDB inštancií.
Neskôr k nemu pribudne webové UI (Docker alebo aplikácia, štýl phpMyAdmin).
Dnes chýba toto:

- **Viac CouchDB inštancií na jednom mieste.** Dnes platí, že jedno prostredie
  je jedna `url`. Každý príkaz pracuje s jedným serverom.
- **Fauxton je pri správe design dokumentov neprehľadný.** Couchman to rieši
  už teraz cez git, ale iba pre jeden server.
- **Vo Fauxtone sa zle hľadá v dátach.** To sa vyrieši neskôr cez sofatables
  a do tejto časti nepatrí.

Táto časť vytvára **základ**, teda dátový model projektov, serverov a prostredí.
Stojí na ňom CLI aj budúce UI. Prvá funkcia, ktorú používateľ uvidí:
**založiť projekt, pridať doň pomenovaný server, pridať prostredia
(dev/test/prod) a nastaviť git ako zdroj pravdy**.

## 2. Ciele, ne-ciele, anti-ciele

**Ciele**
- Config s projektmi, servermi a prostrediami, uložený **v git repozitári**.
  Formát musia vedieť čítať aj zapisovať CLI aj budúce UI.
- Model je **čo najvšeobecnejší**:
  - prostredie môže mať viac serverov;
  - server môže patriť do viacerých prostredí;
  - prostredia na tom istom serveri sa môžu líšiť menom databázy.
- Servery majú vlastné ID a vlastné zobrazované mená.
- Server má rozsah v gite: zoznam adresárov stromu, kde smie a kde nesmie
  pôsobiť.
- Prostredie je naviazané na git vetvu.
- Všetky dnešné príkazy fungujú nad viacerými servermi prostredia.
- CLI príkazy na úpravu configu, ktoré stoja na tom istom jadre, aké neskôr
  použije UI.

**Ne-ciele tejto časti** (prídu neskôr, model im musí nechať miesto)
- Webové UI, Docker image, desktop aplikácia.
- Replikácie, `_users`, `_global_changes` a crony z náčrtu používateľa.
- Prezeranie dát (sofatables).
- Podpora Nouveau. V schéme je len ako vyhradená hodnota.
- Build z inej git vetvy, než je práve checknutá (git worktree a podobne).
- Zápis do gitu z couchmana (commit, push).

**Anti-ciele** (toto by bolo zlyhanie, aj keby to technicky fungovalo)
- Heslá v repozitári.
- Rozbité dnešné použitie v CI. `couchman validate` musí ostať offline
  a exit kódy `0/1/2` sa nemenia.
- Dve prostredia, ktoré si potichu prepisujú tie isté design dokumenty
  na tom istom serveri.
- Design dokumenty zapisované na server priamo aj replikáciou zároveň.
  Vznikajú tým `_rev` konflikty.

## 3. Obmedzenia

- Node.js 22+, ESM, bez TypeScriptu (tak ako dnes). Validácia cez `zod` 4.
- Git je zdroj pravdy. Couchman z gitu číta, ale do gitu nezapisuje.
  Zmeny configu, ktoré urobí CLI alebo UI, sú obyčajné zmeny súboru
  v pracovnom adresári. Commit robí človek.
- Heslá idú len cez env premenné (aj z `.env`), nikdy v repozitári.
- Platia existujúce pravidlá zápisu: marker `couchman.managed`, `_rev`
  z plánu, `--prune` s potvrdením a chránené prostredia s napísaním mena.

## 4. Zvážené prístupy

Kde žijú projekty, servery a prostredia:

| | Prístup | Výhoda | Nevýhoda |
|---|---|---|---|
| A | Vlastné úložisko couchmana (JSON na Docker volume) | UI mení všetko okamžite, nezávislé od repozitára | Nastavenie serverov nie je v gite |
| **B** | **Všetko v git repozitári projektu** | **Všetko verzované a revidované, CLI ostáva plnohodnotné** | Zmena v UI je zmena súboru, ktorú treba commitnúť |
| C | Štruktúra v repozitári, údaje inštalácie v úložisku | To, čo sa reviduje, je v gite | Dve miesta, zložitejšie UI |

**Zvolené: B.** Dôvod: couchman ostáva predovšetkým CLI a UI je nadstavba.
Všetko, čo CLI potrebuje, preto musí byť v repozitári.

Vzťah prostredia a servera:
- „Prostredie = skupina serverov“
- „Server nesie viac prostredí cez predponu databázy“

**Zvolené: oboje naraz (všeobecný model).** Server sa definuje raz.
Prostredie má zoznam *cieľov* (server + mapovanie mena databázy).

## 5. Dátový model

### 5.1 Súbor

- `couchman.json` v koreni repozitára. Je to JSON, aby ho UI vedelo bezpečne
  načítať a zapísať, čo pri spustiteľnom JS nejde.
- `"$schema"` odkazuje na `couchman.schema.json`. Ten je súčasťou balíka
  a generuje sa zo `zod` schémy cez `z.toJSONSchema()` (`npm run gen:schema`).
  Editor tak ponúka doplňovanie. Nahrádza to dnešný `defineConfig`.
- `"version": 2` umožní neskoršie migrácie.
- Config sa hľadá v pracovnom adresári (ako dnes). Všetky relatívne cesty
  (`git.root`, `.env`) sú relatívne k adresáru configu.

### 5.2 Príklad

Kľúče kopírujú náčrt používateľa: `projects`, `info`, `servers`,
`connection`, `databases`.

```json
{
  "$schema": "./node_modules/couchman/couchman.schema.json",
  "version": 2,
  "projects": {
    "register": {
      "info": { "name": "Register káuz" },
      "git": { "root": "couch" },
      "databases": ["cases", "users", "feeds"],
      "build": { "target": "es5", "wrap": "iife" },

      "servers": {
        "local": {
          "info": { "name": "Môj notebook" },
          "connection": { "url": "http://127.0.0.1:5984" }
        },
        "c1": {
          "info": { "name": "Produkcia BA-1" },
          "connection": {
            "url": "${COUCH_C1_URL}",
            "credentials": { "user": "${COUCH_C1_USER}", "password": "${COUCH_C1_PASSWORD}" },
            "search": { "type": "clouseau" }
          },
          "databases": "all",
          "git": { "allow": ["databases/**"], "deny": ["databases/feeds/**"] }
        },
        "c2": {
          "info": { "name": "Produkcia BA-2" },
          "connection": { "url": "${COUCH_C2_URL}", "search": { "type": "clouseau" } }
        }
      },

      "environments": {
        "dev": {
          "info": { "name": "Vývoj" },
          "git": { "branch": "develop" },
          "targets": [{ "server": "local" }]
        },
        "test": {
          "info": { "name": "Test" },
          "git": { "branch": "develop" },
          "targets": [{ "server": "c1", "dbName": "test_{db}" }]
        },
        "prod": {
          "info": { "name": "Produkcia" },
          "git": { "branch": "main" },
          "protected": true,
          "targets": [
            { "server": "c1" },
            { "server": "c2", "designDocs": "verify" }
          ]
        }
      }
    }
  }
}
```

### 5.3 Polia

**Projekt** (`projects.<id>`)

| Pole | Povinné | Význam |
|---|---|---|
| `info.name` | nie (predvolene `<id>`) | Zobrazované meno |
| `info.description` | nie | Popis pre UI |
| `git.root` | nie pri jednom projekte (automatická detekcia `couch` → `.`); áno pri viacerých | Adresár stromu (rodič `databases/` a `shared/`), relatívne ku koreňu repozitára. Umožňuje mať viac projektov v jednom repozitári. |
| `databases` | áno | Zoznam databáz, ktoré projekt spravuje, ako dnešný allowlist. Nemení sa. |
| `build.target`, `build.wrap` | nie | Dnešné `target` a `wrap` |
| `servers` | áno, aspoň jeden | Mapa serverov |
| `environments` | áno, aspoň jedno | Mapa prostredí |

**Server** (`projects.<p>.servers.<id>`)

| Pole | Povinné | Význam |
|---|---|---|
| `info.name` | nie | Vlastné pomenovanie servera |
| `connection.url` | áno | URL; môže byť `${VAR}`. Heslo v URL (`user:pass@`) je chyba validácie. |
| `connection.credentials.user` / `.password` | nie | Len `${VAR}` odkaz. Doslovná hodnota hesla je chyba validácie. |
| `connection.search.type` | nie (predvolene `clouseau`) | `clouseau` \| `none` \| `nouveau` (vyhradené: zatiaľ chyba „not supported yet“) |
| `databases` | nie (predvolene `"all"`) | `"all"` = všetky databázy projektu, alebo podmnožina z `projects.<p>.databases` |
| `git.allow` / `git.deny` | nie (predvolene allow `["**"]`, deny `[]`) | Glob vzory relatívne ku `git.root`. Určujú, ktoré design dokumenty smú ísť na tento server. Rozhoduje cesta `databases/<db>/<ddoc>`; deny má prednosť. |

**Prostredie** (`projects.<p>.environments.<id>`)

| Pole | Povinné | Význam |
|---|---|---|
| `info.name` | nie | Zobrazované meno |
| `git.branch` | nie | Vetva, z ktorej sa smie do prostredia pushovať (pozri 6.4) |
| `protected` | nie | Ako dnes: potvrdenie napísaním mena; `watch` odmieta |
| `targets` | áno, aspoň jeden | Zoznam cieľov |

**Cieľ** (`targets[]`)

| Pole | Povinné | Význam |
|---|---|---|
| `server` | áno | ID servera v tom istom projekte |
| `dbName` | nie (predvolene `"{db}"`) | Šablóna mena databázy na serveri. Zástupné symboly `{db}`, `{env}`, `{project}`. Výsledok musí byť platné meno CouchDB databázy. |
| `designDocs` | nie (predvolene `"push"`) | `push`: plan aj push. `verify`: plan ukáže rozdiel, push na tento cieľ nezapisuje (pre servery, kam design dokumenty prídu replikáciou). `skip`: design dokumenty sa tu neriešia vôbec. |

Kľúče, ktoré pribudnú v ďalších častiach podľa náčrtu: `servers.<id>.replications`,
`servers.<id>.users`, `servers.<id>.globalChanges`, `projects.<p>.crons`.
Schéma ostáva striktná (neznámy kľúč = chyba). Tieto kľúče sa pridajú,
až keď budú mať implementáciu.

### 5.4 Pravidlá validácie (offline, súčasť `couchman validate`)

1. JSON zodpovedá schéme a chyby ukazujú cestu, napr.
   `projects.register.servers.c1.connection.url: …`.
2. `targets[].server` odkazuje na existujúci server projektu.
3. `servers.<id>.databases` je podmnožina `projects.<p>.databases`.
4. Žiadne doslovné heslo: `credentials.password` musí byť `${VAR}`
   a URL nesmie obsahovať heslo.
5. `dbName` po dosadení dáva platné meno databázy
   (`^[a-z][a-z0-9_$()+/-]*$`).
6. **Kolízia:** dva ciele (v tom istom alebo v rôznych prostrediach) nesmú
   mieriť na ten istý `(server, výsledné meno databázy)`. Je to chyba.
   Chráni pred prostrediami, ktoré si prepisujú design dokumenty.
7. Ak `designDocs` nie je `skip` a v strome sú `indexes/` pre databázu
   cieľa, server nesmie mať `search.type: "none"`. Na to upozorní už
   `validate`, nie až `push`.
8. Glob vzory v `git.allow`/`deny` sa dajú skompilovať.

Validácia vracia štruktúrované chyby `{ path, message }`, aby ich UI vedelo
ukázať pri konkrétnom poli. CLI ich vypíše ako dnes.

## 6. Správanie CLI

### 6.1 Výber cieľov

Nové globálne prepínače: `--project <id>` a `--server <id>`. `--env` ostáva.

- `--project` sa dá vynechať, ak je v configu práve jeden projekt.
- `--env` sa dá vynechať, ak má projekt práve jedno prostredie (ako dnes).
- `--server` zúži prácu na ciele daného servera v rámci prostredia.
- `--db` filtruje podľa *logického* mena databázy (`cases`), nie podľa
  mena na serveri.

Výsledkom výberu je **zoznam cieľov**. Každý má: projekt, prostredie,
server, pripojenie, mapu `logické meno → meno na serveri`, režim
`designDocs` a filter rozsahu z gitu.

### 6.2 Príkazy nad viacerými cieľmi

| Príkaz | Na ktoré ciele | Poznámka |
|---|---|---|
| `plan` | všetky okrem `skip` | Výstup zoskupený podľa cieľa. Exit `2`, ak má zmeny ktorýkoľvek cieľ. Pri `verify` je zmena len informácia, ale exit `2` sa aj tak vráti, lebo ide o rozdiel oproti gitu. |
| `push` | len `push` | Jeden spoločný plán, **jedno potvrdenie za celé prostredie** (chránené: napísať meno raz). Druhé potvrdenie pri prestavbe indexov tiež len raz. Zápis prebieha cieľ po cieli v poradí z configu. Pri chybe sa zastaví, vypíše, ktoré ciele sú hotové, a exit je `1`. `--continue-on-error` pokračuje ďalšími cieľmi. |
| `watch` | len `push` | Ako dnes, odmieta chránené prostredie |
| `warm`, `info` | všetky okrem `skip` | Indexy sa stavajú na každom serveri zvlášť |
| `promote` | len `push` | Alias dokument sa zapíše na každý push cieľ |
| `fixtures push` | len `push` | |
| `pull` | presne jeden cieľ | Ak má prostredie viac cieľov, vyžaduje `--server` |
| `validate` | žiadne (offline) | Validuje aj config podľa 5.4 |
| `new` | žiadne | Pracuje v `git.root` zvoleného projektu |

Formát (`--json`): výsledok je pole `{ project, env, server, plan, result }`.
Výstup pre človeka má pre každý cieľ hlavičku, napr.
`── prod / c1 (Produkcia BA-1) ──`.

### 6.3 Rozsah z gitu

Design dokumenty, ktoré sa posielajú na cieľ, prechádzajú filtrami:

1. databázy projektu (`projects.<p>.databases`),
2. databázy servera (`servers.<id>.databases`),
3. `git.allow`/`git.deny` servera podľa cesty `databases/<db>/<ddoc>`,
4. `--db` a `--ddoc` z príkazového riadku.

Strom aj `fixtures/<db>/` vždy používajú **logické** mená databáz. Na meno
na serveri ich prekladá `dbName` cieľa. `pull` prekladá opačne a zapisuje
do `git.root` projektu.

Mazanie (`--prune`) zvažuje len design dokumenty, ktoré sú **v rozsahu**.
Spravovaný dokument mimo rozsahu sa nikdy nezmaže. Rozsah tak chráni aj
pred zmazaním.

### 6.4 Väzba prostredia na git vetvu

Ak má prostredie `git.branch`:

- `push`, `watch`, `promote` a `fixtures push` overia, že aktuálna vetva
  (`git rev-parse --abbrev-ref HEAD`) je táto vetva.
- Pri **chránenom** prostredí je nesúlad chyba a pracovný adresár musí byť
  čistý (`git status --porcelain` je prázdne).
- Pri nechránenom prostredí je nesúlad len varovanie.
- `plan` iba upozorní a nikdy neskončí chybou kvôli vetve.
- V CI býva detached HEAD. Vetvu vtedy berie z `COUCHMAN_GIT_BRANCH`.
  Ak nie je nastavená, chránené prostredie skončí chybou.
- Keď git nie je k dispozícii a prostredie má `git.branch`, nasleduje chyba
  pre chránené a varovanie pre ostatné.

Build vždy prebieha z pracovného adresára (ako dnes). Vetva je kontrola,
nie zdroj.

### 6.5 Prihlasovacie údaje

- Hodnoty `${VAR}` sa dosadzujú z `process.env` **až pri výbere cieľa**,
  takže chýbajúca premenná pre nepoužitý server nevadí. Pre použitý server
  je to chyba s menom premennej.
- Ak má repozitár v koreni `.env`, načíta sa cez `process.loadEnvFile`
  (Node 22). Už nastavené premenné majú prednosť.
- Ak server nemá `credentials`, poradie je:
  `COUCHMAN_<SERVER>_USER/PASSWORD` (ID servera veľkými písmenami,
  `-` → `_`), potom `COUCHMAN_USER/PASSWORD`.

### 6.6 Marker

Marker spravovaného dokumentu dostane navyše `project`, `env` a `server`
(informačne, z porovnania sa vynechávajú ako ostatné polia markera).
Ak `push` narazí na spravovaný dokument, ktorého `marker.project` je iný
projekt, odmietne ho zmeniť alebo zmazať. Je to chyba, cudzí projekt sa
nikdy neprepíše.

### 6.7 Nové príkazy na úpravu configu

Tenké CLI nad jadrom `src/config/edit.js`. To isté jadro bude volať UI.

```
couchman project add <id> [--name] [--root] [--db <name>...]
couchman server  add <project>/<id> --url <url|${VAR}> [--name] [--search clouseau|none]
                     [--allow <glob>...] [--deny <glob>...] [--db <name>...]
couchman env     add <project>/<id> [--name] [--branch] [--protected]
couchman env     target <project>/<env> <server> [--db-name <šablóna>] [--design-docs push|verify|skip]
couchman project|server|env  rename|remove ...
couchman config  show [--json]          # výsledný config po doplnení predvolených hodnôt
                                        # (`${VAR}` ostáva odkazom, hodnoty sa nevypisujú)
couchman config  migrate                # couchman.config.js → couchman.json
```

Pravidlá jadra:

- Každá operácia je čistá funkcia `(config, args) → config`, nasleduje
  plná validácia (5.4) a až potom zápis.
- Zápis je atomický (dočasný súbor + rename). Zachová poradie kľúčov
  a 2-medzerové odsadenie, aby boli diffy v gite malé.
- `rename` mení len `info.name`. ID sa nemení, lebo naň odkazujú ciele.
  Zmena ID je `remove` + `add`.
- `remove` servera, na ktorý odkazuje cieľ, je chyba s výpisom prostredí,
  ktoré ho používajú.
- Prvý `project add` v repozitári bez configu vytvorí `couchman.json`
  so `$schema` a `version`.

## 7. Spätná kompatibilita

- Ak existuje len `couchman.config.js`, načíta sa ako dnes a vnútorne sa
  prevedie na model v2:
  - jeden projekt `default`;
  - každé prostredie dostane jeden server s rovnakým ID a jeden cieľ;
  - `databases`, `target` a `wrap` prejdú do projektu.
  - Vypíše sa upozornenie na `couchman config migrate`.
- Ak existujú oba súbory, je to chyba (nejednoznačné).
- `migrate` zapíše `couchman.json`. Hodnoty z `process.env` sa z vyhodnoteného
  JS nedajú spätne zistiť. Preto prázdna URL dostane `${COUCHMAN_URL}`,
  ostatné sa zapíšu doslovne. Na konci sa vypíše výzva skontrolovať výsledok
  pred commitom. Starý súbor sa nemaže.
- `defineConfig` ostáva exportovaný pre starý formát.
- Dnešné testy musia prejsť bez zmeny správania pre starý config.

## 8. Testovanie

- **Unit:**
  - schéma a validácia 5.4 (každé pravidlo zvlášť);
  - dosadzovanie `${VAR}`;
  - výber cieľov (6.1);
  - filtre rozsahu (6.3);
  - šablóny `dbName`;
  - kontrola vetvy (git ako injektovaná funkcia);
  - prevod starého configu;
  - operácie `edit.js` vrátane zachovania formátovania;
  - `plan`/`push` nad viacerými cieľmi s falošnými klientmi, vrátane
    zastavenia pri chybe a `--continue-on-error`.
- **Integrácia:**
  - jeden CouchDB s dvoma prostrediami cez `dbName` (lacné);
  - dva CouchDB kontajnery v jednom prostredí, druhý bez Clouseau
    a so `search.type: "none"` a bez indexov v rozsahu, s overeným
    `plan` → `push` → `plan` bez zmien na oboch.
- **Golden:** dvojnásobný `plan` nad viacerými cieľmi bez zmien.

## 9. Na rozhodnutí implementátora

- Knižnica na glob (napr. `picomatch`) alebo vlastná jednoduchá implementácia.
- Presná podoba výstupu `plan` pre viac cieľov v rámci hlavičiek zo 6.2.
- Vnútorné rozdelenie modulov (`src/config/*`, `src/targets/*`).
- Poradie úprav príkazov pri implementácii.
- Aktualizácia `CLAUDE.md`, README a `couchman.config.example.js`
  (pribudne `couchman.example.json`).
