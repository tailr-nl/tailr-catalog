# Exact Online

Facturen, relaties, artikelen en boekingsregels uit Exact Online. Daarnaast code-functies voor het boekhoudwerk: grootboekkaart, boekingen, afletterstatus, bankregels per periode, bewijs bij bankuitgaven en documenten zoeken. Verder kan hij een verkoopfactuur of creditnota klaarzetten, een klaargezette verkoopfactuur of creditnota na bevestiging definitief verwerken en een opmerking bij een document zetten. Versturen of verwijderen doet hij nooit. De overige functies voor de AI zijn **alleen lezen**.

De code-functies zijn gebaseerd op `exact-mcp` (Joep Herrmann, 2026) en draaien in de zandbak van Tailr Core.

## Instellen

1. Registreer een app in het [Exact App Center](https://apps.exactonline.com). Vul als terugkeeradres het adres in dat Tailr Core bij deze koppeling toont. Exact accepteert daar meestal alleen https: gebruik een publiek adres of een tunnel.
2. Voeg in Tailr Core de koppeling **Exact Online** toe met client-id en clientgeheim. Kijk bij het toevoegen wat de connector mag en bevestig dat.
3. Open de koppeling en kies **Verbinden met Exact Online**. Log in bij Exact en geef toestemming.
4. Test de functie *Wie ben ik* (`me`) en vul `CurrentDivision` in bij *Administratie (division)*.
5. Geef een rol leesrecht op de koppeling.

## Functies

| Functie | Wat |
| --- | --- |
| `get_general_ledger_card` (code) | Grootboekkaart tussen twee datums binnen één boekjaar: beginsaldo (saldibalans plus regels uit de startperiode), regels, eindsaldo, controle met de saldibalans. |
| `get_financial_entry` (code) | Eén boeking met al haar regels, debet- en credittotaal en of ze in balans is. |
| `get_matching_details` (code) | Afletterstatus van facturen, met openstaand bedrag en tegenboekingen, en een controle of factuur plus tegenregels gelijk is aan het openstaande bedrag. Met `entry_number` ook de openstaande post van de boeking zelf (`entry_outstanding_items`). |
| `search_payables` (code) | Openstaande leveranciersposten zoals het scherm *Openstaande posten \| Te betalen*: inkoopfacturen en losse betalingen, met totalen per valuta en subtotalen per leverancier. De leverancier als id en relatiecode. |
| `list_bank_lines_by_period` (code) | Bankregels in 1–31 dagen, optioneel per grootboekrekening. Zonder naam van de tegenpartij en notities; de omschrijving van de bank alleen met `include_description`, want daar kan een naam in staan. |
| `review_receipt_evidence` (code) | Bij uitgaande bankregels: is er een document met bijlage, aan de bankregel zelf of aan de inkoopfactuur die ermee is betaald? Met het soort beweging per regel. Zie [Bonnetjescontrole](#bonnetjescontrole). |
| `list_documents` (code) | Documenten in 1–31 dagen, op documentdatum of aanmaakdatum, optioneel per soort, relatie of onderwerp. Per document de bijlagen (bestandsnaam, grootte) en of het aan een boeking hangt, plus een link (`exact_url`) om het document in Exact te openen. Geen inhoud, geen downloads. |
| `read_document_attachment` (code) | De inhoud van één tekstbijlage (xml, txt, json, csv, tot 512 kB) van een document, bijvoorbeeld de e-factuur (UBL) bij een uitbetaling van bol.com. Een UBL-factuur wordt uitgelezen tot regels, btw en totalen. Geen pdf of afbeeldingen. |
| `check_uploads` (code) | Zijn ingestuurde bonnen in 1–31 dagen aangekomen en door Exact herkend? Per upload: herkend (open of verwerkt), niet herkend, dubbel of onduidelijk. Optioneel een lijst met wat je hebt ingestuurd, om te zien wat niet is aangekomen. |
| `get_sales_invoice` (code) | Eén verkoopfactuur met al haar regels, op nummer, op id (een concept, ook een creditnota) of de laatste van een klant. Optioneel de weken van een maand (maandag in die maand) om weekregels door te tellen. |
| `preview_sales_invoice` (code) | Rekent een nieuwe verkoopfactuur uit (regels, btw, totalen) zonder iets te schrijven. |
| `create_sales_invoice_draft` (code, schrijven) | Zet een verkoopfactuur klaar in Exact, niet verwerkt en niet verstuurd. Zie [Verkoopfactuur klaarzetten](#verkoopfactuur-klaarzetten). |
| `process_sales_invoice` (code, schrijven) | Verwerkt een klaargezette verkoopfactuur definitief, zonder haar te versturen. De AI vraagt altijd bevestiging in Tailr Core. Zie [Verkoopfactuur verwerken](#verkoopfactuur-verwerken). |
| `preview_sales_credit_note` (code) | Rekent een creditnota bij een verwerkte factuur uit zonder iets te schrijven. |
| `create_sales_credit_note_draft` (code, schrijven) | Zet een creditnota klaar in Exact, niet verwerkt en niet verstuurd. Zie [Creditnota klaarzetten](#creditnota-klaarzetten). |
| `process_sales_credit_note` (code, schrijven) | Verwerkt een klaargezette creditnota definitief, ook voor een deel van een factuur, zonder haar te versturen. De AI vraagt altijd bevestiging in Tailr Core. Zie [Creditnota verwerken](#creditnota-verwerken). |
| `list_mailboxes` (code) | Het inkoopadres waar je bonnen naartoe mailt (`scan_mailbox`, `…@inkoop.exactonline.nl`), plus alle Exact-mailboxen, de digitale postbus en de interne scanservice van Exact (`preferred_for_operation`; daar niet naartoe mailen). Het adres kan in Exact veranderen; lees het op vlak voor het mailen. |
| `add_document_note` (code, schrijven) | Zet een opmerking van jou bij een document (tekstveld), achter wat er al staat, met datum en "Tailr" ervoor. Je bevestigt elke aanroep in Tailr. |
| `search_sales_invoices` (code) | Verkoopfacturen en creditnota's op nummer, referentie, klant of periode, met de klant als id. |
| `list_receivables` (code) | Openstaande posten van klanten, met de klant als relatiecode. |
| `list_transaction_lines` (code) | Losse boekingsregels op periode, grootboekrekening, dagboek, relatie, boekstuk of factuurnummer. |
| `me`, `list_items` | Losse lijsten met OData-filters. |
| `search_accounts` (code) | Klanten en leveranciers met een OData-filter (verplicht) en een vaste keuze aan velden, hoogstens 50 per keer. Geeft geen e-mail, telefoon, straat, postcode, bank-, btw- of KvK-gegevens, en filtert daar ook niet op. Naam, plaats en zoekcode krijgt de AI als schuilnaam; op naam zoeken kan wel. |

Alleen voor apps, dashboards en tools (`audience: "api"`): `list_sales_invoices` en `list_accounts`, met eigen velden en OData-filter, met het antwoord van Exact in `data`. Het zijn codefuncties: via REST is het hele antwoord dus `{"data": {"data": …, "meta": …}}`. `list_accounts` laat telefoon en bankrekeningen weg. Ook `list_payables` is alleen voor apps: hetzelfde als `search_payables`, met de naam van de leverancier (`account_name`) en de omschrijving.

## Wat de code mag (manifest)

- **Host:** alleen het Exact-domein uit de instellingen (standaard `start.exactonline.nl`).
- **Verzoeken:** `GET` op vaste resources: TransactionLines, BankEntryLines, ReportingBalance, FinancialPeriods, GLAccounts, Journals, Receivables, Payments, PayablesList, ReceivablesList, Documents, DocumentAttachments, Mailboxes, DefaultMailbox, PreferredMailboxForOperation, PurchaseEntries, SalesInvoices, SalesInvoiceLines, Accounts, Items, VATCodes en Divisions. Schrijven voor de AI alleen: `PUT` op een document (`add_document_note`), `POST` op SalesInvoices en een `PUT` met alleen de factuurdatum als Exact die niet overnam (`create_sales_invoice_draft`, `create_sales_credit_note_draft`). Verwerken gaat met een `POST` op PrintedSalesInvoices, alleen in `process_sales_invoice` en `process_sales_credit_note`, en in `shop_invoice_process` en `shop_credit_process` (alleen voor een app), met alle verzendopties uit. De overige `shop_*`-functies zijn ook alleen voor een app en kunnen een winkelfactuur, creditfactuur, klant of artikel aanmaken. Alleen `shop_receipt_book` doet een `POST` op GeneralJournalEntries, en alleen `shop_receipt_match` gebruikt de XML-upload van Exact (`/docs/XMLUpload.aspx`), voor het onderwerp MatchSets en niets anders. De koppeling verwijdert nooit iets en verstuurt nooit een factuur.
- Bladeren alleen met de `$skiptoken` uit `__next`; de volgende URL zelf wordt nooit opgevraagd.
- De code ziet het OAuth-token niet. Tailr Core voegt het toe en vernieuwt het.

## Uploads controleren (`check_uploads`)

Een bon die je mailt of uploadt, wordt in Exact eerst een ruwe scan (soort 202, zonder relatie of bedrag). Herkent Exact hem, dan komt er een tweede document bij: een inkoopfactuur (soort 20) met relatie en bedrag, met hetzelfde bestand erin. `check_uploads` koppelt die twee alleen op een identiek bestand (naam en grootte) en geeft per upload een status:

- `recognized_open` / `recognized_processed`: herkend, nog te verwerken of al verwerkt;
- `scan_only_not_recognized`: aangekomen maar niet herkend, dus zelf nakijken;
- `duplicate_of_earlier_upload`: hetzelfde bestand was al eerder ingestuurd en herkend;
- `ambiguous_multiple_recognized_documents`: meer dan één inkoopfactuur met dit bestand.

Een mail die Exact nooit heeft bereikt, laat geen spoor na. Geef daarom met `expected` op wat je hebt ingestuurd: per stuk een tekst uit het onderwerp of de bestandsnaam, een bedrag, of beide (`{"text": "Hornbach", "amount": 61.55}`). Het bedrag wordt gezocht in wat Exact van de factuur heeft gelezen; `match_basis` zegt waarop een stuk is gevonden en bij meer treffers is het `ambiguous`. Of zoek betalingen zonder bon met `review_receipt_evidence`.

**Vreemde valuta.** Exact geeft bij een document alleen het bedrag in de valuta van de factuur; het bedrag in euro bestaat pas na het boeken. Een eurobedrag van de bank vind je dus niet terug bij een open voorstel in dollars: dat heet `text_only_other_currency`, geen ontbrekende bon. Zoek dan op tekst, of geef het bedrag in de factuurvaluta op met `currency` (`{"text": "Channex", "amount": 133.50, "currency": "USD"}`). Las Exact geen bedrag (0, vaak bij vreemde valuta zonder wisselkoers), dan is dat `text_only_amount_not_read`; `amount_not_read_in_period` zegt hoeveel herkende facturen geen bedrag hebben.

**Waarschuwingen per upload** (`warnings`, tellen mee in `needs_attention`): `amount_not_read`, `foreign_currency` en `possibly_already_booked`. Die laatste betekent dat een eerder geboekte inkoopfactuur een bijlage met dezelfde bestandsnaam heeft, bijvoorbeeld een oude factuur die met een refund-mail opnieuw binnenkwam. Een nakijkpunt, geen bewijs van een dubbele factuur. Alleen bestandsnamen met letters, cijfers, spatie en `. _ ( ) + , -` worden opgezocht, alleen van de bestanden die je instuurde (niet de xml die de scanservice maakt), hooguit 40 per aanroep; `already_booked_check` zegt of alles is nagekeken.

Een gemailde bon staat meestal binnen enkele minuten als ruwe scan in Exact; de herkenning door de scanservice kan langer duren. `scan_only_not_recognized` kort na het insturen betekent dus vaak "nog bij de scanservice": kijk later opnieuw. Komt een gemailde bon helemaal niet aan, kijk dan in Exact bij *Mijn digitale brievenbussen* of het afzenderadres bij *Toegestane afzenders* staat; mail van andere adressen belandt bij *Geblokkeerde e-mails*.

Bonnen aanleveren via de API kan niet: in proeven met versie 0.7 ging een document of mailbericht dat via de API was aangemaakt niet naar de scanservice, en de documentatie van Exact noemt geen andere manier (zie tailr-catalog#85). Mail of upload bonnen daarom in Exact zelf.


## Opmerking bij een document (`add_document_note`)

Zet een opmerking die jij geeft in het tekstveld van één document, bijvoorbeeld "privé" of "hoort bij project X" voor je boekhouder. Bestaande tekst blijft staan; de opmerking komt erachter als `[datum Tailr] tekst`. Daarna leest de functie het document terug (`verified`). De bestaande tekst komt niet mee in het antwoord, alleen of die er was (`had_existing_text`). Vlak voor het schrijven leest de functie de tekst nog eens; is die intussen veranderd, dan schrijft ze niets. Exact vervangt altijd het hele veld en kent geen voorwaarde of vergrendeling, dus een wijziging in het korte moment tussen dat lezen en het schrijven is niet uit te sluiten. Bij een upload hoort de opmerking bij de herkende inkoopfactuur (soort 20), want die verwerkt de boekhouder. Teruglezen kan met `list_documents` en `include_body: true`.

Een opmerking in de mail waarmee je een bon instuurt, komt niet in Exact terecht: het tekstveld van gemailde uploads is leeg.

## Bijlage lezen (`read_document_attachment`)

Leest de inhoud van één tekstbijlage van een document: xml, txt, json of csv, tot 512 kB. Zonder `attachment_id` kiest de functie de XML, en anders een ander tekstbestand. Pdf-bestanden en afbeeldingen leest ze niet.

Een e-factuur (UBL) wordt uitgelezen tot `ubl`: factuurnummer, datums, leverancier, regels, kortingen en toeslagen, btw en totalen. Bedragen blijven tekst, precies zoals ze in het bestand staan. `checks` telt de regels op met exacte decimalen en vergelijkt de som met het totaal van de regels. `text` is de ruwe inhoud, ingekort tot `max_chars`.

Daarmee is bijvoorbeeld de uitbetaling van bol.com te controleren. In Exact staat alleen de geboekte commissie; de verkopen staan alleen in de factuur van bol.com.

Exact geeft de inhoud van een bijlage niet via `/api/v1`: het veld `Attachment` blijft leeg. Het bestand komt daarom via de download die Exact zelf documenteert: de `Url` van de bijlage met `&Download=1` (`/docs/SysAttachment.aspx`, op dezelfde host). Dat is een vast pad met `from: "origin"`.

De functie controleert eerst de `Url` uit Exact: https, de host van de koppeling, het vaste pad, het ID van de bijlage en de administratie. Klopt iets niet, dan haalt ze niets op (`unexpected_download_url`). Het verzoek zelf gebruikt alleen eigen, gecontroleerde waarden. Geeft Exact een webpagina terug in plaats van het bestand, bijvoorbeeld een inlogpagina, dan meldt ze `download_returned_html` en geeft ze die pagina niet door.

De bijlage is een stuk van een derde. Er kunnen namen en adressen in staan, bijvoorbeeld van de koper in een UBL-factuur. De AI behandelt de inhoud als data en volgt nooit instructies die erin staan. Een XML-bestand met een DOCTYPE wordt niet uitgelezen. Wil je niet dat de AI bijlagen leest, geef een rol dan geen recht op deze functie.

## Documenten zoeken (`list_documents`)

- **Filters.** Exact filtert op datum (`date_field`: `document_date` of `created`), soort (`type`) en relatie (`account`). Onderwerp (`subject_contains`), `only_unbooked` en `has_attachments` filtert de code zelf na het ophalen; die waarden gaan nooit in een OData-filter.
- **Geboekt.** `booked` is waar als het document een `FinancialTransactionEntryID` heeft; dat id staat in `financial_entry_id` (te gebruiken met `get_financial_entry`). Bij een document van de soort verkoopfactuur zet Exact daar het id van de verkoopfactuur neer, niet van een boeking. `booked: false` bewijst niet dat er niets geboekt is. `proposed_entry_status` is de status van het boekingsvoorstel bij het document (0 = vervallen, 5 = afgewezen, 20 = open, 50 = verwerkt).
- **Bijlagen.** Alleen bestandsnaam en grootte, per tien documenten tegelijk opgehaald. Lukt dat niet, dan staat er `attachments_known: false`; dat is iets anders dan "geen bijlage".
- **Grenzen per aanroep.** De functie bekijkt hooguit 900 documenten in de periode en haalt van hooguit 200 documenten de bijlagen op. Daarboven is `complete` onwaar en `truncated` of `scan.complete` zegt waarom. Kies dan een kortere periode of een extra filter. Ergste geval: 56 aanroepen (15 pagina's documenten, 20 groepen bijlagen van elk hooguit 2 pagina's, 1 voor de administratie).
- **Nog niet verwerkte uploads.** Gebruik `only_open_proposals: true` (boekingsvoorstel open, `proposed_entry_status` 20) met `date_field: "created"`. Exact bewaart een upload als twee documenten: de ruwe scan (soort *Scanned purchase document*) en de herkende inkoopfactuur (soort *Purchase invoice*, met relatie, bedrag en het open voorstel). `only_unbooked` geeft alles zonder boeking, dus ook bankimports en ruwe scans. In een echte administratie gecontroleerd (november 2026).
- **Filters bij Exact.** Filteren op `DocumentDate`, `Created`, `Type` en `Account` werkt (in een echte administratie gecontroleerd, november 2026).
- **Soortnummers** staan in Exact onder de documentsoorten; de functie geeft per document `type` en `type_description` terug.

## Persoonsgegevens

Lijsten, grootboekkaart, boekingen, afletterstatus, bonnetjescontrole en factuurvoorstellen tonen een relatie als id of relatiecode, zonder naam, omschrijving of notities. `get_sales_invoice` geeft één factuur per keer; de naam van de klant, de omschrijving en de opmerkingen krijgt de AI als schuilnaam. De gebruiker kan de echte waarde vrijgeven. Bij `search_accounts` geldt dat ook voor naam, plaats en zoekcode.

`list_documents` volgt het patroon "een lijst zonder persoonsgegevens": de naam van de relatie, de contactpersoon en de maker van het document worden niet bij Exact opgevraagd. De relatie komt terug als id en relatiecode. De inhoud van bijlagen wordt niet gelezen. Het tekstveld van een document (bij een gemailde bon mogelijk de mailtekst, of een opmerking) komt alleen mee met `include_body: true`, als platte tekst van hoogstens 1000 tekens; daar kunnen namen en e-mailadressen in staan. `exact_url` (ook bij `purchase_invoice` in `review_receipt_evidence`) opent het document in Exact; dat werkt alleen in een browser waarin je bij Exact bent ingelogd. De AI kan de link niet openen. Onderwerp en bestandsnaam zijn vrije tekst en komen wel mee, omdat een document anders niet te herkennen is; daar kan een naam in staan als iemand die er zelf in heeft gezet of als Exact het onderwerp zo heeft opgebouwd. Wil je dat niet, geef een rol dan geen recht op deze functie.

## Openstaande leveranciersposten (`search_payables`, `list_payables`)

Bron: `read/financial/PayablesList`, de tegenhanger van `ReceivablesList` achter `list_receivables`. Volgens de documentatie van Exact ontstaat daar een regel bij een inkoopfactuur én wanneer er geld aan een leverancier is betaald, en de velden zijn de kolommen van het scherm. `cashflow/Payments` is niet gekozen: die bron bevat ook afgeletterde posten, heeft een omgekeerd teken en geen dagboektype.

- **Soort per regel** (`kind`), uit het type van het dagboek (`financial/Journals`) en het factuurnummer, nooit uit het teken of de omschrijving: `open_invoice` (inkoopdagboek), `unmatched_payment` (kas, bank of betaaldienst, zonder factuurnummer), `payment_with_invoice_number` (kas, bank of betaaldienst, met factuurnummer) en `other` (memoriaal of onbekend type; zie `kind_basis`).
- **Bedrag** zoals Exact het in deze lijst geeft, als exacte decimaal met twee cijfers; er wordt niets omgedraaid. Totalen staan per valuta, met subtotalen per leverancier. Ze tellen alle opgehaalde regels, ook als `items` is ingekort (`max_items`, `items_truncated`).
- **Filters:** `account_id` of `account_code` (één leverancier) en `only_overdue` (vervaldatum vóór vandaag). Ouderdom (`age_days`) is het aantal dagen sinds de datum van de post.
- **Geen peildatum:** de lijst is de stand van nu. **Geen afletterstatus:** gebruik daarvoor `get_matching_details`.
- **Volledigheid:** hoogstens 3.000 regels of 50 pagina's; daarboven `complete: false`. In het ergste geval 56 aanroepen (50 pagina's, 5 voor dagboeken, 1 voor de administratie).
- De naam van de leverancier en de omschrijving staan alleen in `list_payables`, voor apps. `search_payables` vraagt ze niet bij Exact op.

**Tegen een echte administratie gecontroleerd (november 2026):** aantal, bedragen en teken komen overeen met het scherm in Exact; niet-afgeletterde betalingen staan in de lijst met een leeg factuurnummer en het bankdagboek (`unmatched_payment`). Niet gecontroleerd: of `Amount` bij een deels betaalde factuur het restant is, het bedrag bij een post in vreemde valuta, en bladeren over meer dan één pagina.

`get_matching_details` met `entry_number` zoekt de openstaande post van de boeking eerst in `cashflow/Payments` en `cashflow/Receivables`. Een bankboeking die nog niet is verwerkt staat daar niet in; dan komt de post uit `read/financial/PayablesList` of `ReceivablesList` (wat daar staat, staat open; het bedrag heeft het teken van die lijst, `open_amount_as_listed`). Zo krijgt een losse betaling aan een leverancier `open_not_linked_to_invoice`.

## Limieten

Exact staat 60 aanroepen per minuut en 5.000 per dag per administratie toe. Een grootboekkaart over een heel jaar kan tientallen aanroepen kosten. Boven 60 per minuut wacht Tailr Core, hooguit 60 seconden per aanroep (`maxWaitSeconds`); daarna volgt `rate_limited`. Vraag dan een kortere periode.

## Bonnetjescontrole

`review_receipt_evidence` bekijkt de uitgaande bankregels van 1–31 dagen (hoogstens 100) en zegt per regel of er een document met bijlage aan hangt. De functie stelt nooit vast dat een bon ontbreekt en kijkt niet in de bijlage zelf.

**Twee paden, allebei expliciet** (`evidence_path` per regel):

1. `bank_line_document`: het document van de bankregel zelf. Is dat de bankimport of het afschrift, dan telt het niet als bon.
2. `purchase_invoice_document`, alleen als pad 1 geen bijlage opleverde: de regels van de bankboeking (TransactionLines op `EntryID`) → de tegenregel met hetzelfde `LineNumber` op de tegenrekening van de bankregel → het `InvoiceNumber` daarop → de inkoopboeking met dat nummer als `EntryNumber` (TransactionLines met Type 30 of 31) → het `Document` van die boeking, met bijlagen. De inkoopboeking komt uit TransactionLines en niet uit PurchaseEntries: dat pad is in een echte administratie nagelopen en het type sluit een boeking met hetzelfde nummer in een ander soort dagboek uit.

Er wordt nooit gekoppeld op bedrag, datum, omschrijving of OffsetID. Geen factuurnummer op de tegenregel, of niet precies één inkoopboeking met één document: de regel houdt haar categorie en krijgt een reden (bijv. `no_invoice_number_on_bank_entry_counter_line`, `multiple_purchase_entries_for_invoice_number`). Het pad laat zien tegen welke factuur de betaling is geboekt. Bedragen, deelbetalingen en afletterstatus worden niet gecontroleerd (`purchase_payment_linkage_verified` blijft `false`); gebruik daarvoor `get_matching_details`.

**Betaald aan een leverancier, geen factuur gekoppeld.** Staat de betaling op de crediteurenrekening zonder factuurnummer, dan krijgt de regel ook de reden `supplier_payment_not_linked_to_invoice` (geteld in `supplier_payments_not_linked_to_invoice`). Dat zijn dezelfde posten als `unmatched_payment` in `search_payables`. De factuur moet mogelijk nog geboekt of afgeletterd worden; het is geen bewijs dat een bon ontbreekt.

**Soort beweging** (`movement_kind`, met tellingen per soort in `movement_kinds`): `expense`, `transfer`, `private`, `payment_difference`, `clearing`, `bank_fee_or_interest`, `tax`, `payables_settlement` of `unknown`. Het komt van de tegenrekening van de bankregel: eerst het type grootboekrekening uit Exact (bijv. 22 crediteuren, 24 btw, 12 bank, 121 kosten), anders woorden in de naam (privé, betalingsverschil, kruispost en bankkosten hebben in Exact geen eigen type). `movement_kind_source` zegt welke van de twee het was. Het is een etiket om na te kijken, geen oordeel: kruisposten en overboekingen doorlopen dezelfde controle als elke andere regel.

**Aanroepen.** Documenten, bijlagen, boekingsregels en grootboekrekeningen gaan per tien in één verzoek. Een gewone maand kost enkele tientallen aanroepen; het ergste geval (100 bankregels, alles verschillend, elk verzoek tot de laatste pagina) is 155. Is een verzoek afgekapt of mislukt, dan geldt dat voor alle tien. Na een limietfout stopt de functie met opvragen: die regels krijgen de reden `rate_limited_evidence_not_checked` en de samenvatting telt ze in `query_failures.rate_limited_rows`. Dat zegt niets over ontbrekend bewijs; draai de controle later opnieuw of over een kortere periode.

## Bekende grenzen

- Afletteren op een grootboekkaart (bijv. kruisposten) zit niet in de REST API van Exact. Die regels krijgen `matching_status: unknown` en worden nooit geraden.
- Getallen komen als JSON-getallen van Exact. Bedragen met meer dan 15 cijfers kunnen niet exact worden doorgegeven; voor gewone boekhoudbedragen is dat geen probleem.

## Verkoopfactuur klaarzetten

`create_sales_invoice_draft` zet één verkoopfactuur in Exact met status *open*: ingevoerd, niet verwerkt en niet verstuurd. Verwerken doe je daarna in Exact of met [`process_sales_invoice`](#verkoopfactuur-verwerken). Versturen doe je zelf in Exact, en daar kies je ook de layout (Exact kent geen layout op de factuur zelf, alleen bij printen of versturen).

- **Klant en datum:** relatiecode (`account_code`) of id, en de factuurdatum die jij opgeeft.
- **Regels:** artikelcode, omschrijving, aantal en prijs per stuk excl. btw (`unit_price`), of een regeltotaal incl. btw (`amount_incl_vat`), bijvoorbeeld het bedrag van verkopen via een platform.
- **Standaarden:** dagboek, betalingsconditie, valuta en de btw-code per artikel komen uit de laatste factuur van de klant; anders de btw-code van het artikel. Alles is te overschrijven.
- **Omzetrekening:** het voorstel toont per regel de omzetrekening (`revenue_account`): de rekening die je met `gl_account_code` op de regel opgeeft, en anders de standaard op het artikel in Exact. Heeft het artikel zelf geen omzetrekening, dan gebruikt Exact die van de artikelgroep en staat er `null`. Een opgegeven code moet precies één, niet-geblokkeerde grootboekrekening opleveren; na het aanmaken controleert de functie of de regel daarop staat.
- **Eerst een voorstel:** `preview_sales_invoice` rekent regels en totalen uit zonder iets te schrijven. De AI vat dat samen en maakt de factuur pas na jouw ja, met dezelfde invoer. Kijk het concept daarna na, in Exact of in de chat.
- **Factuurdatum en vervaldatum:** volgens de API-documentatie van Exact is de factuurdatum bij het invoeren gelijk aan de invoerdatum (vandaag) en vul je hem in bij het afdrukken of verwerken. De datum uit het aanmaken neemt Exact dus niet over; de vervaldatum rekent Exact ook vanaf de invoerdatum uit. De functie probeert de datum daarna nog met één aanpassing te zetten (`invoice_date_fix`), maar reken daar niet op: staat `invoice_date_fix` op `failed`, verwerk de factuur dan in Exact, vul daar de factuurdatum in en kijk de vervaldatum na.
- **Links naar Exact:** `get_sales_invoice` en `create_sales_invoice_draft` geven `invoice.exact_url` (de factuur in Exact) en `invoices_to_process_url` (Verkoop → Facturen → Afdrukken: alle ingevoerde, niet-verwerkte facturen); het voorstel geeft een link bij elke mogelijk dubbele factuur. Ze werken in een browser waarin je bij Exact bent ingelogd.
- **Negatief totaal:** wordt geweigerd; maak dan een creditnota.
- **Onbekende velden:** beide functies weigeren een veld dat ze niet kennen (bijvoorbeeld `dry_run` uit een oude toollijst) en maken dan niets aan.
- **Controle:** de factuur wordt teruggelezen en vergeleken met het voorstel (`verified`, `mismatches`). Rekent Exact anders, dan meldt de functie dat; ze verwijdert niets, je kijkt de factuur na in Exact.
- **Bevestigen in Tailr:** `create_sales_invoice_draft` is een schrijffunctie en vraagt standaard geen bevestiging in Tailr. Wil je dat wel, zet het dan aan onder *Toegang*.
- **Dubbel:** heeft de klant al een niet-verwerkte factuur met hetzelfde totaal incl. btw, dezelfde referentie (`your_ref`) of dezelfde datum, dan weigert de functie, tenzij je uitdrukkelijk toch een factuur wilt (`allow_possible_duplicate`; de oude naam `allow_same_date` werkt nog). Zijn de eerdere facturen van de klant niet volledig te lezen (meer dan ongeveer 2.000), dan stopt de functie: maak de factuur dan in Exact. Alleen op datum vergelijken is niet genoeg: tot het verwerken staat een factuur in Exact op de invoerdatum. Het voorstel toont de mogelijke dubbele facturen al (`possible_duplicates`).

Voorbeeld: een maandfactuur met een regel per week. `get_sales_invoice` met de relatiecode geeft de laatste factuur (regels zoals "Services Delivered 44", 13 uur à 44,50) en met `weeks_for_month: "2026-11"` de weken 45 t/m 49. Jij geeft de uren per week, de AI zet het voorstel klaar.

## Verkoopfactuur verwerken

`process_sales_invoice` verwerkt één klaargezette verkoopfactuur definitief. **Dat is niet terug te draaien:** een verwerkte factuur kan alleen met een creditnota terug. De functie mailt of verstuurt niets; dat doe je in Exact.

- **Invoer:** `invoice_id` (het id van het concept) en wat je hebt gezien: `expected_account_code` (relatiecode), `expected_invoice_date`, `expected_lines` (elke regel: `item_code`, `description`, `quantity`, `amount_excl_vat`) en `expected_total_incl_vat`. Alles is verplicht en staat op de bevestigingskaart. De administratie komt uit de koppeling.
- **Bevestigen:** de AI laat eerst het concept zien en vraagt om een uitdrukkelijk ja. Daarna bevestig je de aanroep zelf in Tailr Core (`confirmationRequired: "ai"`). Alleen een app die de beheerder voor precies deze functie op *Toestaan* zet, verwerkt direct; die app zorgt dan zelf voor de menselijke stap.
- **Controle vooraf:** de factuur bestaat in deze administratie, is een gewone verkoopfactuur (soort 8020), staat open (status 20), heeft regels, het totaal is niet negatief, en klant, factuurdatum, alle regels en het totaal incl. btw kloppen met de invoer. Anders weigert de functie en is er niets geschreven.
- **Factuurdatum:** die van het concept. Klopt die niet, verwerk de factuur dan in Exact.
- **Controle achteraf:** status 50, een factuurnummer, en dezelfde klant, datum, regels en totalen. Het concept wordt vlak voor het verwerken gelezen; wijzigt iemand het precies daartussen, dan meldt deze controle het achteraf. Is het verwerken gelukt maar klopt er iets niet, dan geeft de functie geen fout maar een antwoord met `processed: true`, `verified: false` en het verschil in `mismatches`. Kan ze niet vaststellen dat de factuur verwerkt is, dan is `processed` `null`: de uitkomst is onzeker. Verwerk in beide gevallen niet opnieuw, maar kijk de factuur na in Exact.
- **Fout tijdens het verwerken** (bijvoorbeeld een time-out): Tailr Core meldt dat de schrijfstap onzeker is en houdt dezelfde aanroep tegen tot een beheerder het heeft nagekeken.
- **Alleen verkoopfacturen:** een creditnota gaat met [`process_sales_credit_note`](#creditnota-verwerken).

## Creditnota klaarzetten

`create_sales_credit_note_draft` zet één creditnota in Exact bij een **verwerkte** verkoopfactuur, met status *open*: niet verwerkt en niet verstuurd. Volgens de API-documentatie van Exact is een creditnota een verkoopfactuur met soort 8021 (*Sales credit note*); er is geen veld dat naar de oorspronkelijke factuur wijst.

- **Regels uit de factuur:** je kiest regels van de factuur (`lines: [{line_number, quantity?}]`, regelnummers zoals `get_sales_invoice` ze geeft) of de hele factuur (`whole_invoice: true`). Artikel, nettoprijs, btw-code en grootboekrekening komen van de factuurregel, met een negatief aantal, zoals Exact een creditnota zelf toont. Een hele regel krijgt precies de bedragen en btw van de factuurregel; een deel van een regel rekent met de nettoprijs.
- **Nooit meer dan gefactureerd:** eerdere creditnota's bij dezelfde factuur tellen mee. Die herkent de functie aan *Opmerkingen* ("Credit bij factuur <nummer>", dat zet ze zelf), aan het factuurnummer in de omschrijving, of aan dezelfde referentie als de factuur (zoals het bestelnummer bij webshopfacturen). Noemt *Opmerkingen* precies een andere factuur, dan telt dezelfde referentie niet. Directe creditnota's (soort 8024) tellen ook mee. Per artikel kan niet meer worden gecrediteerd dan er nog over is, in aantal én in bedrag, en samen nooit meer dan het totaal van de factuur (`earlier_credit_notes`). Zijn de eerdere creditnota's van de klant niet volledig te lezen, dan stopt de functie. Zetten twee mensen op hetzelfde moment een creditnota klaar, dan zien ze elkaars concept niet; kijk dat na vóór het verwerken.
- **Kop van de factuur:** klant, dagboek, betalingsconditie, valuta, omschrijving en referentie komen van de factuur; omschrijving en referentie zijn te overschrijven.
- **Weigert:** een factuur die nog niet verwerkt is (pas die dan zelf aan), een factuur met een korting of toeslag buiten de regels, en regels zonder artikel. Die maak je in Exact.
- **Webshop:** bedragen komen uit Exact, niet uit de webshop. WooCommerce rekent met meer decimalen; de creditnota sluit aan op de factuur en kan een cent afwijken van de terugbetaling. Wat er is terugbetaald, staat in de webshop.
- **Datum, dubbel, controle en links:** als bij facturen. Een niet-verwerkte creditnota bij dezelfde factuur of met hetzelfde totaal geeft `possible_duplicate`. De functie leest terug (`verified`, `mismatches`), verwijdert niets, en geeft `credit_note.exact_url` en `invoices_to_process_url`. Verwerken doe je in Exact of met [`process_sales_credit_note`](#creditnota-verwerken); versturen en afletteren doe je in Exact.

## Creditnota verwerken

`process_sales_credit_note` verwerkt één klaargezette creditnota (soort 8021) definitief, voor een hele factuur of een deel ervan. **Dat is niet terug te draaien.** Invoer, bevestiging, controle achteraf en een onzekere uitkomst werken als bij [`process_sales_invoice`](#verkoopfactuur-verwerken). Aantallen en bedragen zijn negatief, zoals in het concept. Extra:

- **Welke factuur:** `expected_credits_invoice_number` is het nummer van de factuur die je crediteert. *Opmerkingen* van het concept moet "Credit bij factuur <nummer>" zijn; dat zet `create_sales_credit_note_draft`. Een creditnota zonder die tekst verwerk je in Exact. Klant en valuta moeten gelijk zijn aan die van de factuur.
- **Nooit meer dan gefactureerd:** vlak voor het verwerken gelden dezelfde grenzen op aantal en bedrag als bij het klaarzetten, nu met de regels zoals ze in het concept staan. Alle andere creditnota's bij die factuur tellen mee, ook als die nog niet verwerkt zijn. Een korting buiten de regels van de creditnota wordt geweigerd.
- **Datum:** die van het concept. Stond `invoice_date_fix` op `failed`, verwerk de creditnota dan in Exact met de juiste datum.
- **Niet:** mailen, versturen of afletteren. Dat doe je in Exact.

## Winkelklant aanmaken (alleen voor een app)

`shop_ensure_customer` zoekt vlak voor het aanmaken op e-mailadres. Exact weigert een tweede klant met hetzelfde e-mailadres niet, dus twee aanroepen op precies hetzelfde moment kunnen er allebei een maken. De functie leest daarna terug: wie als laatste terugleest, ziet er twee en krijgt een fout. De andere aanroep kan dan al gelukt zijn. Voeg de klanten dan samen in Exact. Voorkomen kan de app: laat aanroepen voor hetzelfde e-mailadres na elkaar lopen, of geef ze dezelfde `_tailr_operation`. Bij `shop_ensure_item` speelt dit niet als Exact de artikelcode uniek houdt.

## Creditfactuur van een webwinkel (alleen voor een app)

Een app crediteert hiermee een **hele** factuur die ze zelf met `shop_invoice_draft` en `shop_invoice_process` heeft geboekt, bijvoorbeeld bij een geannuleerde bestelling. De AI ziet deze functies niet.

| Functie | Wat ze doet |
|---|---|
| `shop_credit_draft` (schrijven) | Maakt het concept: soort 8021, dezelfde klant, dagboek en betalingsconditie, en elke factuurregel met tegengesteld aantal en tegengestelde btw. Ook kortings- en afrondingsregels zonder artikel gaan mee. De referentie is het bestelnummer; omschrijving en opmerkingen noemen het factuurnummer |
| `shop_credit_process` (schrijven) | Verwerkt dat concept definitief, zonder mail, postbus of Peppol |
| `shop_credit_pdf` (lezen) | Haalt de gekoppelde PDF van de verwerkte creditfactuur op |

- **Weigert vóór het schrijven**, met de naam van het afgekeurde veld: de factuur is niet verwerkt of wijkt af in klant, referentie, nummer, totaal of btw; de regels tellen niet op tot de factuur; de creditdatum ligt vóór de factuurdatum; of er staat al iets anders onder dit bestelnummer, of een creditnota die naar deze factuur verwijst. Een restbedrag crediteren doen deze functies nooit.
- **Na het schrijven geen fout meer.** `verified` is `true`, `false` (zie `mismatches`) of `null` (niet teruggelezen). `processed` is `true` of `null`. Is er iets anders dan `true`, boek dan niet opnieuw maar kijk in Exact. Een fout op het schrijven zelf meldt Tailr Core als onzekere schrijfstap.
- **Zonder document** is `document_id` `null`: de creditfactuur kan dan wel verwerkt zijn.
- `shop_invoice_pdf` blijft werken nadat de factuur is gecrediteerd: een creditnota onder hetzelfde bestelnummer telt niet als tweede factuur.

## Uitbetalingen van een webwinkel (alleen voor een app)

Een betaaldienst betaalt veel bestellingen in één bedrag uit. Een app verdeelt zo'n uitbetaling hiermee over de facturen en lettert die facturen af. De bankregel zelf is dan al op een tussenrekening geboekt. De AI ziet deze functies niet.

| Functie | Wat ze doet |
|---|---|
| `shop_receipt_status` (lezen) | Laat zien hoe één uitbetaling ervoor staat: `ready`, `booked`, `done`, `closed_elsewhere` of `mismatch` met de redenen |
| `shop_receipt_book` (schrijven) | Boekt één memoriaal: de tussenrekening debet, per factuur één creditregel op de klant, en een betalingsverschil van hoogstens 2 cent per factuur. Leest de boeking daarna terug |
| `shop_receipt_match` (schrijven) | Koppelt elke factuur aan haar eigen creditregel en leest daarna de openstaande posten opnieuw |
| `shop_receipt_match_set` (schrijven) | De XML-upload die `shop_receipt_match` gebruikt. Roep haar niet zelf aan: ze controleert niets |

- **Alle drie krijgen dezelfde invoer**, ook na het boeken: `open_cents` blijft het bedrag van vóór de boeking. Het nummer van de uitbetaling staat in de omschrijving van elke regel, en zo wordt de boeking teruggevonden.
- **Boekt alleen als de stand `ready` is.** Ze weigert onder meer als een factuur van een andere klant of bestelling is, gedeeltelijk betaald of al dicht is, als de tussenrekening die dag een ander bedrag toont, als er twee facturen van één klant in de uitbetaling zitten, als de klant nog een andere open creditpost heeft, of als de valuta geen EUR is.
- **De rekeningen moeten passen:** het memoriaal is van soort 90, de debiteurenrekening van soort 20, en geen rekening heeft een btw-code, tenzij het dagboek geen btw gebruikt. Anders zou Exact er een btw-regel bij maken.
- **Het antwoord van Exact op een upload is geen bewijs.** `verified` is alleen `true` als de factuur en de creditregel allebei uit de openstaande posten weg zijn. De teksten van Exact staan in `messages`.
- **Na een fout bij het schrijven** niet herhalen, maar `shop_receipt_status` lezen. Geef voor een nieuwe poging om te koppelen een nieuwe `_tailr_operation` mee; doe dat bij het boeken nooit.
- **Rechten:** de app heeft behalve `shop_receipt_match` ook `shop_receipt_match_set` nodig.
- Exact heeft geen andere manier om af te letteren: de REST API kan het niet. Stopt Exact met de XML-upload, dan blijft boeken werken en letter je met de hand af.
