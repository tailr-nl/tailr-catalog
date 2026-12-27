# bol

Aanbiedingen en waarom ze offline staan, bestellingen met de uiterste leverdatum, zendingen, retouren, facturen met specificatie, commissie, inzichten per aanbieding, zoekvolumes, prestatie-indicatoren, concurrerende aanbiedingen, prijssterren, beoordelingen per product en de status van een verwerking. **Schrijven alleen bij aanbiedingen, productcontent en het melden van een zending:** een aanbieding aanmaken en prijs, voorraad, levertijd en meer wijzigen, en titel, omschrijving, eigenschappen en foto's van een product aanleveren, steeds na bevestiging. Via Tailr Core ontvangt de koppeling ook **meldingen van bol** (webhooks), bijvoorbeeld bij een nieuwe bestelling.

Gebaseerd op de openbare documentatie van bol: de **Retailer API v10** (`api.bol.com/retailer`), de **Offer API v11** voor de aanbiedingen, de **Economic Operators API v1**, de **Delivery Promise API v1**, de **Product Content API v10** (`/retailer/content`), de **Subscriptions API v11** (`/retailer/subscriptions`) en de gedeelde **Process Status API v10** (`api.bol.com/shared`). Alle beschrijvingen zijn eigen tekst; alleen de feiten (paden, parameters, veldnamen, toegestane waarden, limieten) komen uit de specificaties en de functionele documentatie van bol.

## Versies

bol kiest de versie met de `Accept`-header. De koppeling stuurt standaard `application/vnd.retailer.v10+json`. De aanbiedingen gebruiken de **Offer API v11** (algemeen beschikbaar; de aanbiedingen van v10 vervallen op 1 februari 2027): `list_offers`, `get_offer`, `get_not_for_sale_reasons`, `create_offer` en `update_offer` zijn daarom code-functies die per verzoek `application/vnd.retailer.v11+json` meegeven (bij schrijven ook als `Content-Type`). Een gewone functie kan dat niet: de vaste `headers` van een koppeling gaan voor een header-parameter. De functies voor productcontent zijn code-functies omdat ze de invoer controleren en het antwoord compact maken; ook zij geven `application/vnd.retailer.v10+json` per verzoek mee (bij `POST` ook als `Content-Type`, want een gewone functie stuurt `application/json`). Om dezelfde reden als bij de aanbiedingen zijn `list_economic_operators` (`application/vnd.economic-operator.v1+json`), `list_delivery_profiles` (`application/vnd.delivery-promise.v1+json`) en de functies voor abonnementen (`application/vnd.subscriptions.v11+json`; de abonnementen van v10 zijn bij bol verouderd) code-functies.

## Wat je moet aanmaken

1. Log in op het **verkopersdashboard** van bol en open *Instellingen → Diensten → API-instellingen*.
2. Vul een **technisch contactpersoon** in en sla op. Zonder contactpersoon geeft bol geen toegang tot de API.
3. Klik bij *Client credentials voor de Retailer API* op **Aanmaken** en geef een naam, bijv. *Tailr Core*.
4. Klik onder de nieuwe Client-ID op **Toon secret**.
5. Voeg in Tailr Core de koppeling **bol** toe en plak de Client-ID en het secret op de invulpagina.

Tailr Core haalt zelf een token bij `https://login.bol.com/token` (OAuth2 client credentials, Basic-header) en gebruikt het tot het verloopt (ongeveer vijf minuten). bol blokkeert een IP-adres tijdelijk bij te veel tokenaanvragen; daarom vraagt Tailr Core niet per verzoek een nieuw token.

**Rechten.** API-gegevens met client credentials kunnen bij bol alles, ook wijzigen: fijnmazige rechten (alleen lezen per onderdeel) bestaan bij bol alleen voor koppelpartners met de *code flow*. Dat deze koppeling verder alleen leest, komt doordat ze alleen leesfuncties (`GET`) heeft, op `create_offer`, `update_offer`, `submit_product_content`, `create_shipment`, `add_track_and_trace` en de functies voor abonnementen na. Behandel het secret als een wachtwoord. bol heeft geen testomgeving; de demo-omgeving geeft vaste voorbeeldantwoorden.

## Functies

