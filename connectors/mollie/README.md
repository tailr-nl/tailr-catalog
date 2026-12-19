# Mollie

Alles wat je bij Mollie doet, via de API v2: betalingen, terugbetalingen, captures, chargebacks, klanten, machtigingen, abonnementen, betaallinks, checkoutsessies, verkoopfacturen, uitbetalingen (settlements en payouts), saldi, profielen en betaalmethoden, webhooks, terminals, de zakelijke rekening en de functies voor partners en platforms (Connect). Elke operatie van de API is één functie: 126 stuks, plus een overzicht van klanten voor dashboards en twee code-functies.

Gebaseerd op de openbare API van Mollie; beschrijvingen zijn eigen tekst.

## Instellen

1. Maak in het Mollie-dashboard een **Advanced access token**: *Developers → API keys → Advanced access tokens*. Daarvoor heb je de rol Admin nodig.
   - Kies **live**, of **test** om eerst te proberen. Koppel het token zo mogelijk aan het profiel van de webshop.
   - Geef alleen de rechten die je gebruikt: `.read` om te lezen, `.write` om te wijzigen. Het stappenplan in Tailr Core heeft twee lijsten om te kopiëren.
2. Voeg in Tailr Core de koppeling **Mollie** toe en plak het token op de invulpagina. Een `live_`- of `test_`-sleutel wordt geweigerd: die hoort bij één profiel en mag onder meer uitbetalingen, saldi en facturen niet zien.
3. Hoort het token niet bij één profiel? Kies dan na het verbinden het profiel (de webshop) uit de lijst. Tailr Core geeft het daarna mee als `profileId`.
4. Tailr Core test de verbinding met *Saldo* (`get_balance`).
5. Geef elke rol het niveau dat past: lezen, schrijven of beheer.

## Webhooks: meldingen van Mollie ontvangen

Mollie kan zelf melden dat er iets verandert. Tailr Core ontvangt de melding, maakt er een gebeurtenis van en stuurt die ondertekend door naar één adres dat jij instelt. Er zijn twee soorten, elk met een eigen adres:

| | `payments` (klassiek) | `events` (nieuw) |
| --- | --- | --- |
| Bij Mollie | `webhookUrl` bij een betaling, abonnement of betaallink | *Developers → Webhooks*, voor het hele account |
| Wat Mollie stuurt | Alleen het id van de betaling | Een ondertekend bericht, meestal met het object erbij |
| Controle | Geen handtekening: Tailr Core haalt de stand altijd zelf op bij Mollie | Handtekening in `X-Mollie-Signature` |
| Kies dit | Als je zelf de betalingen aanmaakt en per betaling een adres kunt meegeven | In andere gevallen, bijvoorbeeld als een webshop de betalingen aanmaakt |

Een betaling heeft maar één `webhookUrl`. Vervang dus nooit het adres dat je webshop gebruikt: de webshop hoort dan niet meer dat er betaald is.

### Inrichten

1. **Vul het webhookgeheim in** bij de instellingen van de koppeling in Tailr Core. Zonder waarde kun je webhooks niet aanzetten. Je hebt het geheim van Mollie nu nog niet: vul eerst een lange willekeurige waarde in, bijvoorbeeld uit je wachtwoordbeheerder. Gebruik je alleen `payments`, dan blijft die waarde staan.
2. **Zet webhooks aan** bij de koppeling en kopieer de adressen. Je ziet ze maar één keer. Er staat een token in: behandel ze als een wachtwoord en plak ze niet in een gesprek met de AI.
3. **Vul het adres in bij Mollie.**
   - **`payments`:** geef het adres mee als `webhookUrl` als je app een betaling, abonnement of betaallink aanmaakt. Bij een abonnement geldt het voor elke betaling die eruit volgt.
   - **`events`:** maak in het Mollie-dashboard bij *Developers → Webhooks* een webhook met dit adres en kies de gebeurtenissen. Kun je kiezen, neem dan de volledige inhoud (*full payload*).
