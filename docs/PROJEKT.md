# AuraMusica – projekt dokumentáció (v2.1)

> Ez a dokumentum a tantárgyi követelményekhez készült. Lefedi a második melléklet
> („Problémából Szoftver – Agilis Fejlesztés”) kötelező elemeit: projektalapadatok,
> három csapatszerep, I–IV. fázisú ütemezés, Ishikawa / 5 Miért, Crazy 8s, MoSCoW,
> stakeholder- és szerepmatrix, Figma/wireframe, Git workflow, PM tábla, tesztelés,
> beadandó munkák, 10 perces termékdemó és értékelési szempontrendszer.

## 1. Projekt alapadatok és áttekintés

### 1.1 Alapadatok

| Szempont | Megvalósítás |
| --- | --- |
| Munkaforma | Kiscsoportos projektmunka (2–3 fő) |
| Platform | Webes alkalmazás, kötelezően reszponzív mobil- és desktop nézettel |
| Projekttermék | Valós problémát megoldó szoftver: saját zenei könyvtár, lejátszás és rendszerezés |
| Projektmenedzsment | Trello / Jira / Kanban tábla, sprint jellegű tervezés |
| Verziókövetés | Git + GitHub (`https://github.com/SpinoDoo/AuraMusica`) |
| Tervezőeszköz | Figma (wireframe-ek, komponensek, prototípus) |
| Futtatás | `npm start`, helyi szerver (`http://127.0.0.1:3000`), opcionálisan Docker Compose |
| Élő környezet | A leadáskor megadott élő link vagy helyi szerverről azonnal indítható projekt |

### 1.2 A termék

Az AuraMusica egy saját üzemeltetésű zenei könyvtár és streaming webalkalmazás. A cél egy kis
zenegyűjtemény feltöltése, rendszerezése és lejátszása, személyes statisztikákkal, kedvencekkel,
lejátszási listákkal és szinkronizált dalszövegekkel.

A megoldott valós probléma: a helyi MP3-gyűjtemények szétszórtan, fájlrendszerben élnek, nehezen
kereshetők, nincs egységes lejátszási lista- és statisztikakezelés, illetve a barátokkal való
megosztás is körülményes. Az AuraMusica ezt egy böngészőből használható, saját szerveren futó
rendszerré alakítja.

### 1.3 Technológia

- **Kliens:** függőség nélküli SPA (HTML, CSS, vanilla JS), magyar/angol felület.
- **Szerver:** Node.js 20+, Express 5, better-sqlite3, JWT, bcrypt, multer.
- **Adat:** SQLite (`music.db`), helyi `music/` és `covers/` mappa.
- **Üzemeltetés:** Oracle Cloud + Caddy HTTPS, opcionálisan Docker Compose.
- **Minőség:** 20 API-teszt ideiglenes adatbázison, `node --check`, OpenAPI-leírás.

### 1.4 A v2.1 fő értéke

- Album-, előadó-, lista- és megosztottlista-oldalak.
- Csoportos keresés és előadó-rádió.
- Listák átrendezése, átnevezése, duplikálása, megosztása és másolása.
- A jelenlegi lejátszási sor mentése új listaként, illetve a következő dalok törlése.
- **Lejátszási lista import** beillesztett `Előadó - Cím` listából vagy Spotify/YouTube Music
  exportból (CSV, M3U, JSON); a meglévő dalokat a könyvtárhoz párosítja, a hiányzókat feltöltésre
  kínálja. Az importálás nem tölt le zenét harmadik féltől.
- Nyilvános profil, Wrapped kártya, admin moderáció.
- Dal- és albumszerkesztés, többfájlos feltöltés folyamatjelzéssel.
- Telepíthető PWA, teljes képernyős dalszöveg, lejátszási sebesség.

## 2. Scope és MoSCoW