| Functie | Niveau | Wat |
| --- | --- | --- |
| `list_offers` (code) | read | Aanbiedingen (v11), per pagina met cursor; filter op EAN's, referentie, te koop of gewijzigd sinds. Prijs, staffels, voorraad, levering, te koop per land, economische operator. |
| `get_offer` (code) | read | Eén aanbieding (v11), met de redenen als hij ergens niet te koop is. |
| `get_not_for_sale_reasons` (code) | read | Waarom een aanbieding offline staat, per land (v11). |
| `create_offer` (code) | **write**, bevestiging bij de AI | Nieuwe aanbieding (v11) voor een EAN: prijs per stuk, voorraad, levertijd, economische operator; optioneel referentie, pauzeren en landen. Zie *Schrijven*. |
| `update_offer` (code) | **write**, bevestiging bij de AI | Prijs, voorraad, levertijd, economische operator, referentie, pauzeren of landen van een aanbieding wijzigen (`PATCH`). |
| `list_economic_operators` (code) | read | Economische operatoren van de winkel (id, naam, status, land), voor de keuze bij een aanbieding. Zonder adres en contactgegevens. |
| `list_delivery_profiles` (code) | read | Eigen leverprofielen (`profile_id`) met werkdagen en besteltijden. |
| `submit_product_content` (code) | **write**, bevestiging bij de AI | Titel, omschrijving, eigenschappen (attributen) en foto's van 1 tot 10 producten aanleveren; geeft per product het `process_status_id`. Zie *Productcontent*. |
| `get_content_upload_report` (code) | read | Uploadrapport: per attribuut en foto `PUBLISHED` of `DECLINED`, met de reden van bol. |
| `get_catalog_product` (code) | read | Wat bol nu over een EAN toont: gepubliceerd, productgroep (`chunk_id`), verrijkingsniveau, merk en attributen. |
| `get_chunk_recommendations` (code) | read (`POST`) | De drie productgroepen die volgens bol het best passen bij een titel en omschrijving. |
| `get_product_ratings` (code) | read | Beoordelingen van een EAN: aantal per aantal sterren, totaal (`count`) en gemiddelde op één decimaal (`average`). Nog geen beoordelingen: `found: false`, geen fout. Zie *Beoordelingen*. |
| `list_orders` (code) | read | Bestellingen (standaard open en FBR), per bestelling met titel, prijs, commissie en uiterste leverdatum per regel; alleen het land van de klant. Eén extra verzoek per bestelling voor de details. |
| `get_order` | read | Eén bestelling met regels; naam, postcode en plaats van de klant als schuilnaam (`privacy`). Geen e-mail, telefoon, straat of btw-/KvK-nummer. |
| `get_order_items` | read | De regels van één bestelling met prijs, commissie en uiterste leverdatum, en het land. Zonder andere klantgegevens; `list_orders` gebruikt deze functie. |
| `get_order_addresses` (alleen API) | read | Bezorg- en factuuradres, e-mail, telefoon en btw-/KvK-nummer van één bestelling, voor een app die verstuurt. De AI ziet deze functie niet. |
| `create_shipment` (code) | **write**, bevestiging bij de AI | Zending melden voor regels van een bestelling, met vervoerder en track-and-trace. Zie *Zendingen melden*. |
| `add_track_and_trace` (code) | **write**, bevestiging bij de AI | Track-and-tracecode toevoegen aan een zending die al zonder code gemeld is. Zie *Zendingen melden*. |
| `list_shipments` | read | Zendingen, zonder klantgegevens. |
| `get_shipment` | read | Eén zending met vervoerder en track-and-trace; klant als schuilnaam. |
| `list_returns` | read | Retouren met reden en afhandeling; zonder de opmerking van de klant. |
| `get_return` | read | Eén retour met de opmerking van de klant en de klant als schuilnaam. |
| `list_invoices` (code) | read | Facturen over hooguit 31 dagen (standaard vier weken), met bedragen. |
| `get_invoice` (code) | read | Eén factuur: het UBL-formaat van bol compact, met totalen en regels per soort. |
| `get_invoice_pdf` (code, alleen API) | read | Eén factuur als pdf (base64, hooguit 700 kB), voor een app die hem doorstuurt, zoals de werkplek naar de scanservice van Exact. De AI ziet deze functie niet. Vraagt een Tailr Core met binaire antwoorden (tailr-core#495); een oudere geeft een duidelijke fout. |
| `get_invoice_specification` (code) | read | Transacties van een factuur, met totalen per soort, bestelling of EAN. |
| `get_commission` | read | Commissie voor een EAN bij een verkoopprijs, met tijdelijke kortingen. |
| `get_offer_insights` | read | Bezoekers en koopblokpercentage per aanbieding, per dag, week of maand. |
| `get_sales_forecast` | read | Verkoopverwachting per aanbieding, 1 tot 12 weken vooruit. |
| `get_search_terms` | read | Zoekvolume op bol voor een zoekterm, met verwante zoektermen. |
| `get_performance_indicators` | read | Score op de normen van bol per ISO-week. |
| `list_competing_offers` | read | Alle aanbiedingen op bol voor een EAN, met prijs en koopblok. |
| `get_price_star_boundaries` | read | Prijsgrenzen voor één tot vijf prijssterren. |
| `get_process_status` | read | Status van één verwerking (`processStatusId`); bij productcontent is `entityId` bij `SUCCESS` de `upload_id`. |
| `find_process_status` | read | Verwerkingen voor een object en soort opdracht. |
| `list_subscriptions` (code) | read | Abonnementen op meldingen: waarover, aan of uit, en of het adres bij deze koppeling hoort. Zonder het adres. |
| `create_subscription` (code, alleen API) | **admin** | Abonnement maken op het adres van Tailr Core. Tailr Core roept hem zelf aan als je webhooks aanzet; de AI ziet hem niet. Zie *Webhooks*. |
| `test_subscription` (code) | **write**, bevestiging bij de AI | bol een testbericht laten sturen. |
| `delete_subscription` (code) | **admin**, altijd bevestiging | Abonnement verwijderen. |

Niet opgenomen: een aanbieding verwijderen, staffelprijzen zetten, refurbished-aanbiedingen, het datamodel van bol per productgroep (zie *Productcontent*), productfamilies, een gemelde track-and-tracecode vervangen, retouren afhandelen, economische operatoren of leverprofielen aanmaken, FBB-voorraad en -inzendingen, verzendlabels (PDF), advertenties, een abonnement wijzigen, en meldingen via Google Pub/Sub of AWS SQS.

## Bestaande aanbiedingen herkennen na een migratie

Stel dat je winkel na een migratie geen lokaal publicatierecord meer heeft voor een artikel van € 29,95. Controleer eerst of de aanbieding al bij bol bestaat. Dat kan volledig met leesrechten.

1. Roep `list_offers` aan met `{"ean":["8712345678906"]}`. Laat het filter `for_sale` weg, zodat je ook offline aanbiedingen vindt. Geef bij een volgende pagina de waarde van `next_cursor` mee als `cursor` en behoud het EAN-filter.
2. Vergelijk per resultaat de EAN, de staat (`condition`) en de eigen referentie (`reference`) met je artikel. Controleer de stukprijs (`price`) en de verkoopstatus per land (`for_sale`).
3. Vind je één passende aanbieding met `price: 29.95`, `for_sale.NL: true` en `for_sale.BE: false`? Dan bestaat de aanbieding al en is ze in Nederland te koop. Met `get_offer` en de gevonden `offer_id` kun je nagaan waarom ze in België offline staat.

Bewaar bij een eenduidige match de bestaande `offer_id` in je eigen administratie. Een afwijkende prijs of een offline status is geen reden om opnieuw te publiceren. Controleer onduidelijke of ontbrekende matches handmatig voordat je `create_offer` gebruikt.

## Schrijven

`create_offer` en `update_offer` hebben niveau `write` en `confirmationRequired: "ai"`: roept de AI ze aan, dan bevestigt de gebruiker elke aanroep in Tailr Core. Een eigen app (zoals de werkplek) die de beheerder voor precies deze functie op *Toestaan* zette, voert ze direct uit en zorgt zelf voor de bevestiging.

- **Levertijd.** Precies één van twee: `min_days` + `max_days` (de vaste levertijden van bol, `BOL_DELIVERY_PROMISE`) of `profile_id` (een eigen leverprofiel, `MY_DELIVERY_PROMISE`). bol staat alleen deze combinaties toe: **0-1** (binnen 24 uur), **1-2**, **2-3**, **3-5**, **4-8** en **1-8** dagen. Bij 0-1 vraagt bol ook het laatste besteltijdstip voor levering de volgende dag: `ultimate_order_time`, een heel uur van 12:00 tot en met 23:00. Een andere combinatie, beide manieren tegelijk of een besteltijd bij een andere levertijd geeft `invalid_input` met de toegestane keuzes, zonder verzoek aan bol. Levertijd geldt alleen voor FBR: bij een FBB-aanbieding weigert `update_offer`.
- **Prijs.** `unit_price` is de prijs per stuk inclusief btw (1 tot 9999 euro, op de cent): de eerste `bundlePrices` met `quantity` 1. bol vervangt bij een wijziging de hele lijst; `update_offer` leest daarom eerst de aanbieding en laat staffels vanaf 2 stuks staan. Komt een staffel dan niet meer onder de nieuwe prijs, dan `invalid_input` (pas de staffels eerst in het verkopersdashboard aan).
- **Voorraad.** `stock_amount` 0 tot 999. Bij aanmaken zet de koppeling `managedByRetailer: false`: bol trekt open bestellingen zelf van de voorraad af.
- **Staat.** `condition` is `NEW` (standaard) of voor tweedehands `AS_NEW`, `GOOD`, `REASONABLE` of `MODERATE`. EAN en staat zijn de sleutel van een aanbieding bij bol en kunnen niet gewijzigd worden.
- **Antwoord.** bol verwerkt aanbiedingen in v11 meteen (`201` met `offerId`, `204` bij wijzigen). `create_offer` geeft `offer_id` en, als bol dat meestuurt, `process_status_id`; `update_offer` geeft `changed` met de gewijzigde velden. Of de aanbieding daarna te koop is, beslist bol apart: zie `get_offer`.
- **Conflict.** `409` geeft `conflict`: bij `update_offer` verwerkt bol al een andere wijziging van dezelfde aanbieding (er is niets gewijzigd; lees opnieuw en probeer één keer opnieuw), bij `create_offer` bestaat er al een aanbieding voor die EAN en staat.

## Zendingen melden

`create_shipment` stuurt `POST /retailer/shipments` met een of meer regels van één bestelling. Zonder `quantity` neemt bol het hele openstaande aantal. `transporter_code` is een code uit de lijst van bol (`TNT` = PostNL, `OTHER` = anders); bol mengt `-` en `_`, daarom controleert de functie de code vooraf. bol antwoordt `202` met een `process_status_id`: de melding is pas gelukt als `get_process_status` `SUCCESS` geeft. Verzendlabels via bol (`shippingLabelId`) zitten er niet in.

`add_track_and_trace` stuurt `PUT /retailer/transports/{transport-id}` voor een zending die al gemeld is zonder code. `transport_id` is `transport.transportId` uit `list_shipments`, niet het `shipmentId`. De code is de kale code, zonder link; `transporter_code` hoeft alleen als de vervoerder nog ontbreekt. bol antwoordt ook hier `202` met een `process_status_id`. Volgens de [uitleg van bol](https://api.bol.com/retailer/public/Retailer-API/v10/functional/retailer-api/orders-shipments.html) werkt dit alleen als de code nog ontbreekt; bol raadt af om er een code of vervoerder mee te wijzigen. De functie kijkt niet zelf of er al een code staat: controleer dat vooraf met `get_shipment`.

## Webhooks: meldingen van bol ontvangen

bol kan zelf melden dat er iets gebeurt. Tailr Core ontvangt de melding, maakt er een gebeurtenis van en stuurt die ondertekend door naar één adres dat jij instelt.

### Inrichten

Inrichten is **één bevestiging in Tailr Core**. Je neemt geen adres over en maakt zelf niets aan bij bol. Hiervoor is **Tailr Core 0.3.0 of nieuwer** nodig.

1. **Stel de bestemming in** bij *Webhooks* op de pagina van de koppeling in Tailr Core: je eigen app of automatisering. Doe dit eerst: wat zonder bestemming binnenkomt, wordt niet bewaard.
2. **Zet webhooks aan** en bevestig. Tailr Core maakt dan zelf het abonnement bij bol (`create_subscription`) voor `ORDER`, `SHIPMENT` en `PROCESS_STATUS`, en bewaart het id.

bol noemt bij abonnementen een wachttijd tot ongeveer 15 minuten voordat een wijziging overal werkt. Reken daar ook op bij de eerste melding.

**Adres vervangen.** Tailr Core maakt eerst een nieuw abonnement en verwijdert daarna het oude, op id. Andere abonnementen van je winkel blijven staan. Haal na het vervangen de bestellingen van het laatste uur op met `list_orders` en `changed_since`, want het nieuwe abonnement kan later beginnen dan het oude stopt.

**Uitzetten.** Tailr Core verwijdert het abonnement bij bol.

**Had je al een abonnement dat je zelf maakte?** Dat kent Tailr Core niet. Het blijft werken zolang het adres gelijk blijft. Vervang je het adres, verwijder het oude abonnement dan één keer zelf met `delete_subscription`. Je herkent het in `list_subscriptions` aan `for_this_connection: true` met een ander `subscription_id`.

**Lukt het aanmelden niet?** Dan verandert er niets: webhooks blijven uit, of het oude adres blijft gelden. Tailr Core toont de reden.

- **Geen toegang:** controleer de API-gegevens van de koppeling.
- **Conflict:** kijk met `list_subscriptions` wat er al staat. De documentatie van bol noemt geen maximum en geen verbod op meer abonnementen naast elkaar, maar bevestigt het ook niet. Weigert bol een tweede abonnement bij het vervangen, zet webhooks dan uit en weer aan: dan gaat het oude eerst weg.
- **Onduidelijk of het gelukt is:** kijk met `list_subscriptions` of er een abonnement is bijgekomen, en verwijder het met `delete_subscription` voordat je het opnieuw probeert.

**Uitwijk: met de hand.** Alleen op een Tailr Core ouder dan 0.3.0. Die negeert het automatische aanmelden en toont het adres één keer. Voer dan op de pagina van de koppeling `create_subscription` uit met *Test* en vul het adres zelf in, nooit via de AI. Het adres staat daar dan wel in het Log.

### Wat aanmelden precies doet

- `create_subscription` kijkt eerst of er al een abonnement op precies dit adres is. Dan komt er geen tweede bij. Heeft dat abonnement andere soorten of staat het uit, dan krijg je `conflict` en wijzigt er niets.
- De functie gebruikt `POST /retailer/subscriptions`. bol noemt die route verouderd en wijst naar `/with-removal-token`, maar de echte API weigert die nieuwe route nog met `405` (20 december 2026). Pas als bol de oude route weghaalt, gebruikt de functie de nieuwe.
- De oude route geeft geen id terug. De functie zoekt het abonnement op dit adres daarna op in de lijst.
- De functie verwijdert nooit een abonnement.

### Controleren of het werkt

- Voer `test_subscription` uit met het `subscription_id` uit `list_subscriptions`. Dezelfde test nog eens op één dag weigert Tailr Core (`duplicate_run`); voeg dan `"_tailr_operation": "poging-2"` toe, met telkens een nieuwe waarde. Bij de gebeurtenissen van de koppeling verschijnt daarna een regel met *Genegeerd* (*Ignored*). Dat is goed: het testbericht is aangekomen, maar er hoort geen bestelling bij.
- **Staat er niets?** Kijk met `list_subscriptions` of het abonnement bestaat, aan staat (`enabled`) en bij deze koppeling hoort (`for_this_connection`). Klopt dat, wacht dan tot een kwartier na het aanzetten. Blijft het stil, vervang dan het adres in Tailr Core.
- **Mislukt een gebeurtenis met `missing_permission`?** Dan staat `get_order`, `get_order_addresses`, `get_shipment` of `get_process_status` uit bij de koppeling. Tailr Core laat de webhook dan ook niet bij dat pad.

**bol kan een abonnement uitzetten.** Tailr Core moet binnen 5 seconden antwoorden. Lukt het afleveren niet, dan probeert bol het nog negen keer in ongeveer 10 minuten. Daarna vervalt het bericht en zet bol het abonnement uit: `list_subscriptions` toont dan `disabled_by_bol`. Dat kan dus gebeuren als Tailr Core langer dan 10 minuten onbereikbaar is. Vervang het adres dan in Tailr Core: die maakt een nieuw abonnement en verwijdert het oude. Gemiste meldingen stuurt bol niet na; haal ze op met `list_orders` en `changed_since`. Laat een app die geen bestelling mag missen, daarom ook af en toe zelf `list_orders` lezen.

### Gebeurtenissen

| Gebeurtenis | Wanneer | Bij bol |
| --- | --- | --- |
| `order.created` | Er is een nieuwe bestelling | `ORDER`, `ORDER_CREATED` |
| `order.cancellation_requested` | De klant vraagt om annulering, en bij minstens één regel staat dat verzoek | `ORDER`, `ORDER_ITEM_CANCELLATION_REQUEST` |
| `shipment.updated` | Er is nieuws over het vervoer, zoals onderweg of bezorgd | `SHIPMENT`, `UPDATE_TRANSPORT_EVENT` |
| `process.succeeded`, `process.failed`, `process.timed_out` | Een verwerking is klaar, bijvoorbeeld van `create_shipment` | `PROCESS_STATUS` |

Wat bol **niet** via een webhook meldt:

- **een retour**: daar is geen melding voor, dus lees `list_returns`;
- **een voltooide annulering** en **een nieuwe zending**: alleen het verzoek van de klant en nieuws over het vervoer;
- **prijssterren, concurrerende aanbiedingen en het wel of niet te koop zijn van een aanbieding**: die stuurt bol alleen naar Google Pub/Sub of AWS SQS.

**Voer een actie nooit twee keer uit.** bol kan dezelfde melding vaker sturen, ook in een andere volgorde, en geeft er geen eigen id bij. Kijk daarom naar het id: verwerk `order.created` maar één keer per bestelling.

### Hoe de afzender wordt gecontroleerd

bol ondertekent met een openbare sleutel (RSA), en dat kan Tailr Core nog niet controleren (tailr-core#547). Het token in het adres is dus de enige bescherming, en het bericht is alleen een seintje. De connector neemt er de soort en het id uit, haalt de stand op bij bol en geeft alleen door wat bol bevestigt. Iemand die het adres kent, kan dus hooguit een gebeurtenis herhalen over iets dat echt bij jouw winkel hoort.

Kent bol het id nog niet, dan probeert Tailr Core het na 30 seconden en na ongeveer 2 minuten opnieuw. Daarna staat het bericht op *Genegeerd*.

### Wat er in `data` staat

Altijd de stand op het moment van ophalen, met de veldnamen van bol:

- **Bestelling:** `orderId`, `orderPlacedDateTime` en per regel in `items`: `orderItemId`, `ean`, `offerId`, `quantity`, `quantityShipped`, `quantityCancelled`, `cancellationRequest`, `latestChangedDateTime`, `fulfilmentMethod` (FBR of FBB), `latestDeliveryDate`, `exactDeliveryDate` en `expiryDate`.
- **Zending:** `shipmentId`, `shipmentDateTime`, `orderId`, `orderPlacedDateTime`, `transportId`, `transporterCode`, de regels in `items`, en `transportEvents` met `eventCode` en `eventDateTime`.
- **Verwerking:** `processStatusId`, `entityId` (waar het over gaat), `eventType` (bijvoorbeeld `CREATE_SHIPMENT`), `status` en `createTimestamp`.
- **Niet:** naam, adres, e-mail en telefoon van de klant, prijzen, producttitel, je eigen referentie, de track-and-tracecode, en de omschrijving en foutmelding van een verwerking. Een veld dat bol niet meestuurt, ontbreekt. Heb je meer nodig, haal het dan op met het id.

### Waar het adres blijft

- `create_subscription` is alleen voor de API (`audience: "api"`): de AI ziet de functie niet en kan hem niet uitvoeren. Hij neemt alleen een adres van Tailr Core aan dat bij deze koppeling hoort.
- Geen enkele functie geeft het adres terug, en fouten van bol krijgen een eigen tekst omdat bol het adres erin kan herhalen. Ook het `removalToken` van bol blijft weg: daarmee kan iedereen het abonnement verwijderen.
- Tailr Core 0.3.0 houdt het adres uit het Log (`"secret": true`). Een oudere versie negeert dat: het adres staat dan bij de aanroep van `create_subscription` in het Log, zichtbaar voor beheerders.

## Productcontent

De werkwijze bij bol: content aanleveren, de verwerking volgen, en na ongeveer een uur in het uploadrapport per attribuut zien wat bol ermee deed.

1. **Voorbereiden (lezen).** `get_catalog_product` laat zien of bol de EAN al kent (anders `not_found`), in welke productgroep (`chunk_id`) het product staat en wat er al is ingevuld; die content kan van meerdere verkopers komen. Voor een nieuw product geeft `get_chunk_recommendations` (naam, eventueel omschrijving) de drie best passende productgroepen met hun kans; de keuze is aan de gebruiker.
2. **Aanleveren (`submit_product_content`, write).** Per product `ean`, `attributes` en `assets`; `language` is `nl` (standaard), `nl-BE`, `fr` of `fr-BE`. bol neemt één product per verzoek; de functie stuurt er hooguit tien na elkaar, nadat alle invoer is gecontroleerd. Antwoord `202` met een `processStatusId` per product.
3. **Volgen.** `get_process_status` met dat id: `PENDING` → `SUCCESS` betekent dat bol de content heeft opgeslagen en de verwerking is gestart; `entityId` is dan de `upload_id`.
4. **Uploadrapport.** `get_content_upload_report` met de `upload_id`, op zijn vroegst ongeveer een uur later (bol bewaart het 28 dagen): per attribuut en foto `status`, `sub_status` en `reason`. `only_problems: true` toont alleen wat niet is gepubliceerd. `IDENTICAL_VALUE_AS_BEFORE` en `REJECTED` (bol koos de content van een ander) zijn geen fouten in de aanlevering.

**Attributen.** De connector kent geen vaste lijst: elk attribuut gaat mee met de id uit het datamodel van bol (altijd Engels, precieze schrijfwijze, zoals `Name`, `Description`, `Brand`, `Product Classification`, `Manufacturer Name`), met de waarde in de gekozen taal. Een waarde is tekst, een getal, een lijst waarden of `{ value, unit_id }` voor een maat (`unece.unit.CMT`). Ook de lijstvorm van bol (`[{ id, values: [{ value, unitId }] }]`) mag. Lege waarden vallen weg (`skipped_empty`). Alleen deze krijgen een behandeling:

- `EAN` zet de connector er zelf in, uit het veld `ean`.
- `Name`: tags eruit, witruimte samengevoegd, hooguit 250 tekens (anders `invalid_input`).
- `Description`: alleen `b`, `br`, `h3`, `li`, `ol`, `ul`, `p` en `strong` blijven staan, zonder attributen. Andere tags gaan eruit (de tekst blijft; `script`, `style` en dergelijke met inhoud en al) en staan in `description_removed_tags`; een losse `<` wordt `&lt;`. Daarna hooguit 3000 tekens inclusief tags (anders `invalid_input`, er wordt niets afgekapt).
- **Merk en fabrikant** (`Brand`, `Manufacturer Name`, `Manufacturer Address`, `Manufacturer Email`) zijn gewone attributen: de connector vult nooit zelf een merk in. bol staat een merk alleen toe als het voor dat soort artikel bij het BOIP is geregistreerd; zonder geregistreerd merk vraagt het datamodel *merkloos*.

**Verplicht.** Voor een product dat bol nog niet kent: `Name`, `Product Classification` (de `chunk_id`) en `Manufacturer Name`, `Address` en `Email` (GPSR), en voor publicatie (verrijkingsniveau 1) meestal ook `Brand` en `Description`. Wat ontbreekt staat per product in `missing_for_new_product` en `missing_for_level_1`; dat is een hint, geen fout, want voor een bestaand product mag je alleen de attributen sturen die je wilt wijzigen. Welke attributen een productgroep verder kent, welke waarden zijn toegestaan en welke fotolabels er zijn, staat in het datamodel.

**Foto's.** `assets: [{ url, labels }]`, hooguit 30: een openbare `http(s)`-URL direct naar het bestand en één of twee labels uit het datamodel (bijv. `FRONT`, `SIDE`, `DETAIL`). Welke labels een productgroep kent, controleert de connector niet; een fout label staat in het uploadrapport.

**Fouten bij meer producten.** Alle invoer wordt eerst gecontroleerd: is één product fout, dan gaat er niets naar bol. Gaat een verzoek bij bol mis nadat eerdere producten al zijn verstuurd, dan staat dat per product in het antwoord (`sent: false` met `error`); bij `rate_limited` stopt de functie en krijgt de rest `not_sent: true`. Eén product dat mislukt geeft gewoon de fout.

**Het datamodel.** bol publiceert het datamodel (productgroepen, attributen, toegestane waarden, fotolabels) als één JSON-bestand per taal op `productdatamodel.s-bol.com` (v10, dagelijks bijgewerkt, ongeveer 40 MB). Een code-functie kan dat niet ophalen: `ctx.request` mag alleen naar de host van `baseUrl`, en Tailr Core weigert antwoorden boven ongeveer 32 MB (`response_too_large`). Er is daarom (nog) geen functie voor het datamodel per productgroep.

**Rechten.** `get_chunk_recommendations` verandert niets, maar bol wil de vraag als `POST`. Tailr Core telt een `POST` uit een code-functie als schrijven (`readsWithPost` bestaat alleen voor gewone functies, en die sturen `application/json`, wat bol weigert). Wie de functie gebruikt, heeft dus schrijfrechten op de koppeling nodig.

## Beoordelingen

`get_product_ratings` leest `GET /retailer/products/{ean}/ratings` (Retailer API v10). bol geeft per aantal sterren het aantal beoordelingen, voor het product en dus voor alle verkopers van die EAN samen. De functie maakt daar dit van:

```json
{ "ean": "8712345678951", "found": true, "count": 9, "average": 4.9, "stars": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 8 } }
```

- `stars` heeft altijd de sleutels `"1"` tot en met `"5"`; sterren die bol weglaat tellen als 0, onbekende waarden tellen niet mee.
- `average` is het gemiddelde op één decimaal (gewone afronding), `null` zonder beoordelingen.
- Heeft bol nog geen beoordelingen, dan antwoordt bol met `404`; de functie geeft dan `found: false`, `count: 0`, `average: null` en alle sterren op 0, geen fout. Andere fouten (`401`, `429`, `5xx`) komen gewoon terug.
- bol geeft via de Retailer API geen reviewteksten en geen namen van klanten.
- Een code-functie kan in het manifest geen eigen bewaartijd (`cacheTtlSeconds`) krijgen. Beoordelingen veranderen langzaam: een afnemer zoals de werkplek leest ze liefst hooguit een keer per dag en bewaart ze zelf.

## Limieten

bol stelt per endpoint een eigen limiet in, van 9 per minuut (factuurspecificatie) tot 50 per seconde (aanbiedingen), en stuurt bij elk antwoord `X-RateLimit-Limit`, `X-RateLimit-Remaining` en `X-RateLimit-Reset` (seconden tot de reset). Tailr Core leest die headers: staat het resterende aantal op 0, dan wacht de koppeling tot de reset. Een `429` wordt bij leesfuncties tot twee keer opnieuw geprobeerd en komt anders terug als `rate_limited`; de code-functies noemen dan de limiet en de wachttijd. De koppeling houdt daarnaast 120 verzoeken per minuut en 2 tegelijk aan, en bewaart antwoorden een minuut (commissie, inzichten en prijssterren een uur; verwerkingsstatus niet). De actuele lijst staat op <https://api.bol.com/retailer/public/ratelimits>.

## Wat de code mag (manifest)

- **Hosts:** `api.bol.com` en `login.bol.com` (token).
- `list_offers`: `GET /retailer/offers`, één verzoek.
- `get_offer`: `GET /retailer/offers/*` en, als hij niet te koop is, `GET /retailer/offers/*/not-for-sale-reasons`.
- `get_not_for_sale_reasons`: `GET /retailer/offers/*/not-for-sale-reasons`.
- `create_offer`: `POST /retailer/offers`, één verzoek.
- `update_offer`: `PATCH /retailer/offers/*`, met daarvoor `GET /retailer/offers/*` als de prijs of levertijd verandert.
- `list_economic_operators`: `GET /retailer/economic-operators`; `list_delivery_profiles`: `GET /retailer/delivery-promise/profiles`.
- `submit_product_content`: hooguit 10 keer `POST /retailer/content/products`, één per product.
- `create_shipment`: `POST /retailer/shipments`, één verzoek; `add_track_and_trace`: `PUT /retailer/transports/*`, één verzoek.
- `get_content_upload_report`: `GET /retailer/content/upload-report/*`; `get_catalog_product`: `GET /retailer/content/catalog-products/*`; `get_chunk_recommendations`: `POST /retailer/content/chunk-recommendations`.
- `get_product_ratings`: `GET /retailer/products/*/ratings`, één verzoek.
- `list_subscriptions`: `GET /retailer/subscriptions`; `create_subscription`: `GET /retailer/subscriptions` en `POST /retailer/subscriptions` (of `/with-removal-token` als die er niet meer is); `test_subscription`: `POST /retailer/subscriptions/test/*`; `delete_subscription`: `DELETE /retailer/subscriptions/*`.
- Webhook `notifications`: één `GET` per melding, op `/retailer/orders/*`, `/retailer/shipments/*` of `/shared/process-status/*`.
- `list_orders`: `GET /retailer/orders`, en hooguit 50 keer de functie `get_order_items`.
- `list_invoices`, `get_invoice`, `get_invoice_pdf`, `get_invoice_specification`: `GET /retailer/invoices`, `/retailer/invoices/*` en `/retailer/invoices/*/specification`.
- Ids uit de invoer (offer-id, factuurnummer, EAN, economische operator, leverprofiel, upload-id) worden gecontroleerd op een vast patroon, zodat het pad niet kan veranderen. De code ziet het secret en het token niet.

## Persoonsgegevens

- **Lijsten zonder persoonsgegevens:** `list_orders` geeft van de klant alleen het land; `list_shipments` heeft geen klantgegevens; `list_returns` laat de opmerking van de klant weg (`transform.exclude`).
- **Eén tegelijk, met schuilnamen:** `get_order`, `get_shipment` en `get_return` hebben een `privacy`-markering: alleen de velden in `sensitivity` gaan door, naam, postcode, plaats, bedrijfsnaam en de naam van een afhaalpunt (en de opmerking bij een retour) krijgt de AI als schuilnaam, één record per aanroep. E-mail, telefoon, straat, huisnummer, btw- en KvK-nummer staan ook in `transform.exclude`. Zoals bij WooCommerce mag de AI de echte voor- en achternaam bij een bestelling alleen zien als de beheerder dat toestaat (`chat.allowReal`).
- **Het volledige adres alleen voor apps:** `get_order_addresses` (`audience: "api"`) geeft per bestelling de echte gegevens aan een bevoegde app. Geef dit recht alleen aan een app die verstuurt of factureert. Staat er `ANONYMISED`, dan moet de app ook wissen wat ze eerder bewaarde.
- bol zelf: de klant kan zijn gegevens verbergen (dan staat er `ANONYMISED`), het e-mailadres verdwijnt na 61 dagen en de factuurgegevens na een maand.
- `list_competing_offers` geeft het `retailerId` van andere verkopers; dat is een nummer van een winkel, geen persoon.
- `list_economic_operators` laat het adres en de contactgegevens (e-mail, telefoon) van de operator weg; alleen het land blijft.

## Testen

`node tests/run.mjs bol` in de root van deze repository draait de code-functies tegen een nagebootste bol-API (`tests/bol.test.mts`), zonder account of netwerk: de juiste `Accept`-header per versie, de vorm van de antwoorden, de invoercontrole, aanmaken en wijzigen tegen een nagebootste Offer API die onthoudt wat er is aangemaakt (de toegestane levertijden, staffels die blijven staan, `409` als `conflict`, ongeldige invoer die bol niet bereikt), productcontent (attributen en foto's in de vorm van bol, de opgeschoonde omschrijving, merk alleen als het is meegegeven, stoppen bij `429`, ongeldige invoer die bol niet bereikt, uploadrapport, catalogusproduct en productgroepen), beoordelingen (totaal en gemiddelde op één decimaal, `404` als leeg resultaat), en de doorgifte van `429` met de `X-RateLimit`-headers en van `401`, `403` en `404`. De webhook en de abonnementen staan in `tests/bol-webhooks.test.mts` (`node tests/run.mjs bol-webhooks`). bol heeft geen sandbox; test daarna met een eigen account en zet bij twijfel de winkel even op pauze.

## Een functie toevoegen

Neem uit de specificaties van bol (`https://api.bol.com/retailer/public/apispec/Retailer%20API%20-%20v10`, `https://api.bol.com/registry/api-definitions/offers/offers-v11.yaml`, `https://api.bol.com/registry/api-definitions/product-content/product-content-v10.yaml`, `https://api.bol.com/registry/api-definitions/subscriptions/subscriptions-v11.yaml`) alleen de feiten over en schrijf `title`, `summary` en `description` zelf. Een schrijffunctie krijgt `level: "write"` of `"admin"` en `confirmationRequired`. Verhoog `version` in `connector.json` en `connectors/index.json` en draai `tailr check`.
