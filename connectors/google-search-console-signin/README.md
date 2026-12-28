# Google Search Console: sign in with your own Google account

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/google-search-console-signin/README.nl.md)

This is a variant of [Google Search Console](../google-search-console/README.md) with exactly the same functions. The only difference is how you sign in: instead of a service account, you create an OAuth client in Google Cloud Console and sign in once with a Google account that can see the property. Choose this route if you are not an administrator of the property.

This file, `README.nl.md`, `connector.json`, `context.md` and `tools/` in this folder are made with `node scripts/make-variants.mjs google-search-console`. Do not change them by hand: change the main connector and run the script again (see `CONTRIBUTING.md`).

Scope: `https://www.googleapis.com/auth/webmasters.readonly`. If you want to stop the sign-in, remove the access in your Google account (*Security → Third-party apps*).

For the functions, personal data and quota, see the [README of Google Search Console](../google-search-console/README.md).
