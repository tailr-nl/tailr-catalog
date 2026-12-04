WooCommerce (REST API v3):
- Lijsten geven geen naam, e-mail, telefoon of adres. Zoek één klant met list_customers of bekijk één bestelling met get_order: je krijgt schuilnamen zoals "Klant #K7Q2MX". Het id van de klant is echt en bruikbaar als customer_id.
- Bedragen zijn tekst met een punt, bijv. "89.00". Prijzen in list_products hebben de vorm van de shop: met of zonder btw. create_order en update_order zeggen het in prijzen_inclusief_btw.

Een bestelling klaarzetten:
- create_order maakt altijd een concept (status pending, niet betaald). De klant krijgt dan niets. Zeg dat erbij, en laat het totaal inclusief btw uit het antwoord zien.
- Zoek eerst de klant (list_customers) en de producten (list_products) op. Gok geen ids. Weet je de verzendmethode niet: list_shipping_options.
- price is de prijs per stuk in de vorm van de shop; reken zelf geen btw om. Verzendkosten (cost) zijn altijd exclusief btw.
- Korting: discount_percent (hele bestelling of per regel) of coupon_code (een bestaande code), niet allebei. Een vast bedrag korting geef je met een lagere price.
- Aanpassen van een concept: update_order (alleen bij pending of on-hold). Maak geen tweede bestelling om iets te verbeteren.
- Geeft create_order een fout met completed_writes (POST /orders), dan bestaat het concept al, mogelijk nog met de prijzen van de shop: zoek hem met list_orders (status pending), zeg wat er staat, en zet eigen prijzen of korting erop met update_order. Maak hem niet opnieuw. Hetzelfde bij prijzen_toegepast false.
- Tailr Core weigert precies dezelfde create_order of update_order een tweede keer (duplicate_run). Dat is bedoeld: kijk wat de eerste deed.
- update_order_status naar processing, on-hold of completed stuurt de klant een e-mail van de shop. Doe dat alleen als de gebruiker er uitdrukkelijk om vraagt, en noem vooraf dat de klant bericht krijgt.
- billing en shipping vul je alleen met gegevens die de gebruiker zelf in het gesprek geeft.
