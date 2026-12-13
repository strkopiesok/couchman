# Zadanie: `couchman` — utilita na správu CouchDB databáz a design dokumentov

Nástupca `cm.js`. Rovnaká základná myšlienka — **design dokumenty žijú v gite ako súbory, nie vo Fauxtone** — ale bez slabých miest pôvodného skriptu.

Používa sa v projekte Register káuz (`backend-zadanie.md`), takže musí vedieť okrem `views` aj **Clouseau search indexy**.

## 1. Čo utilita robí

1. Načíta strom súborov z `databases/`, poskladá z neho design dokumenty.
2. Porovná ich s tým, čo je v CouchDB, a ukáže **plán zmien**.
3. Po potvrdení ich zapíše (insert / update / delete).
4. Voliteľne zahreje views a search indexy, aby prvý používateľ nečakal na build.
5. Vie ten istý strom aj stiahnuť späť z databázy (`pull`) — na prevzatie existujúcej databázy.
6. Vie nahrať seed dokumenty (feedy, prvý admin) ako fixtures.

Čo **nerobí**: migrácie dát, transformácie dokumentov, replikáciu. To je iný nástroj.

## 2. Stack

- **Node.js 22 LTS**, **TypeScript**, ESM. Distribuované ako `bin` v repozitári projektu (`npm run couch -- plan`), nie ako globálny balík.
- Klient **nano** (`cradle` je mŕtvy od 2016 a je hlavný dôvod, prečo pôvodný skript nevie moderné veci).
- CLI: **commander** alebo **citty**, farby cez **picocolors** (nie chalk — ESM problémy), prompty cez **@clack/prompts**.
- Parsovanie a bundling JS: **esbuild** (nahrádza esprima + escodegen + ručný regex na includes).
- Konfigurácia: **zod** schéma nad env + config súborom.
- Diff: **diff** (unified) na zobrazenie zmien vo funkciách.

## 3. Štruktúra súborov

```
/couch
  couch.config.ts              prostredia, whitelist databáz
  /databases
    /register                  názov databázy
      /search                  → _design/search
        meta.json              language, options, autoupdate
        /views
          /by_case_children
            map.js
            reduce.js          alebo v meta.json: { "reduce": "_count" }
        /indexes               → Clouseau search indexy
          /entities
            index.js
            meta.json          { "analyzer": ..., "default_analyzer": ... }
        /filters
          published.js         jeden súbor = jedna funkcia
        /updates
          touch.js
        validate_doc_update.js
      /_lib                    zdieľaný kód len pre túto databázu
        person.js
  /shared                      zdieľaný kód naprieč databázami
    normalize.js
    sourced.js
  /fixtures
    /register
      feeds.json
      users.json
```

Pravidlá:

- **Adresár = mapa funkcií** (`views`, `indexes`, `filters`, `updates`, `shows`, `lists`), **súbor v koreni ddoc = skalárne pole** (`validate_doc_update.js`, `rewrites.json`).
- `meta.json` je jediné miesto pre neskriptové polia. Pôvodný skript toto nemal a preto nevedel zapísať `options.partitioned`, builtin reduce ani analyzer — to treba opraviť.
- Neznámy adresár alebo prípona = **chyba**, nie tiché preskočenie. Tichý pass je najhorší možný default pri nástroji, ktorý zapisuje do produkčnej databázy.
- Súbory a adresáre začínajúce `.` alebo `_` (okrem `_lib`) sa ignorujú.

## 4. Zdieľaný kód namiesto `//INCLUDE:`

Pôvodné `//INCLUDE:subor:DONE` bolo textové nahradenie regexom: bez kontroly cyklov, bez source mapy, s chybovou hláškou ukazujúcou na vygenerovaný tmp súbor.

Nahrádza sa **skutočným importom**:

```js
// databases/register/search/indexes/entities/index.js
import { deaccent, tokenize } from "../../../../../shared/normalize.js";

export default function (doc) {
  if (doc.type !== "case") return;
  index("title", doc.title, { store: true });
  index("title_norm", deaccent(doc.title));
}
```

- Buildne to **esbuild** do jedného sebestačného výrazu. Import mimo `_lib` / `shared` = chyba (žiadny `node_modules` v query serveri).
- **Target `es5`.** CouchDB query server beží na SpiderMonkey a podľa buildu nemusí vedieť arrow funkcie, `let`, template literaly ani `String.prototype.normalize`. Transpiláciou na ES5 sa tento problém odstráni raz a navždy — pôvodný skript ho nechal na autorovi view.
- Výsledok musí byť reťazec, ktorý sa v CouchDB vyhodnotí na funkciu. Default wrapper: `(function(){ …helpery…; return function(doc){…}; })()`. Fallback `--wrap=inline` vloží helpery dovnútra tela funkcie. Obe varianty musia mať test, ktorý ich naozaj spustí proti CouchDB, nie len skontroluje syntax.
- `//INCLUDE:` sa podporuje ešte jednu verziu, s deprecation warningom, aby sa dal starý strom migrovať postupne.

