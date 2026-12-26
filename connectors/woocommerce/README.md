# WooCommerce

Bestellingen, producten, voorraad en omzet van een WooCommerce-webshop, via de REST API v3. Lezen, de status van een bestelling wijzigen, een notitie zetten, producten aanpassen, en een bestelling klaarzetten als concept met eigen prijzen, korting en verzendmethode.

Gebaseerd op de openbare REST API van WooCommerce; beschrijvingen zijn eigen tekst.

## Instellen

1. Maak in WordPress een REST-sleutel: *WooCommerce → Instellingen → Geavanceerd → REST API → Sleutel toevoegen*. Kies bij Rechten **Lezen**, of **Lezen/Schrijven** als de AI ook bestellingen mag aanmaken of bestellingen en producten mag wijzigen. Met een sleutel die alleen mag lezen weigert WooCommerce elke schrijffunctie (401). De gebruiker van de sleutel heeft de rol Beheerder of Winkelmanager.
2. Voeg in Tailr Core de koppeling **WooCommerce** toe: het adres van de shop (https, zonder / aan het eind) en op de invulpagina de Consumer key en het Consumer secret.
3. De connector heeft code-functies. Die draaien in de zandbak van Tailr Core; je geeft daarvoor akkoord bij het toevoegen of bijwerken.
4. Tailr Core test de verbinding met *Producten opvragen* (`list_products`).
5. Geef elke rol het niveau dat past: lezen, schrijven of beheer.

## Niveaus

| Niveau | Functies |
| --- | --- |
| `read` | `list_orders`, `list_orders_with_lines`, `get_order`, `get_order_lines`, `get_order_line_fields`, `get_order_line_values`, `list_order_notes`, `list_order_refunds`, `list_order_statuses`, `list_products`, `get_product`, `list_product_reviews`, `list_brands`, `list_product_categories`, `list_product_tags`, `list_shipping_classes`, `get_product_category`, `sales_report`, `top_sellers`, `list_customers`, `list_shipping_options`, `get_seo`, `list_custom_requests_overview`, `get_dispatch_plan`, `list_maker_fees`, `list_order_sources`, `get_quote`, `list_posts`, `get_post`, `list_ai_visits`, en voor Apps (API) `list_orders_with_names`, `get_order_fields`, `list_orders_with_fields` en `list_custom_requests` |
| `write` | `create_order`, `create_quote`, `update_order`, `set_order_fields`, `set_order_maker`, `set_seo`, `set_dispatch_date`, `update_order_status`, `add_order_note`, `update_product`, `update_product_content`, `set_product_identifiers`, `update_product_details`, `update_product_image_alt`, `set_product_images`, `save_post`, `publish_post` en voor Apps (API) `create_product_category` en `update_product_category` |
| `admin` | `delete_product` (met bevestiging) |

## Een bestelling klaarzetten

`create_order` maakt een bestelling als **concept**: status *Wacht op betaling* (`pending`), niet betaald. Een eigen conceptstatus van de shop kan ook, zie *Herkomst en eigen statussen*.

- **Er gaat niets naar de klant.** WooCommerce stuurt de klant pas een e-mail als de status daarna verandert, bijvoorbeeld naar *In behandeling* of *In de wacht* (`update_order_status`), of als je in WooCommerce zelf de factuur of betaallink verstuurt. Een plugin in de shop kan daarvan afwijken; probeer het de eerste keer met een bestelling op je eigen naam.
- **De voorraad** verandert pas als de bestelling doorgaat, niet bij het concept.
- **De klant** geef je op met `customer_id` (uit `list_customers`). Adres, e-mail en telefoon neemt de code dan zelf over uit WooCommerce en zet ze op de bestelling; ze gaan niet naar de AI. Voor een nieuwe klant geeft de gebruiker de gegevens zelf mee (`billing`). Met `customer_id` mag `billing.email` alleen het e-mailadres van die klant zijn; een ander adres geeft `invalid_input`, voordat er iets is aangemaakt. Moet het adres op één concept toch anders zijn, dan kan dat met `update_order`; de bevestiging toont het nieuwe adres.
- **Eigen prijs** (`price` per regel) heeft dezelfde vorm als de prijzen in de shop: staat de shop op prijzen inclusief btw, dan is de eigen prijs ook inclusief btw. De code rekent hem om met het btw-tarief dat WooCommerce zelf op de regel zette.
- **Korting**: een percentage op de hele bestelling of per regel (`discount_percent`), of een bestaande kortingscode uit WooCommerce (`coupon_code`). Niet allebei tegelijk: bij een kortingscode rekent WooCommerce de regels zelf opnieuw door.
- **Verzending**: `shipping_method` met de methode, de naam en de kosten exclusief btw. `list_shipping_options` toont de zones met hun methoden en kosten.
- Het antwoord bevat de regels, de btw, het totaal inclusief btw en de betaallink, zonder gegevens van de klant.

Zijn er eigen prijzen of een korting, dan doet `create_order` twee verzoeken: eerst de bestelling met de prijzen uit de shop, dan de aangepaste regels. Mislukt het tweede, dan staat het concept er wel, met de prijzen van de shop: Tailr Core meldt dat de bestelling al is aangemaakt, en je zet de prijzen erop met `update_order`. Tailr Core weigert dezelfde aanroep een tweede keer, zodat er geen dubbele bestelling komt.

## Een concept aanpassen

`update_order` wijzigt prijs, aantal en korting per regel, de kortingscode, de verzendmethode, de klantgegevens (`billing`, `shipping`: alleen de meegegeven velden) en de opmerking van de klant (`customer_note`). Klantgegevens komen niet terug in het antwoord; `klantgegevens_gezet` noemt alleen welke velden zijn gezet. Geef je `billing` zonder `shipping`, dan wordt het factuuradres ook het verzendadres als de bestelling zeker nog geen verzendadres heeft: in het antwoord van WooCommerce op de wijziging zijn alle velden ervan er, en leeg. Dan volgt een tweede `PUT`. Is het niet zeker (er staat alleen een naam of land, of er ontbreekt een veld), dan blijft het verzendadres staan en meldt `waarschuwingen` dat. Aanpassen kan alleen zolang de bestelling op `pending` of `on-hold` staat, net als in WooCommerce zelf, of op een ingestelde conceptstatus: daarna is er betaald. Producten toevoegen of weghalen kan niet; maak dan een nieuw concept en annuleer het oude.