| Prioritás | Elem | Állapot |
| --- | --- | --- |
| Must | Regisztráció, bejelentkezés, JWT, jogosultságok | Kész |
| Must | MP3 feltöltés, lejátszás, albumok, keresés | Kész |
| Must | Kedvencek, lejátszási listák, LRC dalszöveg | Kész |
| Must | Profil statisztikák, hallgatási előzmények | Kész |
| Must | Biztonsági fejlécek, validáció, migrációk, hibakezelés | Kész |
| Must | Reszponzív mobil- és desktop elrendezés | Kész |
| Should | Lista részletek, átrendezés, megosztás, másolás | Kész |
| Should | Album/előadó oldalak, csoportos keresés, rádió | Kész |
| Should | Nyilvános profil, Wrapped kártya | Kész |
| Should | Dal-/albumszerkesztés, többfájlos feltöltés | Kész |
| Should | PWA, teljes képernyős dalszöveg, sebesség | Kész |
| Should | Admin moderáció, feltöltési kvóta | Kész |
| Should | Lejátszási lista import (CSV/M3U/JSON, könyvtárpárosítás, hiányzó dalok) | Kész |
| Could | Egyenlítő, gapless, ReplayGain | Elhalasztva |
| Could | Valós idejű közös lista/queue szinkron | Elhalasztva |
| Could | E-mail verifikáció, jelszó-reset, 2FA | Elhalasztva |
| Won't (most) | Fizetés, több-bérlős SaaS, transzkódolás | Nem cél |
| Won't (most) | Automatikus audioripipelés Spotify/YouTube Music felől (yt-dlp) | Tudatosan nem cél: platformfeltételek és szerzői jogok |

A scope-on kívüli elemeket a roadmap és a „Deferred” lista tartalmazza; ezek nem hiányzó
követelmények, hanem tudatosan elhalasztott vagy jogilag nem vállalható funkciók.

## 3. Stakeholder térkép

| Stakeholder | Érdek | Hatás | Kezelés |
| --- | --- | --- | --- |
| Hallgató / végfelhasználó | Gyors lejátszás, jó keresés, saját lista | Magas | Felhasználói teszt, visszajelzés |
| Rendszergazda (admin) | Moderáció, biztonság, mentés | Magas | Admin nézet, naplók, backup |
| Oktató / értékelő | Követelmények, dokumentáció, demó | Közepes | Ez a dokumentum, demó script |
| Üzemeltető | Stabil deploy, HTTPS, erőforrás | Közepes | Caddy, Docker, health check |
| Zenekar / előadó | Jó metaadat, borító, dalszöveg | Alacsony | ID3 és LRC támogatás |
| Zeneszolgáltató / jogtulajdonos | Jogszerű felhasználás, nem letölthető tartalom | Közepes | Csak saját/engedélyezett feltöltés; nincs third-party ripipelés |

**Kommunikáció:** heti sprint review a működő builddel, nyitott kérdések a PM táblán, a záró
prezentáció előtt kétszeri próba és stakeholder-visszajelzés.

## 4. Csapatszerepek és felelősségek

### 4.1 A három kötelező szerepkör

A második melléklet szerint minden csapatban három szerepkört kell kiosztani. Kétfős csapat esetén
a harmadik szerepkört közösen látják el, vagy felosztják egymás között.

| Szerep | Fő felelősség | Részletes feladatok | Látható bizonyíték |
| --- | --- | --- | --- |
| **Scrum Master / Projektkoordinátor** | PM folyamatok, kommunikáció, határidők | Trello/Jira tábla vezetése, backlog bontás, stakeholder-térkép, akadályelhárítás, Git-használat ellenőrzése, megbeszélések és záró prezentáció koordinálása | PM tábla, sprintjegyzetek, stakeholder-térkép, retrospektív |
| **Lead Developer / Vezető fejlesztő** | Technológiai felépítés, kód, repository | GitHub repo és jogosultságok, branching stratégia, adatmodell, backend/core logika, PR-ek és merge konfliktusok kezelése, kódminőség | Commitok, PR-ek, API, OpenAPI, tesztelési eredmények |
| **UI/UX Tervező & Tesztelő (QA / Frontend)** | Felület, tesztelés, minőségbiztosítás | Figma wireframe-ek, reszponzív elrendezés, interakciók, funkcionális és felületi tesztelés, hibajegyek, demo- és dokumentációs támogatás | Figma link/export, UI commitok, hibajegyek, tesztjegyzőkönyv |