4. **Maak het geheim gelijk** (alleen `events`). Vraagt Mollie om een geheim, geef dan de waarde uit stap 1. Maakt Mollie er zelf een, zet dat dan in Tailr Core. Ben je het kwijt, maak dan een nieuw geheim met *Roll secret*. Zolang de geheimen verschillen, weigert Tailr Core de berichten.
5. **Stel de bestemming in** in Tailr Core: het adres van je eigen app of automatisering. Bewaar het geheim dat je daar krijgt; daarmee controleert je app dat een bericht echt van Tailr Core komt.

Het token van Mollie heeft voor `payments` de rechten `payments.read` en `refunds.read` nodig. Voor `events` is geen extra recht nodig om te ontvangen.

### Controleren of het werkt

- **`payments`:** maak een betaling met het adres als `webhookUrl` en rond die af. In de lijst met gebeurtenissen bij de koppeling staat daarna `payment.paid`. Wil je dat zonder echt geld doen, gebruik dan een aparte koppeling met een test-token: een testbetaling valt weg bij een koppeling met een live-token, en andersom.
- **`events`:** stuur een testbericht vanuit Mollie of met `test_webhook`. Mollie beschrijft de vorm daarvan niet; het kan in Tailr Core als *Genegeerd* (*Ignored*) staan. Dat is goed: het bericht is aangekomen en de handtekening klopt.
- **Staat er niets?** Kijk dan in de foutenlog van Tailr Core. `signature_invalid` betekent dat het geheim anders is dan bij Mollie. Mollie probeert het tien keer in 26 uur opnieuw.

### Gebeurtenissen

**`payments`** geeft de stand van de betaling op het moment van ophalen, want Mollie zegt niet wat er veranderde:

| Gebeurtenis | Wanneer |
| --- | --- |
| `payment.paid`, `payment.authorized`, `payment.failed`, `payment.expired`, `payment.canceled` | De status van de betaling |
| `payment.refunded` | Betaald, en minstens één terugbetaling is bezig of klaar |
| `payment.refund_failed` | Betaald, en een terugbetaling is mislukt; er loopt geen andere |
| `payment.charged_back` | Betaald, en er is een chargeback die niet is teruggedraaid. Gaat voor `payment.refunded` |

Dezelfde gebeurtenis kan vaker komen, bijvoorbeeld bij elke deelterugbetaling. Kijk daarom naar het id en naar `refunds` en `chargebacks` in `data`, en voer een actie nooit twee keer uit. Andere id's dan `tr_…`, zoals die van de Orders API (`ord_…`), vallen weg.

**`events`** houdt de namen van Mollie aan: `payment.*`, `refund.*`, `chargeback.*`, `capture.*`, `payment-link.paid`, `payout.*` en `sales-invoice.*`. Andere soorten, zoals die van de zakelijke rekening, vallen weg.

Gebruik je beide voor dezelfde betalingen, dan krijg je twee gebeurtenissen per wijziging.

### Wat er in `data` staat

- **Wel:** id's, modus (`live` of `test`), status, methode, bedragen met valuta, tijdstippen, en bij `payments` de lijst van terugbetalingen en chargebacks. Bij `events` ook `eventId` en `occurredAt`. Een veld dat Mollie niet meestuurt, ontbreekt.
- **`reference`:** je eigen ordernummer, als dat in `metadata` staat onder `order_id`, `orderId`, `order_number`, `orderNumber` of `reference`.
- **Niet:** naam, e-mail, adres, rekening- en kaartnummer, de omschrijving, de rest van `metadata` en alle webadressen. Omschrijving en `metadata` zijn vrije tekst, dus daar kan een naam in staan. Heb je meer nodig, haal het object dan op met het id.

## Overstappen naar 4.0.0

Deze velden staan niet meer in antwoorden, ook niet voor apps:

- `webhookUrl` bij abonnementen, betaallinks en checkoutsessies (bij betalingen al sinds 3.0.0);
- `redirectUrl` en `cancelUrl` bij betalingen, betaallinks en checkoutsessies: bij WooCommerce staat daar de bestelsleutel in;
- `url` bij `list_webhooks`, `get_webhook`, `create_webhook` en `update_webhook`, en `webhookSecret` bij `create_webhook`.

