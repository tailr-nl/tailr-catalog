# Google Ads

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/google-ads/README.nl.md)

Reads the conversion actions of one advertising account. Use a service account with the access level Read only in the Ads account, from a Google Cloud project in which the Google Ads API is enabled. The project needs the access level Explorer or higher: with Test, Google only reads test accounts. A developer token has not been needed since 9 September 2026. Keep the JSON key only in Tailr. Enter the ten-digit customer ID without hyphens. Only fill in the manager account if access runs through that account.

The customer ID from the settings is part of the base address: a call cannot choose another advertising account. `list_accessible_customers` does show the numbers of other accounts the service account can reach, without any data from them.

Give your own app only read access to list_conversion_actions and the underlying conversion_action_page. The fixed query reads the status, category, source and primary setting. The connection uses version v26 of the Google Ads API; Google supports that version until November 2027. The connection uploads no purchases and changes no campaigns. A primary conversion action does not prove that a specific campaign receives or uses it.