### 4.2 Szerepmatrix (RACI)

A RACI a három kurzusszerepre bontva mutatja a felelősséget. Jelmagyarázat: **R** = felelős,
**A** = jóváhagyó, **C** = konzultált, **I** = tájékoztatott.

| Feladat | Scrum Master | Lead Developer | UI/UX & QA |
| --- | --- | --- | --- |
| Követelmények, scope, MoSCoW | A/R | C | C |
| UI/UX, Figma, wireframe, reszponzivitás | A | I | R |
| API, adatmodell, üzleti logika | A | R | C |
| Tesztelés, hibajegyek, regresszió | A | C | R |
| Git repository, branching, PR-ek | C | R/A | C |
| Deploy, mentés, üzemeltetés | A | R | I |
| Dokumentáció és prezentáció | R | C | C |

### 4.3 Modulfelelősség

| Modul | Elsődleges felelős | Támogató |
| --- | --- | --- |
| UI shell, navigáció, reszponzív CSS | UI/UX & QA | Lead Developer |
| Auth, jogosultságok, biztonság | Lead Developer | Scrum Master |
| Feltöltés, lejátszó, lejátszási sor | Lead Developer | UI/UX & QA |
| Listák, megosztás, import | Lead Developer | UI/UX & QA |
| Keresés, album/előadó oldalak, közösség | Lead Developer | UI/UX & QA |
| Tesztelés, hibajegyek, demo | UI/UX & QA | Scrum Master |
| Dokumentáció, PM tábla, retrospektív | Scrum Master | UI/UX & QA |

## 5. Agile folyamat

**Sprint hossza:** 1 hét (a course demo miatt rövid).

**Ceremóniák**

- Hétfő: sprint tervezés, backlog priorizálás.
- Naponta: 10 perces standup (mi készült, mi jön, blokk).
- Csütörtök: review a működő builddel.
- Péntek: retrospektív és következő sprint tervezése.

**Definition of Ready**

- A user story-nak van acceptance criteria-ja és becslése.
- Ismert a felelős és az érintett modul.
- Nem függ nyitott, blokkoló külső döntéstől.

**Definition of Done**

- A kód a `main`-be merge-elve, a CI/ellenőrzések zöldek.
- `npm test` legalább a meglévő **20 ellenőrzést** futtatja.
- Magyar és angol szöveg egyaránt megjelenik.
- Nincs konzolhiba a fő oldalakon.
- Reszponzív módon ellenőrzött desktop és mobil nézetben.
- README/CHANGELOG/OpenAPI frissült, ha API vagy üzemeltetés változott.
- Új funkcióhoz tartozik manuális vagy automatikus ellenőrzés.

### 5.1 Projekt ütemezése és óravázlata

| Fázis | Óra / idő | Tevékenység | Kimenet |
| --- | --- | --- | --- |
| **I. Elemzés, tervezés és PM setup** | 16. óra | Valós probléma kiválasztása; Ishikawa / 5 Miért; Crazy 8s ötletelés; MoSCoW priorizálás; PM tábla és backlog létrehozása | Problémalefrás, gyökérok-elemzés, 8 ötlet, MoSCoW, PM tábla |
| **II. Felkészülés a kódolásra** | 17–19. óra | Figma wireframe-ek; technológiai stack és adatmodell; Git repo, jogosultságok, branching; fejlesztői környezet | Wireframe-ek, adatmodell, működő repository, branch szabályok |
| **III. Implementáció – sprintek** | 20–27. óra | HTML váz és reszponzív CSS; backend/core logika; űrlapvalidáció, modalok, API-hívások; folyamatos commitok és PR-ek; keresztböngésző tesztelés; bugfix és refaktor; deploy | Működő alkalmazás, tesztelt fő útvonalak, élő/indítható környezet |
| **IV. Zárás és értékelés** | 28–30. óra | 10 perces pitch és termékdemó; Git history és PM tábla bemutatása; retrospektív; beadandók összeállítása | Prezentáció, leadási csomag, retrospektív |

