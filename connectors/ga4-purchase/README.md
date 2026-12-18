# GA4 Purchase

Use a separate app with only the API function purchase. Set MEASUREMENT_ID and the corresponding Measurement Protocol API_SECRET in Tailr. Keep the reporting connector separate. Never grant validate_payload to the app. Both functions contact Google. For offline tests use node tests/run.mjs ga4-purchase. An HTTP acknowledgement does not prove reporting in Analytics.
