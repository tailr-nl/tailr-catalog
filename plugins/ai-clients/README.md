# Allow AI tools and apps

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/ai-clients/README.nl.md)

Decide per OAuth client (Claude, ChatGPT, Claude Code, an app of your own) whether it may connect to Tailr Core. Browser sessions and API keys are not checked.

- **Default for new AI tools:**
  - allow;
  - block;
  - **approval needed:** a new client is refused until you allow it. It is then listed under **To confirm** in Tailr Core (administrators get an email): *Confirm* allows it, *Reject* blocks it. You can also choose on the *Allow AI tools* tab of the plugin page; the item is then withdrawn.
  - Employees already see this on the **consent screen** ("This AI tool is waiting for approval by your administrator"), before they click *Allow* (guard `oauth.consent`).
- **Your own apps** (under *Access → App permissions*) are always allowed, unless you block them.
- **Roles the check does not apply to:** for example developers; they may connect any AI tool. Their permissions (*Access → Permissions*) still apply.
- **Overview:** who uses which client, with the number of refused attempts. Waiting clients are listed first.
- **Your choice applies to what you saw** (since 1.6.0): the name, the full redirect addresses and public or with a secret. If one of these changes after you allowed a client, it follows *approval needed* again: you get a new request, also with the default *block*. With the default *allow* it keeps working. Clients that were allowed before the update keep working as they are at that moment. Your own apps are not affected.
- An AI tool that Tailr Core does not know gets no request; the employee is asked to connect again.

**Where:** the default for new AI tools and the roles the check does not apply to are on the plugin page, *Settings* tab (`/plugins/ai-clients`, through *Plugins → Installed* → *Manage*). Tailr Core checks the values, asks for the sudo confirmation and records every change in the audit log (since 1.5.0, `api.settings.define`, plugin API 1.8). You make the choice per client (*Default*, *Allow*, *Block*) on the *Allow AI tools* tab of the same page; it applies immediately. When updating from 1.4.x, the old settings are moved once.

**Business account only** (no free ChatGPT that trains on your data):
1. Add the connector in your Claude or ChatGPT organisation, connect once with your work account, and set that client to *Allow*.
2. Set the default to *approval needed* (or *block*).
3. If someone connects with a personal account, the consent screen tells them it is waiting for approval, and the client is listed under *To confirm*.

Tailr Core sees the client and the user, not the account at the AI tool.

**Together with *Connected tools*:** this plugin decides whether an OAuth client may connect for the organisation. An allowed client then follows the current roles and exceptions of the employee, without a second permission matrix on the consent screen. Employees connect and revoke under *Connected tools*, in the menu under their name. Identities from `api.identities` are not OAuth clients: the plugin that issues them sets their ceiling.

**Note:** according to their documentation, Claude, ChatGPT and Claude Code use one client for everyone with CIMD, personal and organisation alike. This has not been tested with real accounts yet. Step 1 above then does not give a separate client. This does work (still to be tested):

1. Under *Access → App permissions*, create an app (*New app*), with *Sign in with Tailr Core* on the *Keys and sign-in* tab:
   - type server, so with a client secret;
   - redirect `https://claude.ai/api/mcp/auth_callback` (ChatGPT: `https://chatgpt.com/connector_platform_oauth_redirect`).
2. Enter the client ID and secret in the connector of the organisation (*Use your own OAuth client*).
3. Block the CIMD client of the AI tool here (client ID `https://claude.ai/oauth/mcp-oauth-client-metadata`).

Without a client of your own, you can only decide per user or role. See the steps in `docs/ai-clients-test.md` (Tailr Core).

**Overview per client** (from 1.3.0):

- registration (CIMD URL, dynamic through DCR, or own app);
- public or with a secret;
- full redirect;
- software ID;
- creation date;
- number of users.