## 5. Diakritika a kódovanie

Tri rôzne veci, všetky tri boli v pôvodnom skripte tiché míny:

**5.1 Názvy súborov.** macOS vracia názvy v NFD, Linux v NFC. Ten istý repozitár tak na Macu a v CI vygeneruje **rozdielne názvy views**, a nasadenie z CI ticho zmaže a znovu vytvorí index. Preto: každý názov cesty sa pred použitím normalizuje na **NFC**, a názov mimo `[a-z0-9_]` je varovanie (`--strict` = chyba). Diakritika patrí do obsahu, nie do názvov views.

**5.2 Obsah súborov.** Čítanie explicitne ako UTF-8, odstránenie BOM, normalizácia CRLF → LF pred porovnaním. Bez toho jeden Windows commit prepíše všetky ddocs a plán ukáže sto zmien, kde nie je žiadna.

**5.3 Diakritika v dátach.** `shared/normalize.js` je súčasť dodávky, nie príklad. Obsahuje:
- `deaccent(s)` — mapovanie cez tabuľku (á→a, ä→a, č→c, ď→d, é→e, í→i, ĺ→l, ľ→l, ň→n, ó→o, ô→o, ŕ→r, š→s, ť→t, ú→u, ý→y, ž→z + veľké písmená). **Nie cez `normalize("NFD")`** — v query serveri nemusí existovať.
- `fold(s)` — deaccent + lowercase + zjednotenie whitespace.
- `tokenize(s)` — rozpad na tokeny pre Lucene.
- `slovakCaseStems(name)` — odrezanie bežných pádových koncoviek pre matching mien.

Tieto helpery používa index `entities` aj matcher vo workeri, takže musia byť **jeden zdroj pravdy** — utilita ich len bundluje do ddoc, worker ich importuje priamo.

## 6. CLI

```
couchman plan      [--env=] [--db=] [--ddoc=]     diff, nič nezapisuje
couchman push      [--env=] [--yes] [--prune]     aplikuje plán
couchman pull      --db= [--out=]                 stiahne ddocs do stromu
couchman validate                                 offline: parse + bundle + target check
couchman warm      [--views] [--indexes] [--db=]  zahriatie
couchman info      [--db=]                        veľkosť indexov, stav buildu
couchman watch     [--env=local]                  push pri zmene súboru (debounce 300 ms)
couchman fixtures  push [--db=]                   seed dokumenty
couchman new view|index <db>/<ddoc>/<name>        scaffolding
```

- `plan` je samostatný príkaz a `push` ho vždy spustí a zobrazí pred zápisom. Terraform model, nie „stlač y do 60 sekúnd".
- `validate` nepotrebuje databázu — to je krok v CI.
- Exit kódy: `0` bez zmien, `2` sú zmeny (pre `plan` v CI), `1` chyba.
- `--json` výstup pre všetky príkazy.

## 7. Bezpečnosť zápisu

Toto je najdôležitejšia zmena oproti `cm.js`, ktorý zmazal každý design dokument, ktorý nenašiel v strome.

- Utilita spravuje **len ddocs, ktoré sama vytvorila**. Zapisuje do nich `couchman: { managed: true, source: "databases/register/search", pushed_at, git_sha }`. Nespravovaný ddoc sa v pláne vypíše ako „ignorovaný", nikdy sa nemaže.
- Mazanie spravovaných ddocs len s `--prune` a s explicitným potvrdením názvu.
- Zápis ide vždy s `_rev` z plánu. Ak sa medzitým zmenil, je to **konflikt a chyba**, nie retry s novým revom.
- Prostredie má v konfigurácii `protected: true` (produkcia) → `push` vyžaduje potvrdenie napísaním názvu prostredia, `--yes` samo nestačí.
- Vytvorenie databázy je samostatná operácia (`--create-db`), nie vedľajší efekt pushu.
- Prihlasovacie údaje nikdy v repozitári — env premenné, `.env` v `.gitignore`. `config.local.json` z pôvodného riešenia zaniká.

## 8. Detekcia zmien a plán

- Porovnáva sa **normalizovaný** ddoc (bez `_rev`, bez `couchman.pushed_at`), aby sa nehlásili prázdne zmeny.
- Plán rozlišuje závažnosť:
  - `~ view map` → **rebuild view**, dá sa prežiť
  - `~ index function` alebo `~ analyzer` → **kompletný rebuild Lucene indexu**, môže trvať hodiny
  - `~ meta` bez dopadu na index → lacné