**Önálló munka (20–27. óra):** a csapattagok a saját szerepüknek megfelelően dolgoznak a feature
ágakon, a QA folyamatosan tesztel, a Scrum Master naprakészen tartja a táblát, a Lead Developer
review-olja a PR-eket. A 20–27. óra eredménye nem csak kód, hanem látható commitok, hibajegyek és
tesztelési bizonyítékok is.

### 5.2 Sprint backlog példa

| Kártya | User story | Acceptance criteria | Felelős |
| --- | --- | --- | --- |
| Lista import | Mint hallgató, szeretném más szolgáltatásból exportált listámat importálni, hogy ne kelljen kézzel újraépíteni. | CSV/M3U/JSON vagy szöveg beillesztése; előnézet; könyvtárpárosítás; hiányzó dalok listája; feltöltés a listához | Lead Developer + UI/QA |
| Lista megosztás | Mint hallgató, szeretném a listámat linkkel megosztani. | Share gomb; `?share=<token>`; visszavonható; publikus nézet nem tartalmaz e-mailt; másolható | Lead Developer |
| Reszponzív ellenőrzés | Mint mobilhasználó, szeretném kényelmesen használni az appot. | 390 px és desktop nézet; navigáció, kártyák, modalok használhatók; nincs vízszintes görgetés | UI/UX & QA |

## 6. Git workflow

- `main` mindig deployolható.
- Feature branch: `feature/playlist-import`, `feature/playlist-sharing`, `fix/upload-progress`.
- A repositoryban látható történelmi ágak: `main`, `UI`, `playlists-backend`, valamint a korábbi
  `dokumant` ág. A további munkáknál a `feature/*` és `fix/*` elnevezés az irányadó.
- Commit üzenet: rövid, felszólító mód, pl. `add playlist import endpoint`.
- Pull request: leírás, tesztelt lépések, screenshot vagy rövid felvétel.
- Review: legalább egy jóváhagyás; konfliktus esetén rebase a `main`-re.
- Release tag: `v2.1.0`.

**A demón bemutatandó Git-bizonyítékok**

1. A commit historyban minden csapattag aktív commitja látszik.
2. A megbeszélt branching stratégia használata látszik (feature ágak, merge-ök, PR-ek).
3. Legalább egy PR review és merge folyamata bemutatható.
4. A commit üzenetekből következik, hogy melyik modul változott.

**PR sablon**

```markdown
## Mit változtat?
## Miért?
## Hogyan teszteltem?
## Kockázat / visszaállítás
```

## 7. Trello / Jira / Kanban tábla

Oszlopok: `Backlog`, `Sprint`, `Folyamatban`, `Review`, `Kész`, `Blokkolt`.

Kártya mezők: cím, user story, acceptance criteria, becslés (S/M/L), felelős, címkék
(`frontend`, `backend`, `bug`, `docs`, `ops`).

A tábla folyamatosan vezetett: minden sprint elején backlog priorizálás, naponta státuszfrissítés,
review után „Kész”, blokk esetén „Blokkolt” és akadályfelelős. A tábla linkje / exportja a leadási
csomag része; a demón a haladás és a lezárt kártyák mutathatók be.

Példa user story:

> **Lista megosztása**
> Mint hallgató, szeretném egy listámat linkkel megosztani, hogy barátaim bejelentkezés nélkül
> meghallgathassák.
> **AC:** van share gomb; a link `?share=<token>` formátumú; visszavonható; a másolt lista a saját
> listák közé kerül; a publikus nézet nem tartalmaz e-mailt.

> **Lista importálása**
> Mint hallgató, szeretném egy másik szolgáltatásból exportált lejátszási listámat átemelni.
> **AC:** CSV/M3U/JSON/szöveg bemenet; előnézet; a meglévő dalok párosítása; a hiányzó dalok
> listázása; hiányzó dal feltöltése után az bekerül a listába; nincs automatikus audioletöltés.

