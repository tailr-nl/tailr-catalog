# Pinterest

Borden, eigen pins, een pin plaatsen na bevestiging, en vertoningen, opslagen en klikken per pin of voor het hele account. Gebaseerd op de openbare Pinterest API v5 (OpenAPI-beschrijving in [pinterest/api-description](https://github.com/pinterest/api-description)); alle beschrijvingen zijn eigen tekst.

## Wat je moet aanmaken

1. Een **zakelijk Pinterest-account** (gratis). Een persoonlijk account zet je om via *Instellingen → Accountbeheer*.
2. Een **app** op [developers.pinterest.com/apps](https://developers.pinterest.com/apps/) (*Connect app*), ingelogd met dat account. Pinterest beoordeelt de aanvraag; de app begint met **Trial-toegang**.
3. In de app (*Manage*): bij *Redirect URIs* het **terugkeeradres** dat Tailr Core bij deze koppeling toont (het stappenplan geeft het om te kopiëren). Noteer de **App-id** en de **App secret key**.
4. In Tailr Core: voeg de koppeling **Pinterest** toe, vul App-id en geheime sleutel in en klik op **Verbinden**. Log in bij Pinterest en geef toestemming.
5. Kies het **standaardbord** voor nieuwe pins (uit `list_boards`). Optioneel: vul **Toegestane domeinen** in (bijv. `voorbeeld.nl`), dan kan `create_pin` alleen afbeeldingen en links van de eigen winkel gebruiken.

**Trial en Standard.** Met Trial-toegang kan de app lezen, maar **geen pins plaatsen** op je echte account: Pinterest weigert `POST /pins` met 403 ("Apps with Trial access may not create Pins in production"). `create_pin` geeft dan een melding die dat zegt. Ook gelden daglimieten (zie hieronder). Voor echte pins vraag je op de pagina van de app *Standard access* aan; Pinterest vraagt een korte video waarin de app een pin plaatst.

**Sandbox.** Met de instelling *Pinterest-omgeving* kies je tussen *Echte account* en *Sandbox (testen)* (`api-sandbox.pinterest.com`). In de sandbox kan een app met Trial-toegang wel pins plaatsen; ze komen niet op je echte account. Handig om te testen en om de video voor Standard access op te nemen. Beide adressen staan vast in de connector, dus de geheime sleutel blijft staan bij wisselen. Pinterest geeft wel per omgeving een eigen login: klik na het wisselen op *Verbinden met Pinterest*. Zet de keuze terug op *Echte account* zodra Standard access is goedgekeurd.

## Rechten (scopes)

De connector vraagt alleen `boards:read`, `boards:write`, `pins:read`, `pins:write` en `user_accounts:read`. Pinterest vraagt `boards:write` naast `pins:write` voor het plaatsen van een pin; de connector maakt of wijzigt zelf geen borden. Geheime borden en pins (`*_secret`) worden niet gevraagd.

Pinterest geeft een toegangstoken van 30 dagen en een refresh token van 60 dagen, dat bij elke vernieuwing opnieuw 60 dagen geldt. Tailr Core vernieuwt zelf; wordt de koppeling 60 dagen niet gebruikt, dan log je opnieuw in.

## Functies

| Functie | Niveau | Wat |
| --- | --- | --- |
| `get_user_account` | read | Het gekoppelde account: soort, bedrijfsnaam, website, aantallen. Test van de verbinding. |
| `list_boards` (code) | read | Borden met id, naam, omschrijving, privacy en aantal pins; bladeren met `bookmark`. Geeft Pinterest geen borden terwijl het account ze wel heeft, dan `items: null` met een reden (zie hieronder). |
| `list_pins` (code) | read | Eigen pins, nieuwste eerst, van het account of van één bord: compact (titel, omschrijving, link, bord, afbeelding), optioneel met `pin_metrics`. |
| `create_pin` (code) | write | Eén pin met een afbeelding van een https-adres, titel (≤100), omschrijving (≤800), link (≤2048) en alt-tekst (≤500). Een aanroep van de AI vraagt altijd bevestiging in Tailr Core (`confirmationRequired: "ai"`). Een app die de beheerder voor `create_pin` uitdrukkelijk op Toestaan zet, plaatst direct; de app zorgt zelf voor de menselijke stap. Weigert een pin met dezelfde titel en link als een van de nieuwste pins op het bord, tenzij `allow_duplicate`. |
| `get_pin_analytics` (code) | read | Vertoningen, opslagen, pinklikken en uitgaande klikken (of andere metrics) over een periode van hoogstens 90 dagen, per pin (hooguit 25) of voor het account; optioneel per dag. |

**Geen borden, maar het account heeft ze wel.** Geeft `GET /boards` op de eerste pagina een lege lijst, dan vraagt `list_boards` één keer `GET /user_account` op. Heeft het account volgens Pinterest borden (`board_count` > 0), dan is het antwoord geen kale lege lijst maar:

```json
{ "environment": "sandbox", "items": null, "bookmark": null, "board_count": 3,
  "reden_code": "sandbox_omgeving", "reden": "De koppeling staat op de sandbox van Pinterest …", "bron_melding": null }
```

`reden_code` is `sandbox_omgeving` (de instelling *Pinterest-omgeving* staat op *Sandbox*; daar staan de borden van het echte account niet), `bron_gaf_geen_borden` (echte omgeving, toch leeg: bijv. alleen geheime borden of een ander account), `aantal_onbekend`, `controle_mislukt` (de controle zelf mislukte; `bron_melding` heeft dan de melding van Pinterest) of `onverwacht_antwoord`. Pinterest geeft bij een lege lijst geen melding; `bron_melding` is dan `null`. Een account met echt geen borden (`board_count` 0) geeft `items: []`. Elk antwoord noemt `environment` (`live` of `sandbox`).

Een pin **als concept klaarzetten** zit niet in deze connector: Pinterest kent geen concepten via de API. Dat doet de toepassing die de connector gebruikt (bijv. de werkplek), die pas `create_pin` aanroept na de bevestiging van de gebruiker.

## Limieten

Pinterest telt per gebruiker en app, in categorieën: lezen (`org_read`) 1.000 per minuut, schrijven (`org_write`, pins plaatsen) 100 per minuut, analytics (`org_analytics`) 60 per minuut, en hooguit 100 verzoeken per seconde. **Met Trial-toegang** zijn het daglimieten: 1.000 lezen, 300 schrijven, 1.000 analytics en 1.000 verzoeken per dag in totaal. De connector houdt 100 per minuut aan en bewaart het antwoord van `get_user_account` een uur. De code-functies (ook `list_boards`) vragen altijd vers op. Analytics gaan hoogstens 90 dagen terug.

## Wat de code mag (manifest)

- **Hosts:** `api.pinterest.com` (API en token), `api-sandbox.pinterest.com` (hetzelfde voor de sandbox) en `www.pinterest.com` (inlogpagina).
- `list_boards`: `GET /boards`, en bij een lege eerste pagina één keer `GET /user_account`.
- `list_pins`: `GET /pins` en `GET /boards/*/pins`.
- `create_pin`: `GET /boards/*/pins` (controle op een dubbele pin) en `POST /pins`. Een bord-id wordt gecontroleerd (alleen cijfers) voordat het in een pad komt.
- `get_pin_analytics`: `GET /pins/*/analytics` en `GET /user_account/analytics`; hooguit 26 verzoeken per run.
- De code ziet geen token of geheim: Tailr Core voegt de login toe.

## Persoonsgegevens

De connector geeft geen gegevens van andere mensen: alleen eigen borden, eigen pins en geaggregeerde cijfers. `get_user_account` laat de gebruikersnaam weg en geeft alleen gegevens van het zakelijke account. Daarom zijn er geen `privacy`-markeringen.

## Testen

`node tests/run.mjs pinterest` in de root van deze repository draait de code-functies tegen een nagebootste Pinterest API (`tests/pinterest.test.mts`), zonder account of netwerk.
