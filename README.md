# GTAIV_PlatinumHelper – Liberty City 100% térkép

Lokálisan futó, MapGenie-stílusú interaktív térkép a **GTA IV: Complete Edition**-höz (IV + The Lost and Damned + The Ballad of Gay Tony), 100%-os completion trackinghez.

- Vite + TypeScript + Leaflet (`CRS.Simple`) + leaflet.markercluster, backend nélkül
- **512 marker 16 kategóriában**, mindegyik nyílt forráskódú repóból gépi úton kigyűjtve, markerenként forrás-linkkel (fájl + sor + commit)
- A mapgenie.io adatait, csempéit és ikonjait **nem** használja. Az ikonok saját SVG-k.
- Mentés `localStorage`-ba, JSON export/import, **savegame import** (galambok/sirályok + stunt jumpok automatikus bejelölése)

## Indítás

```bash
npm install
npm run dev          # http://localhost:5173
```

Az `npm run dev` első indításkor automatikusan letölti a Liberty City térképet a `whampson/pigeon-locator` repóból (`Map_Blue_3072x2304.jpg`, rögzített commit) a `public/map/liberty-city.jpg` helyre. Erre a képre a pigeon-locator világ→pixel transzformációja pontos, **kalibrálni nem kell**.
Ha saját képet akarsz, tedd a helyére: ha a fájl már létezik, nem írja felül. A kalibráló mód csak saját képhez kell. Az `npm run map` paranccsal újratöltheted az alap térképet.

### Asztali ikon (Windows + WSL)

```bash
npm run shortcut
```

Létrehozza az asztalon a **GTA IV térkép** parancsikont (saját pin-ikonnal). Az indítófájl a `%LOCALAPPDATA%\GTAIV-Map\start.bat` helyre kerül.
Dupla kattintásra:

- minimalizált ablakban elindítja a szervert WSL-ben (első indításkor szükség esetén lefut az `npm install`);
- amint a szerver válaszol, megnyitja a `http://localhost:5173/` címet az alapértelmezett böngészőben;
- ha a szerver már fut, csak a böngészőt nyitja meg.

A leállításhoz zárd be a tálcán lévő „GTA IV … szerver” ablakot. Ha a projektmappa máshová kerül, futtasd újra az `npm run shortcut` parancsot.

Egyéb parancsok:

| parancs | mit csinál |
|---|---|
| `npm run shortcut` | asztali parancsikon létrehozása (Windows, WSL-ből futtatva) |
| `npm run map` | (újra)letölti az alap térképképet |
| `npm run collect` | újra kigyűjti a markereket (klónozza a forrásrepókat a `scripts/.cache`-be) → `public/data/markers.json`, `public/data/zones.json` |
| `node scripts/collect.mjs --offline` | ugyanez a meglévő cache-ből |
| `npm test` | savegame-parser, affin illesztés és markers.json tesztek |
| `npm run build && npm run preview` | statikus build a `dist/` mappába |

> A `public/map/liberty-city.jpg` a `.gitignore`-ban van: a játék térképéből készült, ezért csak helyben töltődik le, a repóba nem kerül.
> Kép nélkül is működik: ilyenkor a játék saját kerület-dobozaiból (`info.zon`) rajzol egy sematikus térképet.

## Használat