## 8. Figma és wireframe-ek

- **Design tokenek:** színpaletta (sötét alap, cián kiemelés), tipográfia, spacing, radius.
- **Komponensek:** header, navigáció, kártya, dal sor, modal, toast, üres állapot, gombok.
- **Fő frame-ek:** Kezdőlap, Keresés, Album, Előadó, Lista, Megosztott lista, Profil, Admin,
  Beállítások, Mobil nézet, **Lista import modal és eredmény nézet**.
- **Prototípus:** kártya → részletoldal → lejátszás; lista átrendezése; megosztás; import előnézet
  → hiányzó dal → feltöltés.
- **Reszponzivitás:** 390 px mobil és desktop frame; a navigáció mobilon alsó sáv, desktopon sidebar.
- **Handoff:** a komponensek nevei egyeznek a CSS osztályokkal (`collection-hero`, `song-item`,
  `import-modal-content`, `import-missing-item`).

**Wireframe-lefedettség**

| Képernyő | Mit tartalmaz |
| --- | --- |
| Kezdőlap | Hero, keresés, quick picks, album/előadó/közösség polcok |
| Keresés | Csoportos találatok: dalok, albumok, előadók |
| Album / előadó | Hero, play all, rádió, track lista |
| Lista | Lista fejléc, importálás, dalok, átrendezés, megosztás |
| Import modal | Név, szövegmező, fájlválasztó, előnézet, eredmény és hiányzó dalok |
| Profil | Statisztikák, top dalok, feltöltések, listák, Wrapped |
| Admin | Moderációs lista, szerkesztés/törlés |
| Mobil | Alsó navigáció, egyoszlopos kártyák, görgethető modal |

A Figma fájl, a wireframe-export és a Crazy 8s skiccek fotói a leadási dokumentáció mellékletét
képezik. A dokumentáció a képernyőlistát és a handoff-szabályokat rögzíti; a vizuális forrás a
Figma workspace-ben érhető el.

## 9. Ishikawa – „A feltöltés néha elakad”

**Hatások:** nincs visszajelzés, ismételt feltöltés, elveszett fájl.

| Kategória | Lehetséges ok |
| --- | --- |
| Ember | Rossz fájlformátum, túl nagy fájl, türelmetlenség |
| Módszer | Nincs progress, nincs egyértelmű hibaüzenet |
| Gép | Lassú hálózat, kliens memória |
| Anyag | Sérült MP3, hiányzó ID3 |
| Mérés | Nincs feltöltési idő, nincs hibalog |
| Környezet | Reverse proxy timeout, szűk tárhely |

**5 Whys**

1. Miért tűnik elakadtnak? Mert nincs látható folyamatjelzés.
2. Miért nincs? A feltöltés egyetlen kérés volt, progress nélkül.
3. Miért? Az `api.uploadSong` csak a végén adott választ.
4. Miért? Nem használtunk XHR progress eseményt.
5. Miért? A v1-ben egyfájlos, gyors feltöltésre optimalizáltunk.

**Megoldás:** XHR `upload.onprogress`, fájlonkénti állapotszöveg, többfájlos sorba állítás,
feltöltési kvóta és rate limit. A feltöltési hiba nem veszíti el a kiválasztott fájlt, és a státusz
a modalban marad, amíg a felhasználó újra nem próbálja.

## 10. Crazy 8s – ötletvázlatok

1. Hangulathoz igazodó színpaletta.
2. Wrapped kártya letöltése.
3. Előadó-rádió.
4. Lista megosztása linkkel.
5. Teljes képernyős dalszöveg.
6. Offline PWA mód.
7. Admin moderációs lista.
8. Lejátszási sebesség.

A nyolcból a 2–5., 7. és 8. került a v2.1 scope-ba; az 1. már korábban készült; a 6. részben
(PWA app shell) készült el. A későbbi iterációban a **listaimport** is a scope része lett, mert a
felhasználói visszajelzés szerint a más szolgáltatásból átemelt listák kézi újraépítése a
legfontosabb hiányzó funkció volt.

