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

Inrichten is **één bevestiging in Tailr Core**. Voor `events` neem je geen adres of geheim over. Hiervoor is **Tailr Core 0.4.13 of nieuwer** nodig.

1. **Geef het token de rechten** uit de tabel hieronder. Zonder `webhooks.write` lukt aanmelden niet.
2. **Stel de bestemming in** bij *Webhooks* op de pagina van de koppeling in Tailr Core: je eigen app of automatisering.
3. **Zet webhooks aan** en bevestig. Tailr Core maakt dan zelf bij Mollie een webhook met de naam *Tailr Core* (`create_webhook`). Mollie geeft het webhookgeheim in het antwoord terug; Tailr Core bewaart het en toont het aan niemand.
4. **Alleen voor `payments`:** Tailr Core toont dit adres één keer. Geef het in je eigen app mee als `webhookUrl` bij een betaling, abonnement of betaallink. Dit gaat per betaling, dus Tailr Core kan het niet zelf aanmelden. Bij een abonnement geldt het voor elke betaling die eruit volgt. Er staat een token in: behandel het als een wachtwoord en plak het niet in een gesprek met de AI. Gebruik je alleen `events`, dan heb je dit adres niet nodig.

| Recht van het token | Waarvoor |
| --- | --- |
| `webhooks.write` | Aan- en afmelden. Ook nodig als je alleen `payments` gebruikt: Tailr Core zet beide webhooks tegelijk aan |
| `payments.read`, `payment-links.read`, `payouts.read`, `invoices.read` | De gebeurtenissen van `events`; Mollie noemt per soort een recht |
| `payments.read`, `refunds.read` | De stand ophalen bij `payments` |

**Adres vervangen.** Tailr Core maakt eerst een nieuwe webhook met een nieuw geheim en verwijdert daarna de oude, op id. Het nieuwe adres voor `payments` zet je daarna zelf in je app.

**Uitzetten.** Tailr Core verwijdert de webhook bij Mollie.

**Had je al een webhook die je zelf maakte?** Die kent Tailr Core niet. Hij blijft werken zolang het adres en het geheim gelijk blijven. Vervang je het adres, verwijder de oude webhook dan één keer zelf in het Mollie-dashboard.

**Lukt het aanmelden niet?** Dan verandert er niets: webhooks blijven uit, of het oude adres blijft gelden. Tailr Core toont de reden.

- **Geen toegang:** het token mist een recht. Maak een nieuw token met de rechten hierboven.
- **Te veel webhooks:** Mollie staat per organisatie hooguit 3 actieve webhooks toe, en 2 in testmodus. Bij het vervangen zijn er even twee van Tailr Core, dus er moet één plek vrij zijn.
- **Een soort gebeurtenis geweigerd:** Mollie noemt `refund.*`, `chargeback.*` en `capture.*` bèta en geeft daar toegang toe op verzoek. Vraag die aan bij de support van Mollie. Of Mollie het aanmelden zonder die toegang weigert, staat niet in de documentatie.

**Uitwijk: met de hand.** Alleen op een Tailr Core ouder dan 0.3.0. Die negeert het automatische aanmelden en toont beide adressen. Vul eerst een lange willekeurige waarde in als webhookgeheim, zet webhooks aan, maak in het Mollie-dashboard bij *Developers → Webhooks* een webhook met het adres van `events` en zet daarna het geheim van Mollie in Tailr Core.

**Geheim vernieuwen.** Dat doe je door het adres te vervangen. Kies je toch *Roll secret* in het Mollie-dashboard, vul het nieuwe geheim dan zelf in bij de instellingen van de koppeling. Tot dan weigert Tailr Core de berichten.

### Controleren of het werkt

- **`payments`:** maak een betaling met het adres als `webhookUrl` en rond die af. In de lijst met gebeurtenissen bij de koppeling staat daarna `payment.paid`. Wil je dat zonder echt geld doen, gebruik dan een aparte koppeling met een test-token: een testbetaling valt weg bij een koppeling met een live-token, en andersom.
- **`events`:** stuur een testbericht vanuit Mollie of met `test_webhook`. Mollie beschrijft de vorm daarvan niet; het kan in Tailr Core als *Genegeerd* (*Ignored*) staan. Dat is goed: het bericht is aangekomen en de handtekening klopt.
- **Staat er niets?** Kijk dan in de foutenlog van Tailr Core. `signature_invalid` betekent dat het geheim anders is dan bij Mollie: vervang dan het adres in Tailr Core. Mollie probeert het tien keer in 26 uur opnieuw.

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

## Overstappen naar 4.6.0