Verandert er iets aan regels, korting of verzendmethode, dan moet `get_order_lines` de gegevens geven waarmee wordt gerekend (zoals `line_quantity` en `line_subtotal`). Ontbreekt er een, bijvoorbeeld omdat de beheerder dat veld verbergt, dan geeft de functie `connection_misconfigured` met de naam van het veld en schrijft zij niets. Voor velden op een regel (`set_order_fields`, `set_order_maker`) geldt dat voor `line_id`, `line_product_id` en `line_variation_id`.

## Terugbetalingen

`list_order_refunds` toont de terugbetalingen bij één bestelling: datum, bedrag, reden, of de betaling via de betaalprovider is teruggeboekt, en per artikel het aantal en bedrag (negatief), met de btw. Teruggestorte verzendkosten staan in `shipping_lines` (recente WooCommerce-versies). Handig om een creditnota in de boekhouding klaar te zetten, bijvoorbeeld met `create_sales_credit_note_draft` van de Exact-koppeling. WooCommerce rekent met meer decimalen dan een boekhouding: een cent verschil met de creditnota is normaal.

## Notities

`list_order_notes` toont de notities bij één bestelling, nieuwste eerst en hooguit 50: datum, tekst en of de klant de notitie ook kreeg (`voor_klant`). WooCommerce en plugins zetten hier statuswijzigingen en betalingen, en een verzendplugin vaak het zendingnummer of de track-en-trace-link. Met `type` kies je alleen de notities voor de klant (`customer`) of alleen de interne (`internal`). De naam van wie de notitie schreef komt niet mee. De tekst is vrije tekst en kan gegevens van de klant bevatten: de AI krijgt een schuilnaam en kan de echte tekst alleen opvragen als de beheerder dat toestaat (standaard: elke keer vragen); een App (API) krijgt de tekst zoals hij is. Alle notities van één bestelling tellen als één persoon.

## Herkomst en eigen statussen

- `list_orders` toont de **herkomst** van een bestelling (`created_via` in WooCommerce): bijvoorbeeld `checkout`, `admin`, `rest-api`, of de naam die een marktplaatskoppeling zet.
- Shops hebben vaak **eigen statussen** van plugins. `list_orders` en `update_order_status` accepteren ze; `list_order_statuses` toont welke er zijn, met het aantal bestellingen. Een plugin kan een status weigeren of terugzetten: de status in het antwoord is wat er echt staat.
- **Een concept in een eigen status.** Heeft de shop een status voor concepten of offertes, zet die dan bij de koppeling in **Conceptstatussen** (`DRAFT_STATUSES`, bijv. `offerte`). `create_order` kan een concept dan in die status zetten (`status`) en `update_order` mag het daar aanpassen. Zet er alleen statussen in waarbij de shop de klant niets stuurt en waarbij nog niet betaald is.

## Eigen velden van de shop

Plugins zetten eigen gegevens op een bestelling of op een regel: wie het product maakt, een verzenddag, het factuurnummer uit de boekhouding. Standaard ziet de AI die niet. Met de instelling **Eigen velden** (`EXTRA_FIELDS`) kiest de beheerder per koppeling welke velden de AI en apps zien, en welke ze mogen zetten:

```json
{
  "order": [
    { "key": "_maker", "name": "maker", "label": "Maker", "write": true, "values": ["Ann", "Bob"] },
    { "key": "_invoice_number", "name": "factuurnummer" }
  ],
  "line": [
    { "key": "_item_maker", "name": "maker", "write": true, "values": ["Ann", "Bob"] }
  ]
}
```

| Veld | Wat |
| --- | --- |
| `key` | De meta-sleutel in WooCommerce, precies zoals de plugin hem opslaat |
| `name` | De naam voor de AI: kleine letters, cijfers en `_` |
| `label` | Optioneel, een leesbare naam |
| `write` | `true` = de AI mag het veld zetten. Weglaten = alleen lezen |
| `values` | Optioneel, de toegestane waarden bij het zetten. Zonder lijst mag elke korte tekst |

`order` zijn velden op de bestelling, `line` velden op een regel. Hooguit 30 per soort.