A nyolc papírskicc fotója a leadási melléklet része. A dokumentáció a koncepciók listáját, a
kiválasztás indoklását és a megvalósított elemeket rögzíti.

## 11. Tesztelés és minőségbiztosítás

**API-tesztek:** `npm test` – **20 ellenőrzés** ideiglenes adatbázison.

- health, regisztráció, adminná válás, validáció, login.
- feltöltés metaadattal és LRC-vel, második feltöltés.
- dal szerkesztése, előadó és csoportos keresés.
- kedvencek, dalszöveg, hallgatási session összegzés.
- profil statisztikák és bio.
- lista létrehozás, részletek, átrendezés, duplikálás, átnevezés, megosztás, publikus nézet, másolás.
- **listaimport:** könyvtárpárosítás, hiányzó dalok jelentése, hitelesítés nélküli elutasítás.
- tulajdonjog és törlés.

**Manuális és felületi ellenőrzés**

- Kezdőlap, album-, előadó-, lista- és megosztottlista-oldal.
- Keresés: dalok, albumok, előadók; elírás-toleráns találatok.
- Profil saját és nyilvános módban; admin kártya.
- Dal szerkesztő modal; sebességállítás; teljes képernyős dalszöveg.
- **Import modal:** szöveg, CSV, M3U és JSON bemenet; előnézet; hiányzó dal eredmény; feltöltés
  előtöltése és a feltöltött dal listához adása.
- **Lista- és sor-műveletek:** lista duplikálása; a sor mentése listaként; a következő dalok törlése.
- PWA manifest és service worker regisztráció.
- Reszponzív nézet 390 px mobilon és desktopon.

**Keresztböngésző tesztelés**

| Böngésző | Desktop | Mobil nézet | Eredmény |
| --- | --- | --- | --- |
| Chrome / Chromium | Igen | Igen | Fő útvonalak működnek |
| Firefox | Tervezett | Tervezett | A leadás előtt ellenőrizendő |
| Edge | Tervezett | Tervezett | A leadás előtt ellenőrizendő |

A keresztböngésző táblázat a leadási tesztjegyzőkönyvvel együtt véglegesítendő. A jelenlegi
automatizált teszt az API-t fedi; a UI-t manuálisan ellenőriztük.

**Ismert korlát:** a meglévő demó adatok egy részéhez nincs fizikai MP3, ezért a böngésző 404-et
naplóz a hossz lekérésekor; ez nem az új kód hibája. Az import nem tölt le harmadik féltől zenét,
ezért a hiányzó dalokhoz jogosult felhasználói feltöltés szükséges.

## 12. Retrospektív

**Mi ment jól**

- A meglévő vanilla SPA stílusához illeszkedő, kis lépésű bővítés.
- A megosztás és másolás egyetlen migrációval, tiszta API-val megoldható volt.
- A 20 API-teszt gyorsan visszajelzést adott a jogosultsági hibákról.
- Az importnál a biztonságos, metaadat-alapú megoldás és a hiányzó dalok kezelése jól illeszkedett
  a meglévő feltöltési folyamathoz.

**Mi volt nehéz**

- A régi és az új publikus profil route ütközése.
- A lista átrendezés és a UI állapot szinkronban tartása.
- A PWA cache frissítése fejlesztés közben.
- Az importálásnál a különböző exportformátumok és az elírásos metadatok párosítása.

**Következő sprint**

- Playwright füstteszt a fő útvonalakra.
- ESLint bevezetése és a meglévő commitüzenetek szigorúbb ellenőrzése.
- E-mail verifikáció és jelszó-reset (szolgáltató választással).
- Valós idejű lista szinkron WebSockettel.
- A keresztböngésző tesztmátrix lezárása.

## 13. Prezentáció és 10 perces termékdemó

### 13.1 A prezentáció kötelező elemei

