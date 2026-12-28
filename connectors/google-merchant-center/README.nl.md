# Google Merchant Center

Producten en hun status, afkeuringen met reden en oplossing, een samenvatting per status, en klikken en vertoningen uit de gratis vermeldingen. **Alleen lezen** voor het gewone gebruik; de enige uitzondering is de eenmalige registratie van het project bij het instellen (zie hieronder).

Gebaseerd op de openbare **Merchant API v1** van Google (`merchantapi.googleapis.com`; discovery-documenten `products_v1`, `issueresolution_v1`, `reports_v1` en `accounts_v1`); alle beschrijvingen zijn eigen tekst.

## Waarom de Merchant API en niet de Content API

De Merchant API is sinds juli 2025 algemeen beschikbaar en volgens Google de opvolger van de Content API for Shopping. De Content API is op 18 augustus 2026 uitgefaseerd: sinds 1 september 2026 geeft hij steeds vaker `410 Gone` en begin 2027 gaat hij helemaal uit. De bètaversie `v1beta` van de Merchant API bestaat ook niet meer. Deze connector gebruikt daarom alleen `v1`.

## Wat je moet aanmaken

1. **Merchant API inschakelen** in een Google Cloud-project (een project dat je al voor Google Analytics of Search Console gebruikt mag ook).
2. Een **serviceaccount** met een **JSON-sleutel** in hetzelfde project. Rollen in het project zijn niet nodig. Stap 1 en 2 kunnen in één keer met het commando voor **Cloud Shell** dat het stappenplan aanbiedt.
3. In Tailr Core: voeg de koppeling **Google Merchant Center** toe en plak of sleep het sleutelbestand op de invulpagina.
4. In Merchant Center (*Instellingen → Mensen en toegang → Persoon toevoegen*): voeg het e-mailadres van het serviceaccount toe, **voorlopig met de toegang Beheerder**. Het stappenplan geeft het adres om te kopiëren; het staat ook in het sleutelbestand (`client_email`).
5. Vul het **Merchant Center-account** in bij de koppeling (het nummer rechtsboven in Merchant Center, of kies het uit `list_accounts`).
6. **Registreer het project eenmalig**: voer in Tailr Core de functie `register_gcp_project` één keer uit (testknop bij de functie op de pagina van de koppeling). Google eist dit sinds de Merchant API: zonder registratie geeft elke aanroep `401` met *GCP project … is not registered with the merchant account*. Registreren kan alleen met de toegang Beheerder, bij een account met een **geverifieerde website**, en niet bij een testaccount. `developerEmail` is optioneel: een gewoon Google-account (geen serviceaccount) dat meldingen over de API krijgt.
7. **Zet de toegang terug**: geef het serviceaccount in Merchant Center **Alleen lezen** plus **Prestaties en inzichten**, en haal Beheerder weg. Zet in Tailr Core `register_gcp_project` uit voor alle rollen.

Google kent voor de Merchant API geen scope voor alleen lezen: de connector vraagt `https://www.googleapis.com/auth/content`. Dat het serviceaccount niets kan wijzigen, regel je daarom met de toegang in Merchant Center (stap 7). *Alleen lezen* is genoeg voor producten en statussen; *Prestaties en inzichten* is nodig voor de rapporten (`search_reports`, `free_listing_performance`).

## Functies

| Functie | Niveau | Wat |
| --- | --- | --- |
| `list_accounts` | read | Accounts waar het serviceaccount bij kan. Test van de verbinding en keuzelijst voor het account. |
| `list_products` (code) | read | Producten, één pagina per aanroep: offer-id, titel, link, afbeelding, prijs, beschikbaarheid, merk, GTIN, MPN, oordeel (`approved`, `pending`, `disapproved`), status per bestemming en aantal meldingen. |
| `list_product_issues` (code) | read | Producten met meldingen (standaard afgekeurd of minder getoond), met per melding code, ernst, veld, reden, oplossing, landen en link naar de uitleg; plus een telling per melding. Bladert zelf door de producten tot `max_products`. |
| `product_status_summary` | read | Aantallen actief, in behandeling, afgekeurd en bijna verlopen per bestemming en land, met de meldingen en het aantal producten per melding (`aggregateProductStatuses`). |
| `free_listing_performance` (code) | read | Vertoningen, klikken en doorklikratio uit de gratis vermeldingen (`marketing_method = 'ORGANIC'`) over een periode, per product, per dag of in totaal. |
| `search_reports` | read | Een eigen rapportquery (Merchant Center Query Language), bijv. op `product_performance_view`. Leest met `POST` (`readsWithPost`). |
| `register_gcp_project` | admin | Alleen bij het instellen: registreert het project eenmalig. Vraagt bij elke aanroep bevestiging. Zet hem daarna uit. |

## Limieten

Google publiceert geen vaste aantallen voor de Merchant API. Per groep van methoden is er een daglimiet en een limiet per minuut, die Google zelf instelt (voor producten ongeveer twee keer het aantal producten per dag); de daglimiet begint om 12:00 UTC opnieuw. Te veel geeft `429 RESOURCE_EXHAUSTED`. De connector houdt 120 verzoeken per minuut aan en bewaart antwoorden 10 minuten (accounts een uur). Gewijzigde producten zijn na enkele minuten zichtbaar.

## Wat de code mag (manifest)

- **Hosts:** `merchantapi.googleapis.com` en `oauth2.googleapis.com` (token).
- `list_products`: `GET /products/v1/accounts/*/products`, één verzoek.
- `list_product_issues`: hetzelfde pad, hooguit 12 pagina's van 1.000 producten (plafond 10.000).
- `free_listing_performance`: geen eigen verzoeken; roept alleen `search_reports` aan (`uses`), zodat hij een leesfunctie blijft. Het account-id wordt gecontroleerd (alleen cijfers) en offer-ids mogen geen aanhalingstekens bevatten, zodat de invoer de query niet kan veranderen.
- De code ziet de sleutel niet: Tailr Core voegt de login toe.

## Persoonsgegevens

Merchant Center bevat hier geen persoonsgegevens: producten, statussen en geaggregeerde cijfers. Daarom zijn er geen `privacy`-markeringen.

## Testen

`node tests/run.mjs google-merchant-center` in de root van deze repository draait de code-functies tegen een nagebootste Merchant API (`tests/google-merchant-center.test.mts`), zonder account of netwerk.

## Een functie toevoegen

Neem uit de discovery-documenten van Google (`https://merchantapi.googleapis.com/$discovery/rest?version=products_v1`, enz.) alleen de feiten over (pad, methode, parameters, veldnamen, toegestane waarden) en schrijf `title`, `summary` en `description` zelf. Schrijffuncties (producten invoegen of wijzigen) horen niet in deze connector. Verhoog `version` in `connector.json` en `connectors/index.json` en draai `tailr check`.

## Verzendinstellingen (0.2.0)

Geef de werkplek leesrecht op get_shipping_settings. Deze functie gebruikt de bestaande Merchant-koppeling. Ze leest de diensten en tariefgroepen van het account zonder de adressen van magazijnen terug te geven, en bij een vervoerderstarief zonder de postcode van vertrek. Een accounttarief bewijst niet welk bedrag bij een afzonderlijk artikel wordt getoond. Controleer ook de feed.