In deze adressen kan een geheim of token staan, en met het webhookgeheim kan iemand berichten namaken. De velden zijn weggelaten en niet gemaskeerd, omdat een geheim ook in het pad van een adres kan staan. Je herkent een webhook aan de naam; het adres staat in het Mollie-dashboard. Instellen kan nog steeds.

## Overstappen naar 3.0.0

`list_payments` is nu een code-functie. Lees in apps de betalingen uit `data._embedded.payments` en de volgende pagina uit `data._links.next`. Naast `data` staat `meta`. Controleer bij het bijwerken of de app toegang heeft tot `list_payments`. Ook `find_payments` gebruikt deze functie.

Geef bij beide functies `testmode: true` mee voor testbetalingen. Zonder die optie verwacht de connector livebetalingen. Bij een afwijkende of ontbrekende modus weigert de connector de hele pagina. Controleer dan de tokenrechten en de omgeving in Mollie. Zie [Mollie over testmodus](https://docs.mollie.com/reference/list-payments).

## Niveaus

| Niveau | Wat |
| --- | --- |
| `read` (78) | Alles opvragen (`GET`). |
| `write` (24) | Aanmaken en wijzigen: betalingen, betaallinks, klanten, machtigingen, verkoopfacturen, captures, webhooks, profielen. |
| `admin` (25) | Verwijderen en annuleren (`DELETE`), en alles waarbij geld weggaat zonder dat de klant zelf betaalt: `create_refund`, `create_customer_payment`, `create_subscription`, `update_subscription`, `create_transfer`, `create_draft_transfer`, `create_payout`, `create_connect_balance_transfer`, `create_payment_route`, `return_unmatched_credit_transfer`, `release_authorization`. |

Let op: `create_payment` met `sequenceType: recurring` en een machtiging schrijft meteen af. Wil je dat niet op niveau `write`, zet de functie dan met een uitzondering op beheer, of uit.

## Persoonsgegevens

De connector markeert zelf waar gegevens van mensen staan. Dat is de ondergrens: de beheerder kan per installatie alleen strenger maken.

- **Lijsten geven geen persoonsgegevens.** In lijsten van betalingen, klanten, machtigingen, verkoopfacturen, betaallinks, niet-gekoppelde overboekingen, transacties en conceptoverboekingen zijn naam, e-mail, rekeningnummer (IBAN), kaarthouder en adressen weggelaten (`transform.exclude`). Dat geldt ook voor betalingen die met `embed=payment` meekomen bij captures, terugbetalingen en chargebacks, en voor het object bij een webhookgebeurtenis.
- **Opzoeken gaat één tegelijk**, met `privacy`: `get_payment`, `get_customer`, `get_mandate`, `get_sales_invoice`, `get_unmatched_credit_transfer`, `get_business_account_transaction`, `get_transfer` en `get_draft_transfer`. Alleen de velden in `sensitivity` gaan door; de AI krijgt schuilnamen, er is een plafond per dag en elke inzage staat in het inzagelog.
- **Een overzicht met namen** is er alleen voor *Apps (API)*, zoals dashboards en tools: `list_customers_with_names` (`audience: "api"`). De AI ziet die functie niet: in *AI-tools (MCP)* bestaat hij niet.
- **Schrijffuncties** houden hun eigen niveau (`write` of `admin`) en geen privacy-markering: wat ze terugsturen, heeft de aanroeper zelf meegegeven.
- `list_business_accounts` heeft de parameter `account` (in de API `iban`): dat is het IBAN van je eigen zakelijke rekening, geen persoonsgegeven.

## Functienamen

De namen volgen de operaties van Mollie, met een paar uitzonderingen zodat bestaande namen hun betekenis houden:

| Functie | Bij Mollie |
| --- | --- |
| `get_balance` | Het hoofdsaldo; op id is het `get_balance_by_id` |
| `list_refunds`, `list_chargebacks` | Alle terugbetalingen en chargebacks; per betaling `list_payment_refunds`, `list_payment_chargebacks` |
| `list_payment_captures`, `get_payment_refund`, `get_payment_chargeback` | Per betaling |
| `create_checkout_session`, `get_checkout_session` | De Checkout Sessions API |
| `list_terminal_pairing_codes` enz., `list_payment_routes` enz. | Zonder het voorvoegsel `terminals_` of `payment_` |

In lijsten laat Tailr Core per element de `_links` weg, zodat antwoorden klein blijven. De link naar de volgende pagina blijft staan.

## Code-functies

| Functie | Wat |
| --- | --- |
| `settlement_breakdown` | Splitst een uitbetaling uit in betalingen, Klarna-captures, terugbetalingen, chargebacks en kosten, en controleert of de som klopt. Rekent met exacte decimalen. |
| `list_payments` | Controleert de modus en laat persoonsgegevens, de webhook-URL en de terugkeeradressen weg. |
| `find_payments` | Zoekt de betalingen bij een ordernummer in de omschrijving (in de 1000 nieuwste betalingen). Geeft geen gegevens van de betaler. |

De code ziet het token en het webhookgeheim niet: Tailr Core voegt de login toe en controleert de handtekening. De code mag alleen `GET` op `api.mollie.com`.

## Een functie toevoegen

Mollie publiceert de API als OpenAPI-specificatie ([github.com/mollie/openapi](https://github.com/mollie/openapi)), maar die heeft geen licentie. Neem daarom alleen de **interface** over en schrijf alle tekst zelf.

1. **Feiten overnemen mag:** het pad, de methode, de namen van parameters en velden, hun type, of ze verplicht zijn, en de toegestane waarden (`enum`). Haal die uit de specificatie of de API-referentie.
2. **Teksten niet:** geen `summary`, `description` of voorbeelden uit de specificatie of de documentatie van Mollie, ook niet vertaald of licht aangepast. Lees ze hooguit om te begrijpen wat de operatie doet, en schrijf daarna vanuit wat de functie voor een gebruiker doet.
3. Schrijf de teksten zoals de andere functies:
   - `title` en `summary` in het Nederlands en Engels, voor een medewerker zonder technische kennis;
   - `description` in het Nederlands, voor de AI: wat komt terug, wanneer gebruik je deze functie en niet een andere, en wat moet de AI eerst vragen;
   - per parameter een korte eigen `description`; bij geneste objecten (`schema`) alleen de velden die de AI nodig heeft.
4. Kies het **niveau**: `read` voor `GET`, `write` voor aanmaken en wijzigen, `admin` voor verwijderen en alles waarbij geld weggaat zonder dat de klant zelf betaalt.
5. **Persoonsgegevens:** geeft de functie namen, e-mail, IBAN of adressen? Laat ze in een lijst weg met `transform.exclude`, en markeer een functie die één object opvraagt met `privacy` (zie *Persoonsgegevens* hierboven).
6. Verhoog `version` in `connector.json` en in `connectors/index.json`, en draai `tailr check connectors/mollie`: zonder waarschuwingen.

## Gerichte gegevensverstrekking en bevestiging

Individuele detailfuncties markeren de naamvelden die met `privacy.chat.allowReal` expliciet voor *AI-tools (MCP)* aangevraagd mogen worden. Gewone opvragen blijven schuilnamen geven. In Tailr Core kiest de beheerder per functie **Altijd toestaan**, **Elke keer vragen** of **Blokkeren**, en kan de toegestane velden beperken. E-mailadressen, rekeningnummers, adressen en metadata vallen buiten deze uitzondering. Lijsten en functies die alleen voor *Apps (API)* zijn, blijven afgeschermd.

Alle functies op niveau `admin` stellen met `confirmationRequired: true` bevestiging van elke concrete aanroep verplicht. Uitvoerschema's bewaken de basisvorm van de individuele privacygevoelige detailantwoorden; een onjuist antwoord wordt niet verstrekt.