| Követelmény | Hogyan jelenik meg a demón |
| --- | --- |
| Probléma és tervezés | A helyi zenegyűjtemény kezelésének problémája, célközönség, scope |
| Szerepköri és feladatosztási mátrix | 4. fejezet: három szerep, RACI, modulfelelősség |
| Élő termékdemó | Valós bejelentkezés, lejátszás, keresés, lista, import, feltöltés |
| Tesztelés menete | `npm test` eredménye, manuális ellenőrzések, ismert korlátok |
| Projektmenedzsment | Trello/Jira tábla, sprintfolyamat, lezárt kártyák |
| Verziókövetés igazolása | Git commit history, feature ágak, PR-ek, minden tag commitjai |
| Jövőkép | Következő sprint, deferred elemek, esetleges élő deploy |

### 13.2 Demó script

1. **0:00–1:00** – Bejelentkezés, kezdőlap, sötét téma; a PM tábla és a Git repo gyors bemutatása.
2. **1:00–2:30** – Keresés „Fleshwater”-re: dalok, album, előadó; album megnyitása, play all.
3. **2:30–4:00** – Előadó oldal, rádió; dal jobb klikk → feltöltő profilja.
4. **4:00–5:15** – Saját lista: átrendezés, átnevezés, megosztás; link megnyitása inkognitóban;
   másolás saját listákhoz.
5. **5:15–6:15** – Profil: statisztikák, top dalok, Wrapped kártya letöltése.
6. **6:15–7:00** – Admin moderáció: dal szerkesztése, törlése.
7. **7:00–7:45** – Többfájlos feltöltés progresszel; sebességállítás; teljes képernyős dalszöveg.
8. **7:45–8:45** – Listaimport: szöveg/CSV beillesztése, előnézet, hiányzó dal és feltöltés.
9. **8:45–9:30** – PWA telepítés, offline app shell; reszponzív mobil nézet.
10. **9:30–10:00** – Tesztelési eredmények, Git history, kérdések, következő lépések, ismert korlátok.

### 13.3 Felkészülési checklist

- [ ] A demó egy tiszta böngészőprofilban is végigfut.
- [ ] A Git historyban minden csapattag commitja látszik.
- [ ] A PM tábla linkje/exportja elérhető.
- [ ] A tesztparancs és az eredmény a demó gépen is fut.
- [ ] A hiányzó demó MP3-ak 404-je ismert és elmagyarázott.
- [ ] A 10 perc alatt marad idő kérdésekre.
- [ ] A retrospektív és a továbbfejlesztési lista a prezentációban szerepel.

## 14. Kockázatok és kezelésük

| Kockázat | Valószínűség | Hatás | Kezelés |
| --- | --- | --- | --- |
| Nagy fájl / lassú hálózat | Közepes | Közepes | 30 MB limit, progress, hibaüzenet |
| Jogosultsági hiba | Alacsony | Magas | Központi `requireAuth`, tesztek |
| Adatvesztés | Alacsony | Magas | `npm run backup`, napi mentés |
| Böngésző cache elavul | Közepes | Alacsony | Cache verziózás, `skipWaiting` |
| SQLite zárolás | Alacsony | Közepes | WAL mód, rövid tranzakciók |
| Import félreazonosít | Közepes | Közepes | Normalizált pontos egyezés, konzervatív fuzzy, hiányzó lista, felhasználói ellenőrzés |
| Jogtalan audioletöltés | Alacsony | Magas | Nincs third-party ripipelés; csak jogosult feltöltés |
| Hiányzó demó MP3 | Magas | Alacsony | Ismert korlát; a 404 nem funkcionális hiba |

## 15. Beadandó munkák