- **`create_checkout_session`:** `shipping.callbackUrl` is nu ook als geheim gemarkeerd, net als `payment`. Aan de invoer en het antwoord verandert niets.
- Tailr Core 0.4.14 of nieuwer is nodig. Op een oudere versie blijft een bestaande koppeling de versie gebruiken die zij heeft.

## Overstappen naar 4.5.0

- **`create_webhook` is nu een code-functie** en neemt alleen het adres aan dat Tailr Core op dat moment aanmeldt. Een app of beheerder die de functie zelf aanroept, krijgt `invalid_input`. Een webhook naar een ander adres maak je in het Mollie-dashboard.
- **`testmode` en `idempotency_key`** zijn bij `create_webhook` vervallen.
- **`update_webhook` neemt geen `url` meer aan.** Naam en gebeurtenissen wijzigen kan nog wel. Het adres vervang je in Tailr Core (zie *Inrichten*), of in het Mollie-dashboard als de webhook niet van Tailr Core is.
- Webhooks die al aanstaan, blijven werken. Tailr Core 0.4.13 of nieuwer is nodig.

## Overstappen naar 4.4.0

- **Een lijst van gebeurtenissen** (`eventTypes`) wordt weer geaccepteerd bij `create_webhook` en `update_webhook`. Tailr Core 0.4.8 en nieuwer weigerde die bij eerdere versies van deze connector, waardoor webhooks aanzetten of het adres vervangen mislukte.
- **`create_payment` en `create_capture`** vragen bevestiging als de AI ze aanroept. Een app met een eigen sleutel heeft per functie een uitdrukkelijk *Toestaan* nodig; alleen een niveau is niet genoeg. Regel dat vóór het bijwerken.
- **`metadata` staat niet meer in lijsten** van betalingen per uitbetaling, betaallink, klant of abonnement, van abonnementen, van verkoopfacturen en van saldo-overboekingen. Ook niet in het antwoord van `update_payment`, `cancel_payment`, `update_subscription`, `cancel_subscription` en `update_sales_invoice`, en niet bij `get_webhook_event`. Een app leest het per stuk met `get_payment`, `get_subscription`, `get_sales_invoice`, `get_transfer` of `get_connect_balance_transfer`.
- **`list_payments` houdt het ordernummer.** Van `metadata` blijven alleen de velden `bestelling`, `order`, `order_id`, `orderId`, `order_number`, `orderNumber` en `reference` over, als er een nummer of een korte code met een cijfer in staat. De andere velden lees je met `get_payment`.
- **Omschrijvingen van overboekingen en banktransacties** staan niet meer in `list_unmatched_credit_transfers` (alleen `remittanceInformation.unstructured`), `list_business_account_transactions`, `list_draft_transfers`, `list_connect_balance_transfers`, `cancel_draft_transfer` en `get_webhook_event`. Per stuk krijgt een app ze gewoon en de AI een schuilnaam.
- **`get_webhook_event`** geeft van geen enkel object de omschrijving nog, ook niet van een betaling, en laat een ingesloten betaling (`_embedded.payment`) weg. Vraag het object of de betaling op met het id.
- **`list_sales_invoices` is nu een code-functie** en geeft een vaste set velden: nummer, status, bedragen, data en id's. Lees in apps de facturen uit `data._embedded.invoices`; naast `data` staat `meta`. Regels, betaalgegevens, korting en `metadata` staan bij `get_sales_invoice`.
- **`list_clients`** geeft geen e-mail, adres, KvK- en btw-nummer meer. `get_client` geeft ze aan een app, en aan de AI als schuilnaam.
- **`get_organization`** geeft e-mail, adres, KvK- en btw-nummer aan een app, en aan de AI als schuilnaam.
- **`details.remainderDetails`** (de rest van een betaling die deels met een cadeaukaart of voucher is betaald) staat niet meer in lijsten van betalingen, in een betaling die met `embed=payment` meekomt en in `get_webhook_event`. Vraag het per stuk op met `get_payment`.
- **`get_client`, `get_organization`, `get_subscription` en `get_connect_balance_transfer`** hebben een privacy-markering: de AI kan per functie hooguit 500 verschillende objecten per gebruiker per dag opvragen. Voor een app geldt dat maximum niet; elke inzage staat wel in het inzagelog.
- **Niet meer in het Log:** `voucherPin`, en de invoer van `create_checkout_session` (alleen de namen van de velden). Het antwoord van die functie is gelijk gebleven. Elke aanroep staat in het inzagelog.

## Overstappen naar 4.3.0

