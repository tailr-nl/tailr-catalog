# MyParcel Nederland

Bèta, vooral voor een eigen app. Deze koppeling vraagt een zending op, bereidt PostNL-pakketten, PostNL-retouren en CheapCargo-pallets voor, geeft bezorgopties en ophaalpunten en heeft aparte functies voor het boeken en het ophalen van een geregistreerd pakketlabel. De tests gebruiken uitsluitend fictieve gegevens. De webhook, de retour, de bezorgopties en ophaalpunten, de zendingsopties en de zendingen met meer pakketten zijn nog niet met een echt MyParcel-account getest.

## Toegang

Genereer de API-sleutel in de [backoffice van MyParcel](https://backoffice.myparcel.nl/settings/integration/), bij de instellingen van de winkel onder Integratie. Vul de originele sleutel in als geheim `API_KEY`. Tailr Core moet `auth.encoding` voor Bearer ondersteunen en codeert de sleutel één keer bij het verzenden. Alle functies zijn alleen voor apps, behalve `list_subscriptions` en `delete_subscription` voor de beheerder. Geef een app uitsluitend de functies die zij nodig heeft en beperk toegang tot bevestigingen en uitvoerlogboeken met adresgegevens.

| Functie | Recht | Gebruik |
| --- | --- | --- |
| `get_shipment` | Lezen | Eén positief geheel `shipment_id`. Geeft nummer, status, vervoerder, pakkettype, barcode indien bruikbaar en indicatie voor meerdere colli. |
| `find_shipment_by_reference` | Lezen | Eén `reference_identifier`. Geeft alleen zendingsnummers en aantal uit het zoekresultaat. |
| `pallet_dates` | Lezen | De ophaaldagen van CheapCargo voor `cc` (NL of BE), `postal_code` en `number` van de ontvanger. Boekt niets. |
| `delivery_options` | Lezen | De dagen en tijden waarop PostNL bij een adres in Nederland kan bezorgen. Boekt niets. Zie *Bezorging kiezen*. |
| `pickup_locations` | Lezen | De ophaalpunten van PostNL bij een adres in NL of BE, met openingstijden. Boekt niets. |
| `get_multicollo` | Lezen | De hoofdzending van een zending met meer pakketten. Geeft per pakket nummer, status en barcode. |
| `create_package` | Schrijven met bevestiging | Eén pakket naar NL of BE, desgewenst met gekozen bezorging en zendingsopties. Vereist ook toegang tot de referentiecontrole. |
| `create_multicollo` | Schrijven met bevestiging | Eén PostNL-zending met 2 tot 10 pakketten naar één adres in NL of BE. Zie *Meer pakketten in één zending*. Vereist ook toegang tot de referentiecontrole. |
| `create_pallet` | Schrijven met bevestiging | Eén pallet naar NL of BE met afhaalcontact in Nederland. Vereist ook toegang tot de referentiecontrole. |
| `create_return` | Schrijven met bevestiging | Eén PostNL-retour bij een bestaande zending. MyParcel kan kosten rekenen en mailt de klant bij `send_email: true`. Zie *Retour*. |
| `book_package` | Schrijven met bevestiging | Registreert één PostNL-concept tegen kosten en vraagt het A6-label aan. |
| `book_multicollo` | Schrijven met bevestiging | Registreert alle pakketten van één PostNL-concept tegen kosten en vraagt de A6-labels aan. |
| `book_pallet` | Schrijven met bevestiging | Boekt één CheapCargo-concept tegen kosten op de gekozen afhaaldatum en vraagt het A4-label aan. |
| `get_label_a6` | Schrijven met bevestiging | Eén geregistreerd PostNL-pakket met barcode en status 2 of 7. Bij status 7 is de oorspronkelijke barcode verplicht in `expected_barcode`. De aanvraag kan gevolgen hebben bij de vervoerder. |
| `get_multicollo_labels_a6` | Schrijven met bevestiging | De labels van een geregistreerde zending met meer pakketten. `expected_barcode` is verplicht. De aanvraag kan gevolgen hebben bij de vervoerder. |

Pakketfuncties, palletfuncties, create_return en de labelfuncties vereisen afzonderlijke toestemming per app en functie. De app laat de medewerker de pallet en ophaaldag bevestigen. Voor AI blijft bevestiging in Tailr verplicht.

## Webhook: status van een zending

Met webhooks aan meldt MyParcel elke statuswijziging aan Tailr Core. Die stuurt `shipment.status_changed` door naar de gekozen bestemming, met alleen `shipment_id` en `status`. Zet het aan op de pagina van de koppeling, onder *Webhooks*. Tailr Core meldt zich dan zelf aan. Hiervoor is Tailr Core 0.4.13 of nieuwer nodig.

- MyParcel ondertekent niet. De connector gebruikt alleen het zendingsnummer uit het bericht en vraagt de status zelf op. Een onbekend nummer valt na twee minuten weg.
- `create_subscription` neemt alleen het adres aan dat Tailr Core op dat moment aanmeldt. Een app of beheerder die de functie zelf aanroept, krijgt `invalid_input`.
- MyParcel kent per winkel één webhook per soort en overschrijft een bestaande. Heeft een ander systeem `shipment_status_change` al in gebruik, dan weigert het aanmelden. Bekijk `list_subscriptions` en verwijder die webhook met `delete_subscription` als hij niet meer nodig is.
- MyParcel eist een adres in kleine letters. Zo maakt Tailr Core ze ook.
- Of MyParcel een gemist bericht opnieuw stuurt, staat niet in de documentatie. Laat de app de status daarnaast af en toe zelf opvragen met `get_shipment`.

## Zending voorbereiden

Gebruik per zending een unieke, vaste referentie zonder persoonsgegevens. Geef het gewicht in hele grammen mee als `weight_g`. De ontvanger in `recipient` heeft `person`, `cc`, `postal_code`, `city`, `street` en `number` nodig. Optioneel zijn `number_suffix`, `company`, `phone` en `email`. Geef bij een pallet ook het telefoonnummer en e-mailadres van de ontvanger (zonder die gegevens weigert CheapCargo de pallet), de drie maten in hele centimeters (`length_cm`, `width_cm`, `height_cm`) en het volledige afhaalcontact (`collection_contact`) mee. Zie de [fictieve voorbeelden](../../tests/myparcel.test.mts).

De connector zoekt eerst op referentie. Alleen een ondubbelzinnig leeg resultaat staat één POST toe. Een geslaagde aanmaak geeft `shipment_id` en de gecontroleerde referentie terug. Bewaar die samen. De aanroep vraagt geen label of ophaaldatum aan. Bij een pallet zet `label_description` een tekst van hooguit 45 tekens op het label.

Weigert MyParcel de zending, dan eindigt de fout `invalid_input` op de foutcodes en veldnamen, zoals `(3501 recipient.phone)`. De uitleg van MyParcel blijft weg, omdat die kan herhalen wat er is verstuurd.

De zoekactie en aanmaak zijn afzonderlijke verzoeken. Laat de app daarom per referentie één opdracht reserveren en bijhouden. Behoud dezelfde `_tailr_operation` voor dezelfde opdracht. Start bij een time-out of onduidelijke uitkomst geen tweede aanmaak. Controleer de referentie in MyParcel, ook als het zoekresultaat nog leeg is. Automatische herhaling en caching staan uit.

## Bezorging kiezen

Vraag eerst op wat er kan en geef de keuze daarna mee aan `create_package` of `create_multicollo`. Zonder deze velden maakt de connector een gewoon pakket, zoals voorheen.

`delivery_options` (alleen NL) en `pickup_locations` (NL en BE) vragen `cc`, `postal_code` zonder spaties en `number`. Optioneel zijn `days_ahead` (1 tot en met 14 dagen vooruit) en `dropoff_delay` (0 tot en met 14 dagen voordat het pakket naar PostNL gaat). Zonder die velden gelden de standaardwaarden van MyParcel: aanleveren op maandag tot en met vrijdag, vóór 15.30 uur. De instellingen van je winkel gebruikt de connector niet.

| Veld | Betekenis |
| --- | --- |
| `delivery_type` | `morning`, `standard`, `evening` of `pickup`. Altijd samen met `delivery_date`. |
| `delivery_date` | De gekozen dag, `YYYY-MM-DD`. |
| `pickup_location` | Het veld `pickup_location` uit `pickup_locations`, ongewijzigd. Alleen bij `pickup`. |
| `signature` | Handtekening voor ontvangst. Alleen NL. |
| `only_recipient` | Alleen op het adres van de ontvanger bezorgen. Alleen NL, niet bij een ophaalpunt. |
| `insurance_eur` | Verzekerd bedrag in hele euro's. NL: 100, 250, 500 of 5000. BE: 50 of 500. Alleen bij `create_package`. |

De connector weigert vooraf wat volgens MyParcel niet kan:

- Ochtend- en avondbezorging vragen `only_recipient: true`.
- Een ophaalpunt in Nederland vraagt `signature: true`.
- Een verzekering in Nederland vraagt `signature: true` en, behalve bij een ophaalpunt, ook `only_recipient: true`.
- Voor België kan alleen een ophaalpunt worden gekozen, zonder `signature` en `only_recipient`.

De app moet de keuze zelf aan `create_package` geven; de connector controleert niet of de gekozen dag bij het adres hoort. MyParcel weigert een ongeldige keuze. Opties kunnen geld kosten. De connector geeft geen prijzen.

## Meer pakketten in één zending

`create_multicollo` maakt één zending met meer pakketten naar hetzelfde adres en voor dezelfde dag. Geef in `weights_g` per pakket het gewicht in hele grammen; het eerste is de hoofdzending. De gekozen bezorging en opties gelden voor alle pakketten. De hele zending heeft één referentie; de andere pakketten krijgen geen eigen referentie. Je krijgt alleen het nummer van de hoofdzending terug.

1. Bewaar `shipment_id` en de referentie.
2. Boek met `book_multicollo`. Geef naast de referentie en `confirm_costs: true` ook `colli` mee, het aantal pakketten. Klopt het aantal niet met MyParcel, dan stopt de connector. Eén aanvraag registreert **alle** pakketten en kan voor elk pakket kosten geven.
3. De pdf hoort voor elk pakket een eigen label met een eigen barcode te bevatten. De connector telt de labels niet; laat de app of de medewerker dat doen vóór het verzenden.
4. Vraag de barcodes per pakket op met `get_multicollo`.

MyParcel noemt geen maximumaantal. De grens van 10 is van de connector, zodat de pdf binnen de antwoordruimte blijft. Verzekeren kan hier niet, omdat de documentatie niet zegt of het bedrag per pakket of per zending geldt. Een ophaalpunt kan alleen in Nederland. De functies voor één pakket, `create_return` en `get_label_a6` weigeren een zending met meer pakketten, zoals voorheen.

## Boeken en ophalen

De functies `book_package` en `book_pallet` vereisen het oorspronkelijke `shipment_id`, dezelfde `reference_identifier` en de booleaanse waarde `confirm_costs: true`. Tailr moet de concrete opdracht daarnaast laten bevestigen. Alleen een enkel concept met status 1, de juiste vervoerder, het juiste pakkettype en bestemming NL of BE komt in aanmerking. Bij een pallet is `collect_date` verplicht als `YYYY-MM-DD` vanaf vandaag. Alleen de A4-aanvraag voor de pallet stuurt deze datum mee. De vervoerder bepaalt de beschikbaarheid.

Reserveer de boeking blijvend in de app vóór het verzoek. De vervoerder kan kosten in rekening brengen en de afhaling activeren bij het **GET**-verzoek voor het label. De huidige Core behandelt die onderliggende HTTP-methode als lezen en ontdubbelt die stap niet als schrijfactie. Ook bij een fout of ontbrekend bestand kan de boeking al zijn uitgevoerd. Controleer dan eerst de zending in MyParcel, zonder het verzoek te herhalen.

## Retour

`create_return` maakt één retour bij een PostNL-pakket dat al geregistreerd is; MyParcel staat geen retour toe bij een concept. Geef `shipment_id` en `original_reference_identifier` van de oorspronkelijke zending, een eigen nieuwe `reference_identifier` voor de retour, en `name` en `email` van de klant. MyParcel eist naam en e-mailadres ook als er geen mail uitgaat.

- **Mail aan de klant.** MyParcel mailt de klant standaard. Daarom is `send_email` verplicht: `true` laat MyParcel mailen, `false` niet. Een verstuurde mail is niet terug te halen.
- **Kosten.** `confirm_costs: true` is verplicht. Volgens MyParcel komt een pakket op de factuur zodra het aan de vervoerder is gegeven. Wat een retour kost en of dat bij jouw contract ook zo werkt, staat niet in de API-documentatie. Bij vooraf betalen vraagt MyParcel betaling voordat er een label komt.
- **Label.** De functie geeft het nummer van de retour terug, geen label. Wil je het label zelf meesturen, dan is `book_package` daarvoor bedoeld, met het nummer en de referentie van de retour. Dat registreert de retour. Met een echte retour is dit nog niet getest; het werkt alleen als MyParcel de referentie bij de retour bewaart.
- **Terugdraaien.** Zolang er geen label is gemaakt, is de retour een concept en kun je hem in MyParcel verwijderen. Daarna niet meer.
- **Opties.** De retour is een gewoon pakket zonder verzekering of handtekening; de standaardopties voor retouren van je winkel gelden niet.
- **Referentie.** Bewaar altijd het nummer van de retour. `reference_confirmed: false` betekent dat de retour is gemaakt, maar dat MyParcel je referentie niet heeft bevestigd; in het voorbeeld van MyParcel is dat veld leeg. Zoeken op referentie vindt de retour dan misschien niet.
- **Dubbele retour.** De functie weigert een referentie die MyParcel al kent. Ze kijkt niet of er bij dezelfde zending al een retour met een andere referentie is; houd dat bij in de app.

Bij een onduidelijke uitkomst geldt hetzelfde als bij aanmaken: niet herhalen, maar eerst in MyParcel kijken. Pallets, zendingen met meer colli en een retour zonder oorspronkelijke zending kunnen niet.

## Labels

Een labelaanvraag kan een concept registreren of meerdere labels genereren. De aparte functie `get_label_a6` weigert concepten, meerdere colli, pallets en andere vervoerders. Deze functie vraagt alleen een A6-pdf op, volgt geen betaalinstructies en verstuurt geen afhaaldatum. De boekingsfuncties en de labelfuncties geven `file_base64`, `size`, `content_type`, `file_name` en `shipment_id` terug; bij meer pakketten ook `colli_shipment_ids`. Een recente Core met binaire antwoorden en voldoende antwoordruimte is nodig. De bovengrens is 700 KiB vóór base64.

Controleer de pdf en het papierformaat in de ontvangende app vóór afdrukken. De connector controleert het antwoordtype, de bestandssignatuur en de omvang. Bewaar de pdf afgeschermd voor herdruk. Herdruk gebruikt uitsluitend die kopie. De connector drukt niets af en bewaart geen bestand.

## Bronnen en open controles

De [API voor zendingen en labels](https://developer.myparcel.nl/api-reference/06.shipments.html), [vervoerders, pakkettypen en statussen](https://developer.myparcel.nl/api-reference/04.data-types.html), [objecten](https://developer.myparcel.nl/api-reference/07.shipment-related-object-definitions.html) en de [officiële SDK](https://github.com/myparcelnl/sdk) beschrijven de standaardroutes. De bezorgopties en ophaalpunten volgen [hoofdstuk 8](https://developer.myparcel.nl/api-reference/08.delivery-options.html) en de OpenAPI-beschrijving. De keuze om de klant wel of niet te mailen (`send_return_mail`) en de velden van een retour staan in de [OpenAPI-beschrijving](https://api.myparcel.nl/openapi.yaml). De codes zijn 1 en 1 voor PostNL en 3 en 5 voor CheapCargo. Vervoerder 6 is vervallen.

De palletvelden voor `collection_contact` en de eenheden volgen de bestaande integratie. Controleer contractvoorwaarden, verplichte velden, toegestane maten en teruggegeven vorm per account vóór ingebruikname. De openbare referentie documenteert het afhaalcontact en de queryparameter `collect_date` niet volledig. Deze onderdelen en de keuze voor A4 bij pallets volgen de bestaande integratie. De retour is nog niet met een echt account getest. De lokale tests bewijzen uitsluitend het uitgaande verzoek en de verwerking van nagebootste antwoorden.

Nog te controleren met een echt account, omdat de documentatie het niet of tegenstrijdig beschrijft:

- **Antwoord van `delivery_options`.** De voorbeelden en de OpenAPI-beschrijving gebruiken verschillende veldnamen. De connector leest beide en geeft een fout bij een andere vorm.
- **België.** De tekst zegt dat een handtekening bij een ophaalpunt daar niet kan, een ouder voorbeeld stuurt hem wel mee. De connector volgt de tekst. Voor bezorging aan huis noemt de documentatie voor België alleen ochtend en ophalen, terwijl ochtend elders alleen voor Nederland geldt; daarom kan daar geen bezorgtype of dag worden gekozen.
- **Tijd bij de bezorgdag.** De connector stuurt `00:00:00`, zoals in het voorbeeld voor Nederland. Andere voorbeelden sturen de ophaaltijd mee.
- **Verzekerde bedragen tussen 500 en 5000 euro.** De documentatie noemt ze niet per stuk; de connector weigert ze.
- **Contactgegevens bij een ophaalpunt.** Of MyParcel dan een e-mailadres of telefoonnummer van de ontvanger eist, staat er niet duidelijk. Geef ze bij voorkeur mee.
- **Meer pakketten.** Het maximumaantal, de kosten per pakket, de verzekering en of de webhook elk pakket apart meldt.

De vervoerders buiten PostNL, vroeg ophalen, bezorging op dezelfde dag, expres, extra groot formaat, leeftijdscontrole en retour bij niet thuis zitten er niet in.

## Lokale controle

Voer `node tests/run.mjs myparcel` uit in de catalogus. Gebruik voor de manifestcontrole de lokale CLI van Tailr Core met `tailr check connectors/myparcel --strict`. De tests sturen geen verzoek naar de vervoerder.
