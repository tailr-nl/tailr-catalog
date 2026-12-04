# WooCommerce

Bestellingen, producten, voorraad en omzet van een WooCommerce-webshop, via de REST API v3. Lezen, de status van een bestelling wijzigen, een notitie zetten, producten aanpassen, en een bestelling klaarzetten als concept met eigen prijzen, korting en verzendmethode.

Gebaseerd op de openbare REST API van WooCommerce; beschrijvingen zijn eigen tekst.

## Instellen

1. Maak in WordPress een REST-sleutel: *WooCommerce → Instellingen → Geavanceerd → REST API → Sleutel toevoegen*. Kies bij Rechten **Lezen**, of **Lezen/Schrijven** als de AI ook bestellingen mag aanmaken of bestellingen en producten mag wijzigen. De gebruiker van de sleutel heeft de rol Beheerder of Winkelmanager.
2. Voeg in Tailr Core de koppeling **WooCommerce** toe: het adres van de shop (https, zonder / aan het eind) en op de invulpagina de Consumer key en het Consumer secret.
3. De connector heeft code-functies. Die draaien in de zandbak van Tailr Core; je geeft daarvoor akkoord bij het toevoegen of bijwerken.
4. Tailr Core test de verbinding met *Producten opvragen* (`list_products`).
5. Geef elke rol het niveau dat past: lezen, schrijven of beheer.

## Niveaus

| Niveau | Functies |
| --- | --- |
| `read` | `list_orders`, `get_order`, `list_products`, `get_product`, `sales_report`, `top_sellers`, `list_customers`, `list_shipping_options`, en voor Apps (API) `list_orders_with_names` |
| `write` | `create_order`, `update_order`, `update_order_status`, `add_order_note`, `update_product` |
| `admin` | `delete_product` (met bevestiging) |

## Een bestelling klaarzetten

`create_order` maakt een bestelling als **concept**: status *Wacht op betaling* (`pending`), niet betaald.

- **Er gaat niets naar de klant.** WooCommerce stuurt de klant pas een e-mail als de status daarna verandert, bijvoorbeeld naar *In behandeling* of *In de wacht* (`update_order_status`), of als je in WooCommerce zelf de factuur of betaallink verstuurt. Een plugin in de shop kan daarvan afwijken; probeer het de eerste keer met een bestelling op je eigen naam.
- **De voorraad** verandert pas als de bestelling doorgaat, niet bij het concept.
- **De klant** geef je op met `customer_id` (uit `list_customers`). Adres, e-mail en telefoon neemt de code dan zelf over uit WooCommerce en zet ze op de bestelling; ze gaan niet naar de AI. Voor een nieuwe klant geeft de gebruiker de gegevens zelf mee (`billing`).
- **Eigen prijs** (`price` per regel) heeft dezelfde vorm als de prijzen in de shop: staat de shop op prijzen inclusief btw, dan is de eigen prijs ook inclusief btw. De code rekent hem om met het btw-tarief dat WooCommerce zelf op de regel zette.
- **Korting**: een percentage op de hele bestelling of per regel (`discount_percent`), of een bestaande kortingscode uit WooCommerce (`coupon_code`). Niet allebei tegelijk: bij een kortingscode rekent WooCommerce de regels zelf opnieuw door.
- **Verzending**: `shipping_method` met de methode, de naam en de kosten exclusief btw. `list_shipping_options` toont de zones met hun methoden en kosten.
- Het antwoord bevat de regels, de btw, het totaal inclusief btw en de betaallink, zonder gegevens van de klant.

Zijn er eigen prijzen of een korting, dan doet `create_order` twee verzoeken: eerst de bestelling met de prijzen uit de shop, dan de aangepaste regels. Mislukt het tweede, dan staat het concept er wel, met de prijzen van de shop: Tailr Core meldt dat de bestelling al is aangemaakt, en je zet de prijzen erop met `update_order`. Tailr Core weigert dezelfde aanroep een tweede keer, zodat er geen dubbele bestelling komt.

## Een concept aanpassen

`update_order` wijzigt prijs, aantal en korting per regel, de kortingscode en de verzendmethode. Dat kan alleen zolang de bestelling op `pending` of `on-hold` staat, net als in WooCommerce zelf: daarna is er betaald. Producten toevoegen of weghalen kan niet; maak dan een nieuw concept en annuleer het oude.

## Persoonsgegevens

De connector markeert zelf waar gegevens van mensen staan. Dat is de ondergrens: de beheerder kan per installatie alleen strenger maken.

- **Lijsten geven geen persoonsgegevens**: `list_orders` laat naam, e-mail, telefoon en adres weg.
- **Opzoeken gaat één tegelijk**, met schuilnamen: `list_customers` (zoeken is verplicht, hooguit tien) en `get_order`.
- **Een overzicht met namen** is er alleen voor Apps (API): `list_orders_with_names`.
- **De bestelfuncties** lezen het klantrecord (`GET /customers/{id}`) in de zandbak om het adres op de bestelling te zetten, en geven het niet terug.

## Code-functies

| Functie | Mag |
| --- | --- |
| `create_order` | `POST /orders`, `PUT /orders/*`, `GET /customers/*` |
| `update_order` | `GET /orders/*`, `PUT /orders/*` |
| `list_shipping_options` | `GET /shipping/zones`, `GET /shipping/zones/*/methods` |

De code ziet de sleutel niet: Tailr Core voegt de login toe. Bedragen worden met exacte decimalen gerekend.