- **`create_checkout_session` is alleen voor apps (API).** Het antwoord bevat `clientAccessToken`, waarmee de browser van de klant de sessie start. `get_checkout_session` geeft dat token niet meer: bewaar het bij het aanmaken. `shipping.callbackUrl` staat in geen van beide antwoorden.
- **`metadata` staat niet meer in lijsten** van terugbetalingen, captures en chargebacks, ook niet bij een betaling die met `embed=payment` meekomt. Een app leest het per stuk met `get_payment_refund`, `get_capture`, `get_payment_chargeback`, `get_checkout_session` of `get_payment`. De AI krijgt daar, en bij `get_sales_invoice`, een schuilnaam in plaats van `metadata`, en kan per functie hooguit 500 verschillende objecten per gebruiker per dag opvragen (`get_sales_invoice`: 100). Voor een app gelden de keuze van velden, de schuilnamen en dat maximum niet; elke inzage staat wel in het inzagelog.
- **Koppelcodes van terminals** (`list_terminal_pairing_codes`, `get_terminal_pairing_code`, `request_terminal_pairing_code`) staan op niveau `admin` en vragen bevestiging. Een app met een eigen sleutel kan ze daardoor niet meer aanroepen.
- **`update_customer`, `enable_method` en `enable_method_issuer`** vragen bevestiging als de AI ze aanroept. Een app met een eigen sleutel heeft per functie een uitdrukkelijk *Toestaan* nodig.
- **Niet meer in het antwoord:** `billingAddress` en `shippingAddress` bij `create_payment_link` en `update_payment_link`; naam, rekeningnummer en links bij `cancel_draft_transfer`; de links naar de pdf en de betaalpagina bij `create_sales_invoice` en `update_sales_invoice`. Een app leest die twee links met `get_sales_invoice`.

## Overstappen naar 4.1.0

- **Tailr Core 0.3.0 is nodig** voor het automatisch aanmelden en om het webhookgeheim af te schermen. Een oudere versie installeert deze versie wel, maar negeert de nieuwe velden. Het gevolg: het antwoord van `create_webhook` bevat `webhookSecret` dan leesbaar voor een app of beheerder die de functie zelf aanroept, en het adres staat in het Log. Het geheim komt niet in het Log en de AI krijgt het niet. Werk dus eerst Tailr Core bij.
- **`create_webhook` en `update_webhook` zijn alleen voor apps (API), op niveau `admin` en met bevestiging.** De AI ziet ze niet. Een webhook stuurt berichten naar een adres; Tailr Core maakt hem zelf als je webhooks aanzet.
- **Niet meer in het Log:** `webhookUrl`, het adres van een webhook (`url`) en betaaltokens (`cardToken`, `applePayPaymentToken`, `googlePayPaymentToken`) bij functies die schrijven.
- Webhooks die al aanstaan, blijven werken. Zie *Inrichten*.

## Overstappen naar 4.0.0

Deze velden staan niet meer in antwoorden, ook niet voor apps:

- `webhookUrl` bij abonnementen, betaallinks en checkoutsessies (bij betalingen al sinds 3.0.0);
- `redirectUrl` en `cancelUrl` bij betalingen, betaallinks en checkoutsessies: bij WooCommerce staat daar de bestelsleutel in;
- `url` bij `list_webhooks`, `get_webhook`, `create_webhook` en `update_webhook`, en `webhookSecret` bij `create_webhook` (sinds 4.1.0 haalt Tailr Core dat zelf uit het antwoord).

In deze adressen kan een geheim of token staan, en met het webhookgeheim kan iemand berichten namaken. De velden zijn weggelaten en niet gemaskeerd, omdat een geheim ook in het pad van een adres kan staan. Je herkent een webhook aan de naam; het adres staat in het Mollie-dashboard. Instellen kan nog steeds.

## Overstappen naar 3.0.0

`list_payments` is nu een code-functie. Lees in apps de betalingen uit `data._embedded.payments` en de volgende pagina uit `data._links.next`. Naast `data` staat `meta`. Controleer bij het bijwerken of de app toegang heeft tot `list_payments`. Ook `find_payments` gebruikt deze functie.