- `get_order_line_fields` toont de velden op de regels van één bestelling, en welke velden er zijn (ook op de bestelling zelf). De AI ziet de waarden van velden op de bestelling zelf niet. De functie leest via `get_order_line_values`, dat alleen de regels met hun velden ophaalt; geef een rol of app met losse functies dus allebei. `get_order` geeft deze velden niet meer. Een veld dat hier niet is ingesteld kan via `get_order_line_values` toch bij de AI komen: heeft je shop persoonsgegevens op regels staan (een naam of tekst van de klant), zet beide functies dan uit voor de AI.
- `create_order`, `set_order_fields` en `set_order_maker` geven in `velden` alleen terug wat die aanroep heeft gezet, met de waarde die de shop daarna heeft. `update_order` geeft geen eigen velden terug. Dat geldt ook voor apps; alle velden lezen kan met `get_order_fields`.
- `get_order_fields` toont ook de velden op de bestelling zelf. Alleen voor dashboards, tools en apps (API).
- `list_orders_with_fields` (ook alleen API) geeft dat voor een hele lijst bestellingen in één aanroep per pagina: de eigen velden, de regels met bedragen, btw en productfoto (`afbeelding`), de verzendmethode (`verzending`, bijv. `local_pickup` voor afhalen), en de datums van betalen en afronden (`betaald`, `afgerond`), zonder klantgegevens. Dezelfde filters als `list_orders` (`status` mag meerdere statussen met komma's bevatten); `meer` zegt of er een volgende pagina is. Bedoeld voor een planning of rapport, in plaats van `get_order_fields` of `get_order` per bestelling.
- `set_order_fields` zet schrijfbare velden, bij elke status. Bedragen en aantallen veranderen niet. WooCommerce rekent de bestelling wel opnieuw door als er velden op regels worden gezet, en een plugin kan op de nieuwe waarde reageren; verandert daardoor het totaal of de status, dan staat dat in het antwoord.
- `set_order_maker` zet alleen het veld `maker` (op de bestelling en/of op regels), verder hetzelfde als `set_order_fields`. Bedoeld voor een app of rol die alleen de maker mag zetten: geef die het niveau *read* op de koppeling en een *altijd wel* op `set_order_maker` (vanaf Tailr Core met #476). Met dat *altijd wel* werkt een app direct; doet de AI het, dan vraagt Tailr Core bevestiging. Hetzelfde geldt voor `set_dispatch_date`. De functie werkt de bestelling bij met `POST /orders/<id>`, niet met `PUT`: `PUT /orders/<id>` is het verzoek van `update_order_status`, en dan zou ook dat recht nodig zijn.
- `create_order` kan de velden meteen meegeven (`fields`, en `fields` per regel). Ze worden gezet nadat de bestelling is aangemaakt, zodat een plugin die bij een nieuwe bestelling zelf een standaardwaarde zet, ze niet overschrijft.
- **Zet hier geen velden met persoonsgegevens in.** Wat je instelt gaat ongefilterd naar de AI.
- Een fout in de JSON geeft bij deze functies `connection_misconfigured`, met wat er niet klopt.

## Titel en omschrijving voor Google, en maatwerkaanvragen (plug-in van de shop)

`get_seo`, `set_seo`, `list_custom_requests` en `list_custom_requests_overview` gebruiken geen route van WooCommerce zelf, maar twee routes die een plug-in van de shop toevoegt onder `wc/v3/kph/`. Alleen onder `wc/` meldt WooCommerce een verzoek met de REST-sleutel aan als de gebruiker van die sleutel; een sleutel met alleen leesrecht kan daar dus ook niet schrijven. Zonder die plug-in geven de functies `not_found`. De eerste shop met deze plug-in is Krabpalenvanhout.nl (KPH SEO 0.2.0); een andere shop kan dezelfde routes bouwen:

- `GET /kph/seo?path=/product/naam/` of `?type=post|term&id=N`: `{ type, id, soort, naam, url, pad, nu: { titel, omschrijving }, velden: { titel: { eigen, bron, rank_math }, omschrijving: { … } } }`. `bron` is `eigen`, `rank_math` of `sjabloon`. Rechten: `edit_post` of `edit_term` voor die pagina.
- `POST /kph/seo` met dezelfde aanwijzing en `title` en/of `description` (`""` haalt de eigen waarde weg; hooguit 180 en 500 tekens). Geeft hetzelfde, plus `was` (wat de site eerst toonde) en `gewijzigd`.
- `GET /kph/maatwerk?page=&per_page=&status=publish|trash|any`: `{ aanvragen: [{ id, datum, status, basis, plaatsing, levering, afmetingen: { lengte, breedte, hoogte }, katten, gewicht_kg, wensen, bestanden, mail_verstuurd, beheer_url }], totaal, paginas }`. Rechten: `edit_others_posts`. Zonder naam, e-mail, telefoon en adres; in `wensen` vervangt de route e-mailadressen, telefoonnummers en postcodes.

`list_custom_requests` is er alleen voor Apps (API) en geeft per aanvraag ook de `wensen`. De AI gebruikt `list_custom_requests_overview`: dezelfde aanvragen zonder `wensen` en `mail_verstuurd`, met per veld een lijst (plaats n hoort bij aanvraag n). Omdat beide hetzelfde adres opvragen, heeft een app met alleen losse functies ze allebei nodig.

`list_custom_requests` geeft sinds 0.2.0 ook `herkomst` (`{ type, bron, medium }` of null), uit KPH SEO 0.4.1 en kph-maatwerk 1.2.0. Hij neemt alleen deze velden over, ook als de route meer zou geven. `set_seo` zet de tekst meteen live; laat de gebruiker hem eerst zien.

## FAQ bij een pagina, product of categorie (plug-in van de shop)

Sinds 0.18.0 (KPH SEO 0.5.0) doen `get_seo` en `set_seo` ook de eigen FAQ van een pagina, bericht, product of productcategorie. De shop zet die als `FAQPage`-schema op de pagina en, als `faq_tonen` aan staat, zichtbaar onder de inhoud (bij een categorie onder de producten). Een eigen FAQ gaat vóór een oude FAQ uit Rank Math.

- `GET /kph/seo` geeft daarnaast `faq: { vragen: [{ vraag, antwoord }], tonen, bron, rank_math: [{ vraag, antwoord }], max }`, of `faq: null` bij een categorie van de blog. `bron` is `eigen`, `rank_math` of `geen`: waar het schema de vragen nu vandaan haalt.
- `POST /kph/seo` neemt ook `faq` (de hele lijst, hooguit 20; `[]` haalt hem weg) en `faq_tonen` (true/false). Een antwoord mag eenvoudige HTML hebben (p, br, ul, ol, li, strong, em, a); de route filtert de rest weg. `set_seo` vraagt `faq` als `[{ question, answer }]` en zet die om.

Google wil dat FAQ-schema ook op de pagina te lezen is: zet `faq_visible` aan, tenzij de vragen al in de tekst staan.

## Blogberichten (plug-in van de shop)

`list_posts`, `get_post`, `save_post` en `publish_post` gebruiken de route `wc/v3/kph/berichten` van dezelfde plug-in (bij Krabpalenvanhout.nl: KPH SEO 0.5.0). Zonder die plug-in geven ze `not_found`. Het gaat om berichten van WordPress (posttype `post`, de blog), niet om pagina's of producten.

- `GET /kph/berichten?page=&per_page=&status=publish|draft|future|pending|private|any&categorie=&zoek=&bron=werkplek`: `{ berichten: [{ id, titel, slug, status, datum, datum_gmt, gewijzigd, link, samenvatting, samenvatting_eigen, categorieen: [{ id, naam, slug }], afbeelding: { id, url, alt } | null, bron: { naam, id } | null }], totaal, paginas }`. Rechten: `edit_posts`, per bericht `edit_post`.
- `GET /kph/berichten/<id>`: hetzelfde, plus `inhoud` (HTML), `seo: { titel, omschrijving }` (de eigen waarden), `faq: { vragen, tonen }` en `beheer_url`.
- `POST /kph/berichten` (nieuw) of `POST /kph/berichten/<id>` (bijwerken) met `titel`, `inhoud`, `samenvatting`, `slug`, `categorieen` (ids), `afbeelding_id` of `afbeelding_url` (uit de eigen mediabibliotheek; 0 of `""` = weg), `status` (`draft` of `future`), `datum` (ISO 8601, alleen bij `future`), `seo_titel`, `seo_omschrijving`, `faq`, `faq_tonen` en `werkplek_id`. Geeft het bericht zoals `GET`, plus `aangemaakt` en `bestaand`. De route publiceert nooit: `publish` kan hier niet, en een gepubliceerd bericht weigert hij (409). Een nieuw bericht met een `werkplek_id` die al bestaat geeft dat bericht terug (`bestaand: true`) zonder iets te wijzigen. Rechten: `edit_posts` (nieuw) of `edit_post` (bijwerken), en `publish_posts` voor `future`.
- `POST /kph/berichten/<id>/publiceren` met `{ bevestigd: true }`: publiceert een concept of ingepland bericht nu (de datum wordt nu). Al gepubliceerd: `al_gepubliceerd: true`, niets veranderd. Rechten: `edit_post` en `publish_posts`.

Publiceren is bewust een aparte functie (`publish_post`, niveau *write*, met `confirm: true`): de beheerder kan er een eigen recht op zetten, los van `save_post`, en de AI vraagt altijd bevestiging in Tailr Core. In titel, tekst en antwoorden mag alleen gewone opmaak, afbeeldingen en links; scripts, formulieren en ingesloten vensters worden geweigerd. Let op: een ingepland bericht (`future`) publiceert WordPress zelf op de datum; wie dat niet wil, geeft `save_post` met `status: "future"` dezelfde bevestiging of geen recht.

## Opgevraagd door AI (plug-in van de shop)

`list_ai_visits` gebruikt de route `GET /kph/ai-bezoek?from=&to=[&soort=][&pad=][&groep=dag_pad|pad|dag]` (KPH SEO 0.5.0). De plug-in telt per dag welke AI-bezoeker (herkend aan de user-agent: ChatGPT-User, OAI-SearchBot, GPTBot, Claude-User, Claude-SearchBot, ClaudeBot, Perplexity-User, PerplexityBot, MistralAI-User, DuckAssistBot) welke pagina ophaalde: alleen datum, soort, pad zonder querystring en aantal, geen IP-adres. Hij bewaart 400 dagen. Zoekmachines zoals Googlebot en Bingbot tellen niet mee; Google-Extended is geen eigen bezoeker en dus niet te zien. Wat een cache vóór WordPress beantwoordt, en bestanden die de webserver zelf geeft (robots.txt, llms.txt), tellen niet mee.

Antwoord: `{ from, to, groep, rijen: [{ dag?, soort, pad?, aantal, dagen?, laatst?, paginas? }], afgekapt, totaal, per_soort, soorten: [{ soort, herkend_aan, dienst, doel }], sinds, bewaard_dagen }`. Hooguit 400 dagen en 5000 rijen. Rechten: `edit_others_posts`.

## Verzenddag, makersvergoeding en herkomst (plug-in van de shop)

`get_dispatch_plan`, `set_dispatch_date`, `list_maker_fees` en `list_order_sources` gebruiken, net als de functies hierboven, routes van een plug-in van de shop onder `wc/v3/kph/` (bij Krabpalenvanhout.nl: KPH Werkplek-API 0.1.0, bovenop de verzendplanning en de makersvergoeding van de shop). Zonder die plug-in geven ze `not_found`.

- `GET /kph/planning?order_id=N`: `{ order_id, status, eligible, revision, units: [{ key, item, unit, name, maker, date, slot, mismatch }] }`. Eén regel per stuk; `date` en `slot` zijn leeg zolang het stuk niet is ingepland. Rechten: `edit_shop_orders` voor die bestelling.
- `POST /kph/planning` met `{ order_id, date, revision }`: alle stukken op die dag, elk bij zijn eigen maker. De verzendplanning van de shop controleert de rest (status, revisie, datum niet in het verleden, maker per stuk) en geeft bij een weigering 400 met de reden. Antwoord: hetzelfde als `GET`.
- `GET /kph/vergoeding?from=&to=[&maker=]`: `{ from, to, maker, rijen: [{ order_id, afgerond, besteld, maker, product, aantal, prijs, vergoeding, vergoeding_totaal }], totaal }`, met dezelfde regels als het rapport van de shop. Hooguit 366 dagen. Rechten: `edit_shop_orders`.

- `GET /kph/herkomst?from=&to=` (sinds KPH Werkplek-API 0.2.0, voor `list_order_sources`): `{ from, to, bestellingen: [{ order_id, datum, status, totaal, via, type, bron, medium }] }`. `type`, `bron` en `medium` komen uit de herkomst die WooCommerce bij het afrekenen bewaart (meta `_wc_order_attribution_*`); null als die er niet is. Hooguit 366 dagen. Rechten: `edit_shop_orders`.

De functies nemen alleen deze velden over. `set_dispatch_date` stuurt de klant niets; de shop zet de status op *Ingepland* (`kph-planned`) als alle stukken een dag hebben.

## Offertes op maat (plug-in van de shop)

`create_quote` en `get_quote` gebruiken de route `wc/v3/kph/offerte` van dezelfde plug-in (bij Krabpalenvanhout.nl: KPH Werkplek-API 0.3.0, bovenop de offerteplugin KPH Quotes). Zonder die plug-in geven ze `not_found`.

- `POST /kph/offerte` met `{ email, description, total, delivery, operation_id }`: een onbetaalde bestelling van het maatwerkproduct van de shop, met de omschrijving op de regel, precies dit totaal inclusief btw, een verzendregel van 0 euro voor ophalen (`pickup`) of bezorgen (`delivery`), de offertestatus van de shop en de markering waardoor de klant op de betaalpagina zelf zijn adres invult. Er gaat geen e-mail uit. Dezelfde `operation_id` geeft altijd dezelfde offerte terug (`bestaand: true`); komen twee verzoeken tegelijk, dan geeft het tweede 409. Rechten: `edit_shop_orders`.
- `GET /kph/offerte?order_id=N` of `?operation_id=X`: dezelfde gegevens, alleen voor bestellingen die als offerte zijn gemaakt. Rechten: `edit_shop_orders` voor die bestelling.
- Antwoord: `{ order_id, nummer, status, totaal, btw, valuta, levering, omschrijving, aangemaakt, betaald, betaalbaar, betaallink }`; `betaallink` alleen zolang er betaald kan worden. Geen e-mailadres of andere klantgegevens.

`create_quote` geeft het e-mailadres van de klant door aan de shop, maar niet terug. Tailr Core weigert precies dezelfde aanroep een tweede keer (`duplicate_run`); ging het antwoord verloren, zoek de offerte dan met `get_quote` en dezelfde `operation_id`.

## Productgegevens: koppelingen en marketing

Sinds 0.20.0 is `get_product` een code-functie. Hij geeft de gewone velden van WooCommerce zoals voorheen, zonder ruwe `meta_data`, en daarnaast benoemde velden uit een vaste lijst. Wat de shop niet heeft, ontbreekt.

| Veld | Bron |
| --- | --- |
| `upsell_ids`, `cross_sell_ids` | WooCommerce; lijsten van `{ id, name, status }` (namen in één extra verzoek `GET /products?include=…`) |
| `global_unique_id` | WooCommerce 9.2+: GTIN, EAN, UPC of ISBN |
| `brands` | WooCommerce 9.6+ (Merken): `[{ id, name, slug }]` |
| `subtitle` | meta `_product_subtitle` |
| `specs` | eigenschappentabel van de shop: `_kph_specs_order`, `_kph_specs_dimension_label`, `_kph_specs_note` |
| `visual_upsells` | plug-in Visual Upsells: `extras` uit `_wcvu_extra_product_ids`, `alternatives` uit `_wcvu_similar_product_ids`, met naam |
| `maker` | makersvergoeding van de shop: `default_maker`, `fee_type`, `fee_value` uit `_kph_default_maker`, `_kph_maker_fee_type`, `_kph_maker_fee_value` |
| `mapped_to_product` | `_kph_mapped_to_product`: dit product is een verborgen plaatsvervanger (bijv. voor bol) van het product `{ id, name, status }` |
| `google` | Google for WooCommerce, zie hieronder |

Google for WooCommerce bewaart zijn productvelden als meta `_wc_gla_<kenmerk>`: `gtin`, `mpn`, `brand`, `condition`, `gender`, `size`, `sizeSystem`, `sizeType`, `color`, `material`, `pattern`, `ageGroup`, `multipack`, `isBundle`, `availabilityDate` en `adult`. `get_product` geeft ze in `google.attributes` (met `_` in de naam, bijv. `size_system`), alleen de ingevulde. `google.visibility` komt uit `_wc_gla_visibility`: `sync-and-show` (naar Google) of `dont-sync-and-show` (niet naar Google); `null` = niet ingesteld op dit product; dan geldt de standaard van de plug-in. `google.sync_status` en `google.mc_status` zijn de stand van de laatste synchronisatie en de status in Merchant Center, zoals de plug-in die bewaart. Niet: de foutmeldingen, de ids bij Google en de interne tijdstempels van de plug-in. Een waarde die de plug-in pas bij het versturen bepaalt (uit zijn eigen koppelregels voor kenmerken of de instellingen van de winkel) staat niet in de meta en is hier niet te zien; wat Google echt kreeg, toont de Merchant Center-koppeling.

Geen ruwe meta: velden van andere plug-ins (zoals `bol_*` van een oude bol-plug-in of de interne velden van Rank Math) komen niet mee.

`list_products` geeft de ids van upsells en cross-sells, de GTIN (`global_unique_id`) en de namen van de merken (`merken`), zonder extra verzoeken.

## Productteksten aanpassen

Sinds 0.21.0 past `update_product_content` de teksten van één product aan: `name`, `description` en `short_description` (HTML) en `subtitle` (meta `_product_subtitle`). Alleen meegegeven velden gaan naar de shop; `""` maakt een veld leeg (niet bij `name`), weglaten laat het staan. Andere meta schrijft de functie nooit.

Eén verzoek: `POST /products/<id>`. WooCommerce werkt een product met POST net zo bij als met PUT. Bewust POST: `PUT /products/{id}` is het verzoek van `update_product` (prijs, voorraad, status), en een verzoek volgt het recht van de functie die het declareert. Wie alleen teksten mag aanpassen, heeft dat recht zo niet nodig.

Antwoord: `{ id, name, description, short_description, subtitle, date_modified }`, zoals het product daarna in de winkel staat. `subtitle` is `null` als het product geen ondertitel heeft.

## Productgegevens schrijven

Sinds 0.27.0 schrijft `update_product_details` ook prijs, actie, status, voorraad, categorieën, tags, verzendklasse, slug en sku, en leest elk veld terug (`source_error` met de afwijkende velden). `list_shipping_options` geeft alleen zones en methoden, daarom is er `list_shipping_classes`.

Sinds 0.24.0 schrijft `update_product_details` de gegevens die `get_product` leest en `update_product` niet kan. Alleen meegegeven velden veranderen; `""` of `[]` maakt leeg.

| Invoer | |
| --- | --- |
| `id` | verplicht: het product |
| `weight` | tekst met een punt, bijv. `"20"` (het REST-schema wil tekst, geen getal) |
| `dimensions` | `{ length, width, height }`, elk tekst; ontbrekende maten blijven staan |
| `stock_status` | `instock`, `outofstock` of `onbackorder`. Niet bij een product dat voorraad bijhoudt (`manage_stock`): dan volgt WooCommerce de aantallen en geeft de functie `invalid_input` (gebruik `update_product`) |
| `attributes` | de HELE lijst: `[{ name, options: [tekst], visible?, variation?, id? }]`. Vervangt alle eigenschappen. Een bestaande (op naam of id) behoudt haar id en `variation`; de volgorde van de lijst is de volgorde in de winkel. Een globale eigenschap (id > 0) neemt termnamen als `options`; een nieuwe naam zonder id wordt een eigen eigenschap van het product |
| `regular_price`, `sale_price` | tekst met een punt. `regular_price` mag niet leeg; `sale_price: ""` haalt de actie weg |
| `date_on_sale_from`, `date_on_sale_to` | ISO-datum (`"2026-12-20"`); `null` haalt de datum weg |
| `status`, `catalog_visibility`, `featured` | `publish`/`draft`/`pending`/`private`; `visible`/`catalog`/`search`/`hidden`; boolean |
| `manage_stock`, `stock_quantity`, `backorders` | boolean; geheel getal (alleen met `manage_stock` aan); `no`/`notify`/`yes`. `stock_status` meegeven bij een product met voorraad is `invalid_input`, tenzij `manage_stock: false` in dezelfde aanroep |
| `categories`, `tags` | lijsten met ids (`list_product_categories`, `list_product_tags`); vervangen de hele lijst. Categorieën: minstens één |
| `shipping_class` | slug uit `list_shipping_classes`; `""` = geen. Een onbekende slug is `invalid_input` |
| `slug`, `sku` | URL-naam en artikelnummer. Een `sku` van een ander product is `invalid_input` voordat er iets is geschreven |
| `specs` | `{ order: [rijsleutels], dimension_label, note }`, elk deel apart |
| `upsell_ids`, `cross_sell_ids` | lijsten met product-ids, in volgorde |
| `visual_upsells` | `{ extras: [ids], alternatives: [ids] }`, elk deel apart; een product staat niet in beide |

Vormen van het REST-schema (`get_item_schema` in `class-wc-rest-products-v2-controller.php`, WooCommerce 11.3.2): `weight` en de maten zijn tekst, `upsell_ids` en `cross_sell_ids` lijsten van gehele getallen, `attributes` objecten met `id`, `name`, `position`, `visible`, `variation` en `options` (lijst teksten). De nagebootste winkel in `tests/woocommerce.test.mts` weigert een andere vorm met 400, net als de echte.

`specs` en `visual_upsells` zijn geen REST-velden maar meta van de winkel (`_kph_specs_order`, `_kph_specs_dimension_label`, `_kph_specs_note`, `_wcvu_extra_product_ids`, `_wcvu_similar_product_ids`, zie hierboven). Ze gaan via `meta_data: [{ key, value }]`, de gewone WooCommerce-route; een winkelplug-inroute is niet nodig. De opslagvorm van een bestaande waarde (lijst of tekst met komma's, ids als tekst of getal) wordt nagebootst. Bestaat de meta nog niet, dan is de standaard een lijst, met ids als tekst.

Verzoeken: één `GET /products/<id>` (huidige eigenschappen en meta), bij `sku` of `shipping_class` één controle vooraf (`GET /products?sku=`, `GET /products/shipping_classes`), één `POST /products/<id>` (bewust POST: `PUT` is het verzoek van `update_product`), één `GET` om terug te lezen. Wat de winkel niet heeft overgenomen geeft `source_error` met de velden die afwijken; andere velden kunnen dan wel zijn opgeslagen.

Antwoord: `{ id, weight, dimensions, stock_status, regular_price, sale_price, date_on_sale_from, date_on_sale_to, status, catalog_visibility, featured, manage_stock, stock_quantity, backorders, categories, tags, shipping_class, slug, sku, attributes, upsell_ids, cross_sell_ids, specs, visual_upsells, date_modified }` zoals ze daarna in de winkel staan.

## GTIN en merk van een product

Sinds 0.22.0 zet `set_product_identifiers` van één product de GTIN en/of het merk. Google for WooCommerce en Google Shopping lezen de GTIN uit `global_unique_id`.

| Invoer | |
| --- | --- |
| `id` | verplicht: het product |
| `gtin` | tekst van 8, 12, 13 of 14 cijfers (EAN-8, UPC-A, EAN-13, GTIN-14) met geldig GS1-controlecijfer; spaties eromheen vallen weg. `""` maakt hem leeg |
| `brand` | naam of slug van een bestaand merk (hoofdletters maken niet uit), of zijn id als getal of cijfers. Het product krijgt precies dat ene merk; `""` haalt alle merken weg |
| `create_brand` | `true`: een merknaam die nog niet bestaat aanmaken. Zonder dit geeft een onbekende naam `not_found` en verandert er niets |

Weglaten laat een veld staan; geef minstens `gtin` of `brand`. Heeft een ander product (of variatie) dezelfde GTIN, dan weigert WooCommerce de hele wijziging: `conflict`, er verandert niets. Hebben twee merken dezelfde naam, dan vraagt de functie om het id.

Verzoeken: eerst het merk opzoeken (`GET /products/brands?search=…`, en vindt dat niets de hele lijst, want WordPress bewaart `&` als `&amp;`; of `GET /products/brands/<id>`), alleen met `create_brand` aanmaken (`POST /products/brands`), daarna één `POST /products/<id>` met alleen `global_unique_id` en/of `brands`. Bewust POST, net als bij `update_product_content`: `PUT /products/{id}` is het verzoek van `update_product`, en een verzoek volgt het recht van de functie die het declareert. Andere velden en meta schrijft de functie niet.

Antwoord: `{ id, gtin, brands: [{ id, name, slug }], date_modified }`, zoals het product daarna in de winkel staat. `gtin` is `null` als het product geen GTIN heeft. Neemt de winkel het merk niet over (bijv. zonder Merken), dan volgt `source_error` met de stand van dat moment.

`list_brands` geeft de merken van de winkel op naam: `{ brands: [{ id, name, slug, count }], complete }`, met `count` het aantal producten. Optioneel `search` (naam of slug bevat). Een winkel zonder Merken (WooCommerce ouder dan 9.6) geeft `not_found`.

## Productreviews

Sinds 0.23.0 geeft `list_product_reviews` de productreviews uit de eigen winkel (`GET /products/reviews`), nieuwste eerst. Per review: `{ id, product_id, product_name, rating, review, date_created, verified, status }`. `review` is de tekst zonder HTML; `verified` = geverifieerde koper. Naam, e-mailadres en avatar van de schrijver laat de functie altijd weg, ook als de winkel ze geeft.

Invoer: `product` (een lijst product-ids, hooguit 100; weglaten = alle producten), `status` (`approved`, standaard, wat op de site staat; `hold`, `spam`, `trash` of `all`), `per_page` (1-100, standaard 20) en `page`. Het antwoord geeft ook `total` en `total_pages` uit de koppen `X-WP-Total` en `X-WP-TotalPages` (null als de winkel ze niet meldt) en `complete` (false = er is een volgende pagina).

## Productfoto's: afmetingen en alt-tekst (plug-in van de shop)

Sinds 0.23.0 geeft `get_product` per foto in `images` ook `width` en `height` (px, van het origineel), `mime_type` en `filesize` (bytes), en zet `update_product_image_alt` de alt-tekst van foto's van één product. WooCommerce zelf geeft geen afmetingen, en WordPress' eigen `/wp/v2/media` is met een WooCommerce-sleutel niet bereikbaar (alleen onder `wc/` meldt WooCommerce de sleutel aan). Beide gebruiken daarom de route `wc/v3/kph/productfotos` van een plug-in van de shop. Zonder die route zijn de vier velden in `get_product` `null` (met een `toelichting`) en geeft `update_product_image_alt` `not_found`.

- `GET /kph/productfotos?product_id=N`: `{ product_id, fotos: [{ id, rol, src, alt, breedte, hoogte, mime_type, bestandsgrootte }] }`, de hoofdfoto (`rol: "hoofdfoto"`) en de galerij (`"galerij"`) in de volgorde van de winkel. `breedte`, `hoogte` en `bestandsgrootte` komen uit `wp_get_attachment_metadata`: het volledige bestand dat `src` toont, niet een verkleinde versie uit `srcset`. Rechten: `edit_post` voor dat product.
- `POST /kph/productfotos` met `{ product_id, fotos: [{ id, alt }] }`: controleert eerst dat elk id de hoofdfoto of een galerijfoto van dat product is (anders 400 en niets geschreven), en zet dan alleen `_wp_attachment_image_alt` van die bijlagen. Geeft hetzelfde als `GET`. Rechten: `edit_post` voor het product.

`update_product_image_alt` vraagt `{ id, images: [{ id, alt }] }` (hooguit 50 foto's; alt hooguit 300 tekens op één regel, `""` maakt hem leeg). Hij leest eerst de foto's van het product (`GET /products/<id>`) en weigert een id dat er niet bij hoort voordat er iets wordt geschreven. Daarna één `POST /kph/productfotos` en opnieuw `GET /products/<id>`. Antwoord: `{ id, images: [{ id, src, alt }], updated }`, alle foto's zoals ze daarna in de winkel staan. Bewust nooit `PUT` of `POST /products/<id>` met `images`: dat vervangt de hele lijst foto's.

## Productfoto's zetten: toevoegen, volgorde en weghalen

Sinds 0.28.0 zet `set_product_images` de foto's van één product. Dit gaat via WooCommerce zelf, zonder plug-in van de shop. Invoer: `id` (het product) en `images`, de volledige lijst in de nieuwe volgorde (hooguit 30). De eerste foto is de hoofdfoto, de rest de galerij. Elk item is:

- `{ id }`: een foto die het product al heeft (id zoals in `images` van `get_product`). Een id dat niet bij dit product hoort, geeft `invalid_input` voordat er iets wordt geschreven.
- `{ src, alt? }`: een nieuwe foto. De winkel haalt het bestand zelf op van `src` en zet het in de mediabibliotheek. `src` moet een openbaar `https`-adres zijn met een hostnaam: geen IP-adres, geen `localhost` of interne naam (zoals `.local` of `.internal`), geen poort en geen inlog in de URL. Hooguit 10 nieuwe foto's per aanroep; `alt` hooguit 300 tekens op één regel.

Een foto die uit de lijst wegvalt, gaat van het product af maar blijft in de mediabibliotheek. `[]` haalt alle foto's van het product. De alt-tekst van een bestaande foto verander je met `update_product_image_alt`.

De functie leest eerst het product (`GET /products/<id>`), stuurt dan één `POST /products/<id>` met `images` en leest het product opnieuw. Bewust `POST` en niet `PUT`: `PUT /products/{id}` is het verzoek van `update_product`. Weigert de winkel een foto (bijvoorbeeld omdat hij `src` niet kan ophalen), dan volgt `invalid_input` en blijven de foto's van het product zoals ze waren; een foto die de winkel in hetzelfde verzoek al had opgehaald, kan dan wel in de mediabibliotheek staan. Staan de foto's na het schrijven niet zoals gevraagd, dan volgt `source_error`. Antwoord: `{ id, images: [{ id, src, alt, position }], added, removed }`, alle foto's zoals ze daarna in de winkel staan (`position` 0 is de hoofdfoto), met de ids van de nieuwe foto's (`added`) en van de foto's die van het product af zijn (`removed`).

De controle van `src` gebeurt vooraf, zonder DNS. De winkel haalt het bestand op, niet Tailr Core, en WordPress weigert zelf ook interne adressen.

## Persoonsgegevens

De connector markeert zelf waar gegevens van mensen staan. Dat is de ondergrens: de beheerder kan per installatie alleen strenger maken.

- **Lijsten geven geen persoonsgegevens**: `list_orders`, `list_orders_with_lines` en `list_orders_with_fields` laten naam, e-mail, telefoon en adres weg.
- **Productreviews** (`list_product_reviews`) komen zonder naam, e-mailadres en avatar van de schrijver. De reviewtekst is vrije tekst en kan toch een naam bevatten.
- **Maatwerkaanvragen** (`list_custom_requests_overview`) komen zonder contactgegevens en zonder de vrije tekst. Apps lezen de `wensen` met `list_custom_requests`; die tekst is opgeschoond, maar niet gegarandeerd vrij van persoonsgegevens.
- **Opzoeken gaat één tegelijk**, met schuilnamen: `list_customers` (zoeken is verplicht, hooguit tien), `get_order` en `list_order_notes` (de tekst van een notitie).
- **Een overzicht met namen** is er alleen voor Apps (API): `list_orders_with_names`.
- **De bestelfuncties** lezen het klantrecord (`GET /customers/{id}`) in de zandbak om het adres op de bestelling te zetten, en geven het niet terug.

## Code-functies

| Functie | Mag |
| --- | --- |
| `create_order` | `POST /orders`, `PUT /orders/*`, `GET /customers/*` |
| `update_order` | `PUT /orders/*`; leest via `get_order_lines` |
| `list_shipping_options` | `GET /shipping/zones`, `GET /shipping/zones/*/methods` |
| `get_product` | `GET /products/*`, `GET /products`, `GET /kph/productfotos` |
| `list_product_reviews` | `GET /products/reviews` |
| `update_product_image_alt` | `GET /products/*`, `POST /kph/productfotos` |
| `set_product_images` | `GET /products/*`, `POST /products/*` |
| `update_product_content` | `POST /products/*` |
| `set_product_identifiers` | `POST /products/*`, `GET /products/brands`, `GET /products/brands/*`, `POST /products/brands` |
| `update_product_details` | `GET /products/*`, `GET /products`, `POST /products/*` |
| `list_brands` | `GET /products/brands` |
| `list_product_categories` | `GET /products/categories` |
| `list_product_tags` | `GET /products/tags` |
| `list_shipping_classes` | `GET /products/shipping_classes` |
| `create_product_category` | `POST /products/categories` |
| `get_product_category` | `GET /products/categories/{id}` |
| `update_product_category` | `PUT /products/categories/{id}` |

Productcategoriefuncties geven `menu_order` terug. Met `update_product_category` kan een app die waarde wijzigen.
| `list_order_statuses` | `GET /reports/orders/totals` |
| `list_order_notes` | `GET /orders/*/notes` |
| `get_order_line_fields` | geen; leest via `get_order_line_values` |
| `get_order_line_values` | `GET /orders/{id}` |
| `get_order_fields` | `GET /orders/*` |
| `list_orders_with_fields` | `GET /orders` |
| `set_order_fields` | `PUT /orders/*`; leest via `get_order_lines` |
| `set_order_maker` | `POST /orders/*`; leest via `get_order_lines` |
| `get_seo` | `GET /kph/seo` |
| `set_seo` | `POST /kph/seo` |
| `list_custom_requests`, `list_custom_requests_overview` | `GET /kph/maatwerk` |
| `get_dispatch_plan` | `GET /kph/planning` |
| `set_dispatch_date` | `POST /kph/planning` |
| `list_maker_fees` | `GET /kph/vergoeding` |
| `list_order_sources` | `GET /kph/herkomst` |
| `create_quote` | `POST /kph/offerte` |
| `get_quote` | `GET /kph/offerte` |
| `list_posts` | `GET /kph/berichten` |
| `get_post` | `GET /kph/berichten/*` |
| `save_post` | `POST /kph/berichten`, `POST /kph/berichten/*` |
| `publish_post` | `POST /kph/berichten/*/publiceren` |
| `list_ai_visits` | `GET /kph/ai-bezoek` |

De code ziet de sleutel niet: Tailr Core voegt de login toe. Bedragen worden met exacte decimalen gerekend.

Vanaf 0.30.0 kan een bevoegde app met `get_order_addresses` per bestel-ID het factuuradres, verzendadres, e-mailadres en de beschikbare telefoonnummers ophalen. Geef dit leesrecht alleen aan apps die deze gegevens nodig hebben voor de verzending. De functie is uitgesloten van chat. Voor alleen een e-mailadres en voornaam volstaat `get_order_contact`.

Sinds 0.19.0 geeft `get_order_contact` het e-mailadres en de voornaam van de klant bij één bestelling, alleen voor apps en tools (API), nooit voor de AI. Bedoeld voor een app die klantmails klaarzet (zoals de reviewvraag of een herinnering), die de gebruiker zelf verstuurt.


### Catalogusbeheer van de Werkplek (0.29.0)

`get_catalog_item` leest een gewoon product of een variant met `product_id` als ouder.
`prepare_catalog_item` reserveert een concept met een unieke, herbruikbare Werkplek-SKU.
Sla de WooCommerce-ID op vóór `update_catalog_item` de definitieve SKU wijzigt.
`update_catalog_item` laat alleen bekende handelsvelden door en leest de kaart terug.
De prijsweergave wordt apart gecontroleerd met `get_catalog_pricing_support`.
Voor actieprijzen, de landenmatrix en algemene levertijd staan bijbehorende WordPress-plug-ins in de Werkplek-integraties.
`get_store_shipping_matrix` en `set_store_shipping_matrix` lezen, testen en activeren de gecontroleerde matrix.
`get_store_lead_time` en `set_store_lead_time` lezen en zetten de algemene levertijd.