| Beadandó | Tartalom | Állapot / hely |
| --- | --- | --- |
| Git repository | Nyilvános vagy oktatóval megosztott repo, commit historyval | `https://github.com/SpinoDoo/AuraMusica` |
| Dokumentáció | Ez a dokumentum: Ishikawa/5 Miért, Crazy 8s, MoSCoW, szerepmatrix, tesztelés, retrospektív | `docs/PROJEKT.md` |
| Szoftver | Működő webes környezet; helyi szerverről indítható | `npm start`, `http://127.0.0.1:3000` |
| Opcionális deploy | Élő link vagy Docker Compose | A leadáskor megadott URL |
| Prezentáció | 10 perces pitch + termékdemó | 13. fejezet scriptje |
| Figma / wireframe | Frame-ek, komponensek, prototípus, mobil nézet | Figma workspace + export a leadásban |
| Crazy 8s | 8 papírskicc fotója | Leadási melléklet |
| PM tábla | Trello/Jira/Kanban link vagy export | Leadási csomag |
| Tesztbizonyíték | `npm test` output, manuális tesztjegyzőkönyv | Leadási csomag |

**Leadási ellenőrzőlista**

- [ ] Repository link működik és a tanár számára elérhető.
- [ ] A dokumentáció tartalmazza a három szerepkört és a RACI-t.
- [ ] A MoSCoW, Ishikawa/5 Miért és Crazy 8s részek kitöltöttek.
- [ ] A Git historyban minden csapattag aktív.
- [ ] A PM tábla és a Figma/wireframe bizonyítékok csatolva.
- [ ] A 10 perces demó végigpróbált.
- [ ] A retrospektív és a továbbfejlesztési lista elkészült.

## 16. Értékelési szempontrendszer

| Értékelési terület | Mit vizsgálunk | Hol teljesül a projektben |
| --- | --- | --- |
| **Szakmai tartalom és kódminőség** | Működőképesség, funkcionalitás, architektúra, UI/UX, reszponzivitás, tiszta kód, szemantikus HTML, teszteltség, valós problémamegoldás | Működő SPA + Express API, 20 API-teszt, OpenAPI, reszponzív CSS, dokumentált adatmodell |
| **Verziókövetés (Git)** | Szabályos repository-használat, érthető commitok, branching/PR folyamat, aktív tagcommitok | Git workflow, feature ágak, PR sablon, commit history a demón |
| **Projektmenedzsment és szerepek** | Scrum Master, Lead Dev, QA szerepek láthatósága; PM tábla reális használata; feladattervezés | 4. fejezet szerepei és RACI-ja, 7. fejezet PM tábla, sprintbacklog |
| **Csapatmunka és kommunikáció** | Együttműködés, határidők, konfliktuskezelés, felelősségvállalás, önállóság 20–27. órában | Sprint ceremóniák, standup, retrospektív, modulfelelősség |
| **Prezentáció és értékelés** | A demó szakmaisága, érthetősége, dokumentáció minősége, válaszok, önértékelés, tanulságok | 13. fejezet demó script és checklist, 12. retrospektív, 16. önértékelés |

**Önértékelés röviden:** a csapat a legnagyobb előrelépést az agile tervezésben, a Git-alapú
együttműködésben és az API-tesztelésben érte el. A következő ciklusban a keresztböngésző
tesztelést, az ESLint bevezetését és a valós idejű funkciókat kell priorizálni.

## 17. Követelmény–megfelelőségi mátrix

| A második melléklet követelménye | Megvalósítás helye |
| --- | --- |
| Projektalapadatok, platform, projekttermék | 1.1–1.2. fejezet |
| Kötelező eszközök: PM tábla, Git, Figma | 1.1., 6., 7., 8. fejezet |
| Három csapatszerep és felelősségek | 4.1. fejezet |
| Szerepköri és feladatosztási mátrix | 4.2–4.3. fejezet |
| I–IV. fázis és óravázlat | 5.1. fejezet |
| Ishikawa / 5 Miért | 9. fejezet |
| Crazy 8s és a fotók helye | 10. fejezet |
| MoSCoW | 2. fejezet |
| Drótvázak / Figma | 8. fejezet |
| Git repository, branching, PR-ek | 6. fejezet |
| Trello/Jira/Kanban tábla | 7. fejezet |
| Tesztelés menete | 11. fejezet |
| Beadandó munkák | 15. fejezet |
| 10 perces termékdemó kötelező elemei | 13. fejezet |
| Értékelési szempontrendszer | 16. fejezet |
