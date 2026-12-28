# DataForSEO

Zoekvolumes per maand, zoekwoordsuggesties, de resultaten van Google per land en zoekwoorden waarop een concurrent gevonden wordt. Gebaseerd op de openbare [DataForSEO API v3](https://docs.dataforseo.com/v3/); alle beschrijvingen zijn eigen tekst.

**Deze connector geeft geld uit.** Elke opvraging behalve `get_account`, `list_locations` en de `collect_`-functies wordt van het tegoed bij DataForSEO afgeschreven. Er is geen abonnement.

## Wat je moet aanmaken

1. Een account bij [DataForSEO](https://app.dataforseo.com/register), met bevestigd e-mailadres.
2. Op [API Access](https://app.dataforseo.com/api-access): de **API-login** en het **API-wachtwoord**. Dat is een ander wachtwoord dan dat van het account.
3. Op [API Settings](https://app.dataforseo.com/api-settings): een laag maximumbedrag per dag. Dat is een extra rem bij DataForSEO zelf.
4. In Tailr Core: voeg de koppeling **DataForSEO** toe en vul login en wachtwoord in. De login is een gewone, zichtbare instelling, zodat je een verkeerde login ziet; alleen het wachtwoord is geheim. `get_account` test de verbinding en is gratis.

**Testomgeving.** Met *Omgeving* op *Testomgeving* gaan verzoeken naar `sandbox.dataforseo.com`. Dat is gratis en geeft verzonnen gegevens in dezelfde vorm. Elk antwoord vermeldt `environment`: `live` of `sandbox`.

## Functies

| Functie | Niveau | Kosten | Wat |
| --- | --- | --- | --- |
| `get_account` (code) | read | gratis | Saldo en de prijs per soort opvraging voor dit account. De login gaat niet mee terug. |
| `list_locations` | read | gratis | Landen en talen met hun codes. |
| `get_search_volume` (code) | write | per opvraging | Zoekvolume per maand uit Google Ads voor 1 tot 1000 zoekwoorden, tot 47 maanden terug. |
| `get_top_results` (code) | write | per 10 resultaten, plus één pagina | De gewone resultaten van Google voor één zoekwoord, met positie, domein, pagina en titel. |
| `request_search_volume` (code) | write | per opvraging | Plaatst een taak voor het zoekvolume van 1 tot 1000 zoekwoorden (Standard). |
| `collect_search_volume` (code) | read | gratis | Haalt die taak op, in de vorm van `get_search_volume`. |
| `request_top_results` (code) | write | per zoekwoord en per 10 resultaten, plus één pagina per zoekwoord | Plaatst taken voor 1 tot 100 zoekwoorden in één verzoek (Standard). |
| `collect_top_results` (code) | read | gratis | Haalt één taak op, in de vorm van `get_top_results`. |
| `get_keyword_suggestions` (code) | write | per opvraging en per resultaat | Zoekwoorden waar een woord in voorkomt, meest gezocht eerst. |
| `get_competitor_keywords` (code) | write | per opvraging en per resultaat | Zoekwoorden waarop een concurrent gevonden wordt en het eigen domein niet. |

De betaalde functies wijzigen niets, maar staan op **write** omdat ze geld kosten: zo worden ze nooit automatisch herhaald of uit een cache gehaald. Een aanroep van de AI vraagt altijd bevestiging (`confirmationRequired: "ai"`). Een app die de beheerder uitdrukkelijk op Toestaan zet, vraagt direct op; die app bewaakt dan zelf het budget.

Richtprijzen in USD, gelezen op 19 december 2026 op [dataforseo.com/pricing](https://dataforseo.com/pricing): zoekvolume 0,09 per opvraging, Google-resultaten 0,002 per 10 resultaten (plus per opvraging één pagina voor de controle, zie hieronder), suggesties en concurrenten 0,012 per opvraging plus 0,00012 per resultaat. `get_account` geeft de prijzen van het eigen account; een prijs die DataForSEO niet (in de verwachte vorm) noemt is `null`. De prijzen voor Standard komen uit `serp.task_post` en `keywords_data.google_ads.search_volume.task_post` van `/appendix/user_data`.

## Live of Standard

- **Live** (`get_search_volume`, `get_top_results`): meteen antwoord. Voor een losse vraag waar iemand op wacht.
- **Standard** (`request_…`, later `collect_…`): goedkoper, maar het resultaat is er niet meteen. Voor grotere of terugkerende metingen zonder haast, zoals een wekelijkse positiemeting. Plaatsen wordt betaald; ophalen is gratis en kan 30 dagen lang, zo vaak als nodig. De aanroeper bewaart de `task_id`'s zelf.

Richtprijzen in USD, [dataforseo.com](https://dataforseo.com/pricing), 28 december 2026:

| Wat | Live | Standard |
| --- | --- | --- |
| Google-resultaten, per pagina van 10 resultaten | 0,002 | 0,0006 (`normal`), 0,0012 (`high`) |
| Google-resultaten, één zoekwoord op diepte 10 (2 pagina's) | 0,004 | 0,0012 (`normal`), 0,0024 (`high`) |
| Google-resultaten, één zoekwoord op diepte 20 (3 pagina's) | 0,006 | 0,0018 (`normal`), 0,0036 (`high`) |
| Zoekvolume, per opvraging of taak (tot 1000 woorden) | 0,09 | 0,06 |

`request_top_results` laat bij `normal` de omleidingen van Google oplossen (`resolve_goto_urls`), bij `high` niet. Een taak die nog niet klaar is geeft `status: "pending"` (DataForSEO 40601 of 40602). Plaats hem dan niet opnieuw. Een verlopen of onbekende taak is `failed` met code 40403 of 40401. Na een time-out bij het plaatsen is niet te zien of er taken zijn aangemaakt en betaald; plaats niet zomaar opnieuw.

Bij het plaatsen heeft niet het antwoord als geheel een `status`, maar elk item: `created` (met `task_id`) of `failed` (met `error`). Een dubbel zoekwoord in `request_top_results` wordt dubbel geplaatst en betaald.

## Antwoorden

Elk antwoord van een betaalde Live-opvraging en van `collect_…` heeft `status`:

- `ok`: gelukt; `partial`: de bron gaf maar een deel; `no_results`: de bron kent geen resultaten;
- `failed`: de bron kon de opdracht niet uitvoeren, met `error.code` en `error.message`. Een fout bij het inloggen of een storing geeft een gewone foutmelding van Tailr Core. Weigert DataForSEO met HTTP 402 (tegoed te laag), dan staat dat in de melding.

`cost_usd` zijn de kosten die DataForSEO noemt, zonder btw. `null` betekent onbekend, niet nul. Na een time-out is niet te zien of er is afgeschreven; kijk dan in het [gebruiksoverzicht](https://app.dataforseo.com/) van DataForSEO.

Een zoekwoord zonder cijfer krijgt `volume: null`. Ook dat is iets anders dan 0.

**Omleidingen van Google.** Sinds eind augustus 2026 zet Google in de resultaten omleidingen (`https://google.com/goto?url=…`) in plaats van het echte adres. DataForSEO geeft die zonder extra optie door met `domain: "google.com"`. `get_top_results` herkent zo'n resultaat (host `google.com` of `www.google.com`, pad `/goto`) en geeft dan `domain: null` en `unresolved_redirect: true`. De `url` blijft het goto-adres, zodat de aanroeper hem zelf kan volgen. Onbekend is `null`, nooit `google.com`. Echte resultaten veranderen niet.

De connector stuurt `resolve_goto_urls` bewust niet mee. Die optie van DataForSEO is gratis, maar maakt een opvraging tot 40 seconden langer, tot 260 seconden in totaal ([uitleg](https://dataforseo.com/help-center/how-to-resolve-google-goto-urls-with-dataforseo), [parameters](https://docs.dataforseo.com/v3/serp/google/organic/live/regular/)). De tijdslimiet van deze functie is 125 seconden. Na een time-out is de opvraging misschien al betaald en is het antwoord weg; een onopgelost adres is minder erg.

## Vervuilde resultaten

Google geeft geautomatiseerde opvragingen soms een normaal ogende pagina met verkeerde gewone resultaten ("poisoned SERPs"). `get_top_results` en `request_top_results` sturen daarom altijd `resolve_poisoned_results: true`; uitzetten kan niet. DataForSEO vergelijkt de eerste pagina met de Web-weergave van Google en vervangt of vult aan als die verschillen ([aankondiging](https://dataforseo.com/update/google-organic-serp-api-resolves-poisoned-results-by-default), [uitleg](https://dataforseo.com/blog/poisoned-serps-the-fix-is-live-heres-how-it-works)).

- **Kosten:** één extra pagina per zoekwoord, tegen de prijs van de gekozen methode en prioriteit, ongeacht de diepte en ook als er niets mis was.
- `checked: true` (in het antwoord van `get_top_results` en `request_top_results`): er is om controle gevraagd. `collect_top_results` zegt dat niet; bewaar het bij de `task_id`. Taken die met 0.2.0 zijn geplaatst, zijn niet gecontroleerd.
- Een item met `from_web: true` is vervangen of toegevoegd; `restored` is hun aantal. `restored: 0` betekent schoon, of de bron kon niet vergelijken: dat onderscheid geeft de bron niet.
- De markering komt uit de `checks`-lijst van een item. De documentatie van DataForSEO noemt die bij deze optie, maar zet `checks` niet bij de velden van de `regular`-antwoorden die deze connector gebruikt. Ontbreekt het veld, dan is `restored` `null`: onbekend, er kunnen resultaten vervangen zijn.
- **Duur:** de controle is een extra verzoek bij DataForSEO; de bron zegt niet hoeveel langer het duurt. De tijdslimiet van `get_top_results` blijft 125 seconden. Na een time-out is er mogelijk betaald.

## Limieten

Zoekvolume uit Google Ads Live mag bij DataForSEO 12 keer per minuut per account. Tailr Core kent alleen een limiet voor de hele connector, dus 12 per minuut geldt ook voor de andere functies: 100 taken ophalen duurt daardoor minstens 8 minuten. Per aanroep gaat er precies één verzoek naar DataForSEO. Zoekoperatoren zoals `site:` worden geweigerd, ook na een aanhalingsteken, haakje of minteken (dus ook `"site:`; een gewoon woord met een dubbele punt, zoals `website:`, mag), omdat DataForSEO daar een hogere prijs voor rekent. Een `task_id` moet de vorm van een DataForSEO-id (UUID) hebben voor hij in het adres komt.

## Wat de code mag (manifest)

- **Hosts:** `api.dataforseo.com` en `sandbox.dataforseo.com`.
- `list_locations`: `GET /dataforseo_labs/locations_and_languages`.
- `get_account`: `GET /appendix/user_data`.
- `get_search_volume`: `POST /keywords_data/google_ads/search_volume/live`.
- `get_top_results`: `POST /serp/google/organic/live/regular`.
- `request_search_volume`: `POST /keywords_data/google_ads/search_volume/task_post`.
- `collect_search_volume`: `GET /keywords_data/google_ads/search_volume/task_get/*`.
- `request_top_results`: `POST /serp/google/organic/task_post`.
- `collect_top_results`: `GET /serp/google/organic/task_get/regular/*`.
- `get_keyword_suggestions`: `POST /dataforseo_labs/google/keyword_suggestions/live`.
- `get_competitor_keywords`: `POST /dataforseo_labs/google/domain_intersection/live`.
- De code krijgt het wachtwoord niet: Tailr Core logt in. De login is een gewone instelling en dus leesbaar voor de code, maar wordt niet gebruikt of teruggegeven.

## Persoonsgegevens

De connector geeft zoekcijfers, webadressen en paginatitels. `get_account` laat de accountnaam weg. Daarom zijn er geen `privacy`-markeringen.

## Testen

`node tests/run.mjs dataforseo` in de root van deze repository draait de functies tegen een nagebootste DataForSEO API (`tests/dataforseo.test.mts`), zonder account, netwerk of kosten. De Standard-methode (0.2.0) is alleen zo getest, niet tegen het echte DataForSEO; de controle op vervuilde resultaten (0.3.0) ook. Tegen het echte DataForSEO is de herkenning van omleidingen (0.1.2) niet getest; die test zou geld kosten.
