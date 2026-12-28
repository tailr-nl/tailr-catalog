# GA4 Purchase

Gebruik een aparte app met alleen de API-functie purchase. Vul in Tailr MEASUREMENT_ID en het bijbehorende API_SECRET van het Measurement Protocol in. Houd de connector voor rapporten apart. Geef de app nooit recht op validate_payload. Beide functies nemen contact op met Google. Voor offline tests gebruik je node tests/run.mjs ga4-purchase. Een HTTP-bevestiging bewijst niet dat de aankoop in de rapporten van Analytics staat.
