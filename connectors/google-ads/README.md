# Google Ads

Leest de conversieacties van één advertentieaccount. Gebruik een serviceaccount met het toegangsniveau Alleen-lezen in het Ads-account, uit een Google Cloud-project waarin de Google Ads API is ingeschakeld. Het project heeft het toegangsniveau Explorer of hoger nodig: met Test leest Google alleen testaccounts. Een ontwikkelaarstoken is sinds 9 september 2026 niet meer nodig. Bewaar de JSON-sleutel uitsluitend in Tailr. Vul het tiencijferige klantnummer zonder streepjes in. Vul het manageraccount alleen in als de toegang via dat account loopt.

Het klantnummer uit de instellingen zit in het basisadres: een aanroep kan geen ander advertentieaccount kiezen. `list_accessible_customers` toont wel de nummers van andere accounts waar het serviceaccount bij kan, zonder gegevens daaruit.

Geef de werkplek alleen leesrechten voor list_conversion_actions en de onderliggende conversion_action_page. De vaste zoekopdracht leest de status, categorie, bron en primaire instelling. De koppeling gebruikt versie v26 van de Google Ads API; Google ondersteunt die tot november 2027. De koppeling uploadt geen aankopen en wijzigt geen campagnes. Een primaire conversieactie bewijst geen ontvangst of gebruik door een specifieke campagne.