Geef bij beide functies `testmode: true` mee voor testbetalingen. Zonder die optie verwacht de connector livebetalingen. Bij een afwijkende of ontbrekende modus weigert de connector de hele pagina. Controleer dan de tokenrechten en de omgeving in Mollie. Zie [Mollie over testmodus](https://docs.mollie.com/reference/list-payments).

## Niveaus

| Niveau | Wat |
| --- | --- |
| `read` (78) | Alles opvragen (`GET`). |
| `write` (21) | Aanmaken en wijzigen: betalingen, betaallinks, klanten, machtigingen, verkoopfacturen, captures, profielen. De meeste vragen bevestiging als de AI ze aanroept. |
| `admin` (30) | Verwijderen en annuleren (`DELETE`), en alles waarbij geld weggaat zonder dat de klant zelf betaalt: `create_refund`, `create_customer_payment`, `create_subscription`, `update_subscription`, `create_transfer`, `create_draft_transfer`, `create_payout`, `create_connect_balance_transfer`, `create_payment_route`, `return_unmatched_credit_transfer`, `release_authorization`. Ook webhooks maken en wijzigen, en koppelcodes van terminals. |

Let op: `create_payment` met `sequenceType: recurring` en een machtiging schrijft meteen af. Voor de AI vraagt de functie altijd bevestiging. Wil je dat ook voor apps, of wil je de functie niet op niveau `write`, stel dat dan per functie in.

## Persoonsgegevens

De connector markeert zelf waar gegevens van mensen staan. Dat is de ondergrens: de beheerder kan per installatie alleen strenger maken.

- **Lijsten geven geen persoonsgegevens.** In lijsten van betalingen, klanten, machtigingen, verkoopfacturen, betaallinks, niet-gekoppelde overboekingen, transacties en conceptoverboekingen zijn naam, e-mail, rekeningnummer (IBAN), kaarthouder en adressen weggelaten (`transform.exclude`). Dat geldt ook voor betalingen die met `embed=payment` meekomen bij captures, terugbetalingen en chargebacks, en voor het object bij een webhookgebeurtenis. Ook vrije tekst ontbreekt daar: `metadata` (bij `list_payments` blijft het ordernummer over) en de omschrijving van overboekingen en banktransacties.
- **Opzoeken gaat één tegelijk**, met `privacy`: `get_payment`, `get_customer`, `get_mandate`, `get_sales_invoice`, `get_unmatched_credit_transfer`, `get_business_account_transaction`, `get_transfer`, `get_draft_transfer`, `get_payment_refund`, `get_capture`, `get_payment_chargeback`, `get_checkout_session`, `get_subscription`, `get_connect_balance_transfer`, `get_client` en `get_organization`. Bij de meeste van de laatste acht gaat het om vrije tekst zoals `metadata`, bij `get_client` en `get_organization` om contactgegevens. De AI krijgt alleen de velden in `sensitivity`, met schuilnamen en een plafond per dag. Een app krijgt het hele antwoord. Elke inzage staat in het inzagelog.
- **Een overzicht met namen** is er alleen voor *Apps (API)*, zoals dashboards en tools: `list_customers_with_names` (`audience: "api"`). De AI ziet die functie niet: in *AI-tools (MCP)* bestaat hij niet.
- **Schrijffuncties** houden hun eigen niveau (`write` of `admin`) en geen privacy-markering, behalve `create_checkout_session` (alleen voor apps; het verplichte `amount` is daar het zoekveld): wijzigen en annuleren geeft geen naam, e-mail, rekeningnummer, kaarthouder of adres terug dat al bij Mollie stond. Maakt een functie iets nieuws, dan kan er in staan wat de aanroeper zelf meegaf.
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
| `list_payments` | Controleert de modus en laat persoonsgegevens, de webhook-URL en de terugkeeradressen weg. Van `metadata` blijft het ordernummer over. |
| `list_sales_invoices` | Geeft per verkoopfactuur alleen een vaste set velden. |
| `find_payments` | Zoekt de betalingen bij een ordernummer in de omschrijving (in de 1000 nieuwste betalingen). Geeft geen gegevens van de betaler. |
| `create_webhook` | Maakt de webhook voor `events`, alleen op het adres dat Tailr Core aanmeldt. Tailr Core roept hem zelf aan als je webhooks aanzet. |

De code ziet het token niet: Tailr Core voegt de login toe en controleert de handtekening van een melding. Alleen `create_webhook` krijgt het webhookgeheim te zien, in het antwoord van Mollie; Tailr Core haalt het eruit en maakt het onleesbaar voor wie de functie aanroept. De code mag alleen `GET` op `api.mollie.com`, en `create_webhook` alleen `POST /webhooks`.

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

Individuele detailfuncties markeren de naamvelden die met `privacy.chat.allowReal` expliciet voor *AI-tools (MCP)* aangevraagd mogen worden. Gewone opvragen blijven schuilnamen geven. In Tailr Core kiest de beheerder per functie **Altijd toestaan**, **Elke keer vragen** of **Blokkeren**, en kan de toegestane velden beperken. E-mailadressen, rekeningnummers, adressen, omschrijvingen van overboekingen en metadata vallen buiten deze uitzondering. Lijsten en functies die alleen voor *Apps (API)* zijn, blijven afgeschermd.

Alle functies op niveau `admin` stellen met `confirmationRequired: true` bevestiging van elke concrete aanroep verplicht. Uitvoerschema's bewaken de basisvorm van de individuele privacygevoelige detailantwoorden; een onjuist antwoord wordt niet verstrekt.