- **Bal oldali sáv**: kategóriák ikonnal, színnel, `talált/összes` számlálóval és progress barral, felül összesített progress. A sorra kattintva ki/bekapcsolod a kategóriát. Van **Show all / Hide all**, **Hide found**, kereső (név, kerület, leírás) és kerülethatár-overlay.
- **Popup**: név, kategória, leírás (kerület + hely), világkoordináta, forrás-link, **Found** checkbox. A megtalált marker halvány lesz és zöld pipát kap.
- **Mélylink**: `http://localhost:5173/#m=pigeon-042`. Ráközelít a markerre és megnyitja a popupját. Megnyitott popupnál az URL magától frissül.
- **Export JSON / Import JSON**: a haladás (és a kalibráció) mentése/visszatöltése.
- **Import savegame**: kattints a gombra, vagy **húzd rá a mentésfájlt a térképre** (az exportált `.json` is behúzható). A mentés helye:
  (`%USERPROFILE%\Documents\Rockstar Games\GTA IV\Profiles\<id>\`; Proton alatt: `…/steamapps/compatdata/12210/pfx/drive_c/users/steamuser/Documents/Rockstar Games/GTA IV/Profiles/<id>/`).
  - IV mentés: a 200 galamb + az 50 stunt jump állapota.
  - TLAD / TBoGT mentés: az 50 sirály állapota.
  - A fájl csak a böngészőben olvasódik be, sehová nem töltődik fel.

### Kalibráció

A markerek világkoordinátában (X, Y) vannak tárolva, és egy affin transzformáció viszi őket a kép pixeleire:

```
px = a·X + b·Y + c
py = d·X + e·Y + f
```

1. Nyomd meg a **Kalibrálás** gombot.
2. Válassz egy referenciapontot a listából:
   - pontos, scriptből származó pontok: Higgins helipad, safehouse-ok, kórházak, rendőrőrsök, fegyverboltok, stunt jump rámpák;
   - közelítő pontok: Happiness / Charge / Colony Island, Star Junction kerület-közép;
   - vagy **saját pont**, ha tudsz egy világkoordinátát, pl. egy trainerből.
3. Kattints a képen oda, ahol az a pont valójában van. Ismételd meg legalább 3 ponttal (ajánlott: 5-8, a térkép különböző sarkaiból).
4. A panel legkisebb négyzetes illesztést számol, kiírja a pontonkénti és az RMS hibát pixelben, és élőben áthelyezi a markereket. A kerülethatár-overlay bekapcsolásával könnyű ellenőrizni.
5. A **Mentés** gomb `localStorage`-ba ment. A **calibration.json ⤓** gombbal letöltött fájlt a `public/data/` mappába téve alapértelmezett lesz.

Kalibráció nélkül a pigeon-locator saját térképének paramétereiből becsül (500/256 világegység/px, középpont (500, 750), a képmérethez skálázva). Ez csak hasonló kivágású képnél pontos.

## 1. fázis – adatgyűjtés: mit találtam

| Kategória | db | Forrás |
|---|---:|---|
| Flying Rats (galambok) | **200** | `whampson/pigeon-locator` – `GameData/Pigeons.*.cs` (koordináta + leírás) |
| Unique Stunt Jumps | **50** | `turboheadcrab/gta4-stunt-jump-tracker` – `apps/web/src/data/jumps.json` (start/landoló zóna, mentés-slot sorrendben) |
| Random Characters | **22** | `0x52617665/GTAIVMissionScripts` – `IV/<rc>.txt`, a script első `CREATE_CHAR` hívása |
| Most Wanted | **30** | `GTAIVMissionScripts` – `IV/mostwanted.txt` (célpont-hely esetenként) |
| Stevie's Car Thefts | **30** (+1 garázs) | `GTAIVMissionScripts` – `IV/car_theft_texts.txt` |
| Higgins Helitours | **1** | `GTAIVMissionScripts` – `IV/manhat_heli_tours.txt` (az 5 heli-állás átlaga) |
| Safehouse-ok | **7** (IV 5, TLAD 1, TBoGT 1) | `GTAIVMissionScripts` – `*/ambsavebed.txt` |
| Fegyverboltok | **2** | `GTAIVMissionScripts` – `IV/gunlockup.txt` |
| Kórházak | **7** | `GTAIVMissionScripts` – `IV/startup.txt` (`ADD_HOSPITAL_RESTART`) |
| Rendőrőrsök (bónusz) | **15** | `GTAIVMissionScripts` – `IV/startup.txt` (`ADD_POLICE_RESTART`) |
| TLAD Seagulls | **50** | `pigeon-locator` – `Seagulls.TLAD.cs` |
| TLAD Gang Wars | **10** | `GTAIVMissionScripts` – `TLAD/gangwarc.txt` |
| TLAD Bike Races | **12** | `GTAIVMissionScripts` – `TLAD/racelauncher.txt` |
| TBoGT Seagulls | **50** | `pigeon-locator` – `Seagulls.TBOGT.cs` |
| TBoGT Base Jumps | **15** | `GTAIVMissionScripts` – `TBOGT/basejumplauncher.txt` |
| TBoGT Drug Wars | **10** | `GTAIVMissionScripts` – `TBOGT/drugwarscontrol.txt` |

A kerületneveket a játék saját zónadobozai (`IV/info.zon.txt`) és szövegei (`gxt.txt`) adják, ugyanebből a repóból. Minden marker `description`-jében ott a kerület.

A marker formátuma (`public/data/markers.json`):

```json
{ "id": "pigeon-001", "categoryId": "pigeon", "worldX": 410.42, "worldY": 2053.21, "worldZ": 7.25,
  "title": "Bohan 1 – Boulevard", "description": "Kerület: Boulevard\nOn a discarded …",
  "source": "https://github.com/whampson/pigeon-locator/blob/<commit>/PigeonLocator/GameData/Pigeons.Bohan.cs#L34",
  "saveKey": { "x": 410.42, "y": 2053.21, "z": 7.252 } }
```

### Hiányzik / fenntartások

- **Exotic Exports (Brucie autói): HIÁNYZIK.** A decompilált scriptgyűjteményben nincs benne az Exotic Exports script, csak az autónevek (GXT). Nem találtam ki helyeket.
  Pótolni lehet: a játék `script.img`-jéből (OpenIV-vel) az exotic exports `.sco` decompilálásával (pl. a GTAIVMissionScripts-et készítő eszközzel), vagy egy trainerrel helyben kiírt koordinátákkal, amiket aztán a `collect.mjs`-be lehet venni.
- **Assassinations (telefonfülke): HIÁNYZIK.** A bérgyilkos-küldetések scriptjei szintén nincsenek a gyűjteményben. A GXT csak szövegesen írja le a fülkét ("payphone on the corner of Vitullo and Hardtack"), koordináta nélkül.
  Pótolni lehet ugyanígy, a `.sco` fájlokból vagy a játékban mért koordinátával.
- **Random Characters: 22 a script-lista alapján** (a `startup.sc` világpont-scriptjei: Brian ×3, Jeff ×3, Ivan, Hossan, Badman, Sara ×2, Clarence, Gracie, Ilyena, Marnie ×2, Eddie ×2, Mel, Pathos ×2, Cherise). A `jeff_2` nem világpont-script, a `gracie` viszont az, ezért a pontos 100%-os listával érdemes egyeztetni. A hely a karakter megjelenési pontja; a kék jelöléstől néhány méterrel eltérhet.
- **Most Wanted**: a játék a neveket a rendőrségi adatbázisból tölti, ezek nincsenek a scriptben. A markerek sorszáma a script sorrendje, nem feltétlenül egyezik a játékbeli listával.
- **Fegyverboltok**: a scriptben 2 fix bolt van (Alderney / Port Tudor és Broker / Downtown). Little Jacob mobil autós árusa nem fix pont.
- **TLAD bike races / gang wars, TBoGT drug wars**: ezek indítópontok. Egy pont többször is felhasználódhat, a 100%-hoz szükséges darabszám eltérhet.
- **Stunt jumpok az epizódokban**: a TLAD/TBoGT stunt jumpok nincsenek külön kategóriában.

## Savegame import – hogyan működik

`src/savegame.ts`, függőség nélkül, a következők alapján írva:
[whampson/gta-save-data](https://github.com/whampson/gta-save-data) (`GTASaveData.IV`), [pigeon-locator](https://github.com/whampson/pigeon-locator), [gtamods wiki: Saves (GTA 4)](https://gtamods.com/wiki/Saves_(GTA_4)) és [gta4-stunt-jump-tracker](https://github.com/turboheadcrab/gta4-stunt-jump-tracker).

- 0x110 bájtos fejléc (verzió, méret, script-globals mérete, `SAVE`, UTF-16 név). Az epizódot a script-globals mérete adja (IV 65055, TLAD 39279, TBoGT 43847, konzolon kicsit kevesebb).
- Utána `BLOCK` + u32 méret szekciók. A **7. szekció** a pickup-tábla (650 × 0x54 bájt). Amíg egy galamb él, a táblában `PickupOnce` (3) típusú pickupként szerepel a galamb-modellel (`cj_pigeon_05` = 0x8DC; sirály: 0x1AF TLAD, 0x574 TBoGT). Amelyik ismert pozícióhoz nincs ilyen pickup, az a galamb megvan.
- A **15. szekció** a stunt jumpok tömbje (0x64 bájtos rekordok, `completed` flag a 0x58 offseten). A sorrend megegyezik a `jumps.json` slot-sorrendjével. A parser ellenőrzi a rekord-elrendezést és a kész ugrások számát, és ha nem stimmel, inkább nem jelöl semmit.
- PC mentésre (Complete Edition is) készült. A konzolos (big-endian) mentéseknél a galamb-rész best-effort, a stunt jump rész ki van kapcsolva.

## Projektstruktúra

```
scripts/collect.mjs        adatgyűjtő (git clone → parse → public/data/*.json)
public/data/markers.json   kategóriák + 512 marker + forrás-commitok + "missing" lista
public/data/zones.json     263 kerület-doboz (info.zon) névvel
public/map/                ide jön a liberty-city.jpg (nincs a repóban)
src/main.ts                térkép, sidebar, popupok, import/export
src/calibration.ts         kalibráló mód
src/transform.ts           affin illesztés (legkisebb négyzetek), inverz, pigeon-locator preset
src/savegame.ts            SGTA4 parser
src/icons.ts               saját SVG pin + ikonok
tests/core.test.mjs        tesztek
launcher/                  Windows asztali indító (ikon, start.bat sablon, telepítő)
```

## Licencek / köszönet

- [whampson/pigeon-locator](https://github.com/whampson/pigeon-locator), MIT: galamb- és sirály-koordináták, leírások, mentés-logika
- [whampson/gta-save-data](https://github.com/whampson/gta-save-data), MIT: GTA IV mentésstruktúrák
- [turboheadcrab/gta4-stunt-jump-tracker](https://github.com/turboheadcrab/gta4-stunt-jump-tracker), GPL-3.0: stunt jump adatok és a StuntJumps blokk leírása. A parser saját implementáció.
- [0x52617665/GTAIVMissionScripts](https://github.com/0x52617665/GTAIVMissionScripts), Unlicense: decompilált játékscriptek
- A `public/data/markers.json` a fenti forrásokból származó adatokat tartalmaz, ezért a továbbadásnál vedd figyelembe azok licencét (a stunt jump adatoknál GPL-3.0).
- A GTA IV a Rockstar Games védjegye. Ez egy rajongói, nem hivatalos eszköz.