- Pri zmene, ktorá vyvolá rebuild, sa v pláne vypíše výstraha a `push` si vyžiada extra potvrdenie.
- Diff sa zobrazuje unified, po riadkoch funkcie, nie ako dva JSON balíky vedľa seba.

## 9. Clouseau a search indexy

- Utilita musí pri štarte overiť, že Clouseau beží (`GET /_search_analyze` alebo dotaz na existujúci index). Ak nie, `push` search indexov skončí chybou — nie tichým zápisom ddoc, ktorý potom pri prvom dotaze padne.
- `warm --indexes` posiela `q=*:*&limit=0` na každý index a čaká na odpoveď; `info` vypíše veľkosť indexu a či prebieha build.
- **Podpora verzionovaného nasadenia.** Keďže zmena indexovacej funkcie znamená build od nuly, utilita vie:
  1. `push --as=search_v2` — nasadí strom `search` pod iným názvom ddoc,
  2. `warm --ddoc=search_v2` — počká na dobehnutie,
  3. `promote search_v2 → search` — prepíše alias v konfiguračnom dokumente aplikácie,
  4. `push --prune` neskôr zmaže starú verziu.

  Bez tohto kroku každý deploy znamená výpadok vyhľadávania.
- Analyzer sa zapisuje z `meta.json`, aby sa nedal zabudnúť a nespadlo to na default.

## 10. Fixtures

Seed dokumenty ako JSON súbory, upsert podľa `_id`:

- `feeds.json` — sledované médiá,
- `users.json` — **bez hesiel**; prvý admin sa podľa `backend-zadanie.md` zakladá ručne, fixture obsahuje len šablónu s prázdnym `password_hash` a odmietne sa nahrať, ak je vyplnený.
- Fixture nikdy neprepíše dokument, ktorý bol upravený človekom (porovnanie `couchman.fixture_hash` uloženého pri poslednom nahratí). Konflikt sa vypíše, nerieši sa automaticky.

## 11. Výstup a logovanie

- Priebežný výstup je stručný; **na konci jedna súhrnná tabuľka** — databáza, +insert ~update -delete, varovania. Pôvodný trik s `console.postponed` (prepísanie globálneho `console`) sa nahrádza tým, že sa výsledky zbierajú do štruktúry a vypíšu naraz.
- Varovania a chyby idú na stderr, dáta na stdout, aby sa dalo pipe-ovať.
- `--verbose` pre detail, default ticho o veciach, kde sa nič nezmenilo.

## 12. Čo z `cm.js` zámerne zaniká

- `cradle` → `nano`.
- Interaktívne „stlač y", raw mode na stdin a 60-sekundový AFK timeout → `plan` / `push --yes`.
- `esprima` + `escodegen` + tmp súbor s vygenerovaným kódom → esbuild s normálnou chybovou hláškou a source mapou na pôvodný súbor.
- `//INCLUDE:x:DONE` → importy.
- `config.local.json` → env + prostredia.
- Prefix `dev_` pre databázy → pomenované prostredia v konfigurácii.
- Mazanie všetkého, čo nie je v strome → `managed` marker a `--prune`.
- Hardkódované výnimky typu `if (item._id !== "_design/nom" && db_name !== "task")` → nič také; ak treba niečo ignorovať, patrí to do konfigurácie.
- `try/catch`, ktorý chybu zaloguje a pokračuje ďalej → chyba zastaví beh, ak nie je `--continue-on-error`.

## 13. Testy

- Jednotkové: skladanie ddoc zo stromu, normalizácia NFC/BOM/CRLF, detekcia zmien, `deaccent` nad celou slovenskou abecedou.
- Integračné proti CouchDB **s Clouseau** v Dockeri (testcontainers): push → čítanie ddoc → spustenie view aj `_search` → overenie, že zbundlovaná funkcia naozaj beží v query serveri. Toto je jediný test, ktorý zachytí nekompatibilitu so SpiderMonkey.
- Golden test na `plan`: rovnaký strom dvakrát za sebou = žiadne zmeny.

## 14. Zostáva otvorené

1. **Verzia SpiderMonkey** v cieľovom CouchDB image — určuje, či stačí target `es5`, alebo sa dá ísť vyššie. Zistiť pri stavaní image s Clouseau.
2. **Kde žije alias ddoc** pri verzionovanom nasadení — konfiguračný dokument v databáze, alebo env premenná aplikácie. Prvé je flexibilnejšie, druhé priehľadnejšie.
3. **Či `pull` má byť obojsmerný** (round-trip), alebo len jednorazová pomôcka pri prevzatí existujúcej databázy. Obojsmerný znamená formátovanie kódu na výstupe a tým aj šum v diffe.
