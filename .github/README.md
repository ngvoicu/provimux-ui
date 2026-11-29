<h1>
  <a href="https://providers.dev"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/lockup-dark.svg">
    <img alt="Provimux by providers.dev" src="assets/lockup-light.svg" width="224" height="56">
  </picture></a>
</h1>

<p>
  <a href="https://github.com/ngvoicu/provimux-ui/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ngvoicu/provimux-ui?label=release&amp;color=4338ca"></a>
  <a href="../LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/ngvoicu/provimux-ui?color=4338ca"></a>
  <a href="https://github.com/router-for-me/Cli-Proxy-API-Management-Center"><img alt="Built on the CLI Proxy API Management Center" src="https://img.shields.io/badge/built%20on-CLI%20Proxy%20API%20Management%20Center-4338ca"></a>
</p>

**One key for every AI account.**

The web console for Provimux and CLIProxyAPI: add, fix and turn off your API keys, see which key serves each model and
why a route is paused, and, with Provimux, what your keys cost per model and per person.

**provimux-ui**, by [providers.dev](https://providers.dev), is the web console of
[Provimux](https://github.com/ngvoicu/provimux), the self-hosted, OpenAI-compatible endpoint for all your AI API keys,
with fallbacks, a prompt cache that keeps being read, and the cost of every answer. One page in your browser to
manage your API keys (`apikey`), see on **Models** every model name you can send and which keys serve it, in the order
they are tried, with the cooldown recorded, give models names of your own, see on **Savings** what your keys cost and
what prompt caching was worth, read the logs, and edit the config. It is built on the
[CLI Proxy API Management Center](https://github.com/router-for-me/Cli-Proxy-API-Management-Center) by router-for-me:
every page of the original, in the providers.dev look, plus Provimux's own pages. Provimux downloads it by itself.

**[Provimux](https://github.com/ngvoicu/provimux)** · the endpoint &nbsp;·&nbsp; **provimux-ui** · its web console (this
repository) &nbsp;·&nbsp; **[providers.dev](https://providers.dev)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-desktop-dark.png">
  <img alt="The console's dashboard. The sidebar reads Provimux by providers.dev and lists Dashboard, Accounts, Routing, Models, Savings, Advanced settings, Quota Management, Logs Viewer, Config Panel and Management Center Info. The page headline reads Quiet for now, with the server version and Connected below it, a Manage accounts button and an Inspect logs link; a card on the right shows 0 requests handled. Below: success rate –, credentials 3, provider keys 3, models 41, and a live-traffic section with no traffic recorded yet." src="assets/dashboard-desktop-light.png">
</picture>

## What provimux-ui adds

- **[Provimux's own pages](#provimuxs-own-pages)**: **Accounts**, every API key (and any login) in one list, whether
  each works now and its priority, added, fixed, turned off or removed there; **Models**, every model name you can send,
  with the API keys (and any logins) that serve it in the order they are tried and the cooldowns Provimux recorded;
  your own names (one model, or several under one name) made and saved there, and a switch to serve only them;
  **Savings**, what your API keys cost per provider, model and client key, and what prompt caching was worth;
  **Restarts**, what a stop or an upgrade does to the answers in flight and the conversations under way, and
  the two settings for it.
- **[The providers.dev look](#the-providersdev-look)**: "Provimux by providers.dev" throughout, in three themes.
- **[The Provimux version](#the-provimux-version-and-the-console-on-the-system-page)** and the console's update source
  on the System page.
- **[No sponsors or affiliate links](#no-sponsors-or-affiliate-links).**

Then: [Use it](#use-it) · [Versions and releases](#versions-and-releases) · [Build it](#build-it) ·
[Subscription logins](#subscription-logins) · [Support](#support) · [Built on](#built-on-the-cli-proxy-api-management-center) · [License](#license)

### Provimux's own pages

In the sidebar under Gateway, **Accounts** (in the place of AI Providers, Auth Files and OAuth Login), **Models** (it
replaced Aliases, Model routes and Model lists, whose addresses lead to it), **Savings** and **Restarts**. The three
pages Accounts replaced keep their addresses and stay one click away, at the end of Gateway under **Advanced
settings**, with plain names: API keys (AI Providers), Subscriptions (Auth Files) and Ways to sign in (OAuth Login).

**Accounts.** Every API key, and any login, one card per service (Claude, ChatGPT · OpenAI, Gemini, OpenRouter,
Devin…), the one tried first on top. A row says the kind (API key in amber, subscription in green), who it is (the
key's host and its masked tail, or a login's e-mail), whether it works now in one word (Working, Signed out, Cooling
down until 15:17, Key refused, Off) and its priority, with the fix when one is needed (**Sign in again**, **Replace
key**) and an on/off switch. **Add account** asks for the service first, then a key (stored where AI Providers
stores it) or a login (see [Subscription logins](#subscription-logins)). An account's panel changes its priority and opens Models on
what it serves; **Change settings** edits the rest there: a key's settings as AI Providers has them, a subscription's
note, retries and the others the console can show (its proxy, prefix, headers and the rest are in Subscriptions, under
Advanced settings). With Provimux, a key's panel also says whether its model list keeps itself up to date, when it was
refreshed and what it learned by itself, and its settings have a **Fixed list** switch. Each change is the call the
original page makes for it (the fixed list, which the original does not have, is a request of its own); a key's is
written only if the configuration is still the one the page read.



<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/models-desktop-dark.png">
  <img alt="The Models page, on its Names tab, beside Excluded models (0). A card Serve only my names, switched off: Tools can ask only for the names under Your names. Every other model is refused. Off: all 41 names are served, 13 of them yours. Chips read 41 names, 13 of yours, 4 served by more than one account, 2 cooling down, 1 needs a look. Below a search field, the filter Any account, the views All, More than one account, Cooling down and Needs a look, and a New name button, the section Your names: opus, 1 account, 1840 requests in 30 days, served by a Claude subscription; claude-opus-5-5, 4 accounts, served in this order by a Claude subscription at priority 10, a Devin subscription at priority 5 that is cooling down, and a Claude API key and OpenRouter sharing priority 0; terra, served by a Codex subscription; sonnet, marked Needs a look, with a second route Provimux ignores because the login type already uses the name; haiku, served by a Claude API key." src="assets/models-desktop-light.png">
</picture>

**Models.** Every model name a client can send is a row: the models your keys (and any logins) serve under their own
names, and the names you made, one model or several under one name. Your names come first, then the models used in the
last 30 days, then the rest (folded). Under each name, the routes that serve it in the order Provimux tries them
(among the routes that can take a new request, a higher priority first; routes that share one share the requests):
API key in amber, subscription in green, the provider, the key's host or the login's account (it opens on Accounts), the model it sends upstream, its priority, the cooldown Provimux recorded on it, counting down (a record, not a
verdict on availability), and for a login where its list of models comes from and how old it is ("Claude's model
list, 2 hours ago"). Sizes (context, output) and reasoning levels are under a name's **Details**, each with where it comes from; a route
says something about limits only when one is estimated: "new: limits estimated" for a model only the login's own list
has yet, "limits estimated" for a limit no list states, each with one line on why.

**New name** makes a name and puts models under it; on a name, **Edit** renames it, adds or takes out models, or
removes it. A row Provimux would ignore, or never use, says so in one sentence. A route of a model an API key learned
from its service's list is marked "learned". A second tab, **Excluded models**, lists every model an account never
serves, with every place that excludes it and whether anything still serves it; **Exclude a model** adds one, and
says before writing what it will mean. An API key's priority is edited on its route (it applies to every model of the
key); a login's priority is in its file, changed on Accounts. Everything is saved with one action, as configuration
rows (`api-keys.<family>`, `oauth.model-alias`) written only if the file is still the one the page read. Below the list: the **live model lists** switch with a refresh request, and, when you have them,
**Devin's quota pause per model** (`oauth.providers.devin.model-level-cooling`) and **OpenRouter**, the
OpenAI-compatible entries on openrouter.ai that Provimux gives cache markers, a session header and OpenRouter's own
limits (on AI Providers such an entry carries an "OpenRouter · Provimux" tag).

**Serve only my names.** With Provimux v8.1.3-pmx.2 or newer, a switch at the top of Models: while it is on, tools can
ask only for the names under Your names (the names you made, and models you keep under their own name), and every
other model is refused. Turning it on first opens a preview of what it changes ("28 names will stop being served. 5 of
them were used in the last 30 days."): the names that stay served, the names your tools used in the last 30 days, most
used first, each with its requests, who serves it and **Keep** (**Keep all** keeps every one), and the rest folded. The
button says how many used names would be refused, and with no name of your own it waits until you keep one. **Keep**
serves a model under its own name and **Stop keeping** takes it off again, each written at once
(`models.only-my-names.keep`) only if the file is still the one the page read. Turning the switch off is one click.

While it is on, the list has Your names, then **Your names under a prefix** (an account's prefix in front of one of
your names, served as that name is), then **Not served**, every other name with who offers it and Keep. When tools
asked for names that aren't served, a strip under the switch says which, how many times and when last, with Keep.
Names are exact, as Provimux compares them: keeping `GPT-5.5` does not keep `gpt-5.5`, and the page shows them as two
names; `opus(high)` is not a name of its own, and is served when `opus` is. Use is counted by the name a tool sent
(before Provimux recorded names, by the model that answered, and the page says from when). On an older Provimux, and
on CLIProxyAPI, the section is not shown. How Provimux applies the switch is in
[its README](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#serve-only-my-names).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/models-only-my-names-dark.png">
  <img alt="The preview of Serve only my names, the switch reading Not on yet. 28 names will stop being served. 5 of them were used in the last 30 days. Stay served: the 13 names claude-opus-5-5, codex, deepseek, glm, gpt-6.1-terra, grok, haiku, kimi, opus, qwen-coder, sonnet, swe and terra. Used in the last 30 days, with a Keep all 5 button: claude-haiku-5-5, 90 requests in 30 days, Claude subscription; gpt-6.1-codex, 75, Codex subscription; gemini-3-flash, 40, Gemini API key, paid per token; gpt-6.2-sol, 30, Codex subscription; swe-2-flash, 12, Devin subscription; each with Keep. Not used in 30 days: 23 names, folded. At the bottom: 5 names your tools used are not kept: a tool that asks for one will get an error, with Cancel and Turn on: 5 used names will be refused." src="assets/models-only-my-names-light.png">
</picture>

**Routing.** While the switch is on, the Routing page says under the model field that a name that isn't yours is
refused before routing, and for the name you type whether it is served or refused, with a link to Models.

**Back to the first account.** When a conversation fell back to a second key, with a shorter cache or a higher price,
Provimux can try a higher-priority key again. On the Routing page, under Session affinity, you set after how long without a message
routed to an account it may do so on the next message (`routing.session-affinity-return.cold-after`), or turn it
off. The card always shows the saved time, whether the gateway reports it in effect and, if not, the one reason and
where to change it, and how many automatic returns the gateway attempted since it started. On a gateway without the
setting the card is one line: "Automatic return needs Provimux v8.1.7-pmx.5 or later." How Provimux decides is in
[its README](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#a-conversation-that-fell-back-goes-back-by-itself).

**Savings.** What your API keys cost, and what prompt caching was worth, for the period you pick (today, yesterday, 7
or 30 days, this or last month, this year, all time). **What the API keys cost** gives the cost a provider reported
(OpenRouter's) apart from an estimate for the rest; below it, the same requests **per client key** (each person's key,
shown by its last 4 characters), **per provider and host** (OpenRouter apart from each provider's own API), **per
model** with the prices it was valued at, and **per day**, with the cache hit rate and the tokens behind it. Every
estimate is at list prices of the day each request was recorded (OpenRouter's public list, and Provimux's own table for
models it lacks), at base rates: long-context tiers are not applied, and a model without a price is named and left out
of the amounts. **Copy the line** copies one sentence with what prompt caching was worth in the period. It reads
[Provimux's Savings endpoint](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#savings-what-prompt-caching-was-worth-and-what-each-key-cost).

**Restarts.** See what a stop, a restart or an upgrade will do before you do it: how long the gateway lets the answers
in flight finish (`server.restart-drain-seconds`) and whether conversations go back to their account afterwards
(`routing.session-affinity-persist`), each changed there. Every line is what the gateway itself reports, and on a
Provimux without these settings the page says so and changes nothing.

Routes, lists and use come from endpoints only Provimux has (`/v8/management/provimux/…`, described in
[Provimux's README](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#model-routes-and-live-list-status-for-the-console)).
Connected to CLIProxyAPI, which answers 404 there, Models shows the names of the configuration only, without order or
cooldowns, and says so; Savings and Restarts are not in the sidebar.

### The providers.dev look

The console reads "Provimux by providers.dev" in the tab title, favicon, sidebar, login page and footer, with
providers.dev's colours and type (Geist and Geist Mono), in three themes: white, soft grey and dark. The original's
pages, settings and requests are unchanged; Provimux's own pages come on top of them.

<table>
  <tr>
    <td width="50%"><picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/login-desktop-dark.png">
      <img alt="The login page. On the left a field of indigo dots and the line Welcome to Provimux. On the right the Provimux by providers.dev signature, the title Management Center, the current URL, a management key field, Remember password and a Login button." src="assets/login-desktop-light.png">
    </picture></td>
    <td width="50%"><picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/system-desktop-dark.png">
      <img alt="The Management Center Info page. The Provimux tile, Provimux by providers.dev, the line with the Provimux version and the CLIProxyAPI release it is based on, and Built on CLIProxyAPI and the CLI Proxy API Management Center by router-for-me, MIT licensed. Cards show the management UI version, the server version, build time and connection status. Quick links: Provimux on GitHub, providers.dev, Built on CLIProxyAPI, Built on CLI Proxy API Management Center, CLIProxyAPI documentation. Below, one line: every model your accounts serve, with its names, its routes and where it is excluded, is on Models, with an Open Models link." src="assets/system-desktop-light.png">
    </picture></td>
  </tr>
</table>

### The Provimux version and the console on the System page

Connected to Provimux, the Management Center Info page shows its version and the CLIProxyAPI release it is based on
("Provimux version 8.0.79-pmx.1 (based on CLIProxyAPI 8.0.79)"). Connected to CLIProxyAPI, it shows CLIProxyAPI's
version, as the original does. The quick links point to Provimux, providers.dev, CLIProxyAPI and the original console.
From v1.28.3-pmx.2 it also shows which console release is installed, and its update source: where the server's updater
fetches new releases (`management.panel-github-repository`, resolved with the updater's own rules, so a value the
updater cannot use shows the default it falls back to) and whether it updates itself. From v1.29.2-pmx.3 the
original's list of available models gives way to one line that leads to Models.

### No sponsors or affiliate links

The original's sponsor page ("Quick Start"), the sponsor row under the proxy URL setting and the affiliate sign-up
links on provider presets are hidden. A test fails when a new upstream release adds an affiliate link that is not
hidden.

## Use it

**With Provimux, there is nothing to do.** Provimux downloads the latest provimux-ui release by itself, at startup and
every 3 hours, and installs it only when it matches the release's `checksums.txt`; a config that still names the
original console (`management.panel-github-repository`) gets provimux-ui too. Open
`http://127.0.0.1:8317/management.html` (on the same machine; from another machine, use the server's address) and sign
in with your management key (`management.secret-key`). To install Provimux, see
[its README](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#install).

**For a team.** Provimux on a server your team shares serves everyone you choose, each with their own client key; to
open the console to other machines, set `management.allow-remote: true`. See
[For a team](https://github.com/ngvoicu/provimux/blob/main/.github/README.md#for-a-team) in Provimux's README.

**A release of your choice, or with CLIProxyAPI.** Give the server provimux-ui's `management.html` yourself: the asset
of a [release](https://github.com/ngvoicu/provimux-ui/releases) of this repository, or [your own build](#build-it).

1. Download `management.html` and its checksum into a folder, for example `~/provimux-ui`, and check it:

   ```bash
   mkdir -p ~/provimux-ui && cd ~/provimux-ui
   curl -fLO https://github.com/ngvoicu/provimux-ui/releases/latest/download/management.html
   curl -fLO https://github.com/ngvoicu/provimux-ui/releases/latest/download/checksums.txt
   shasum -a 256 -c checksums.txt   # on Linux: sha256sum -c checksums.txt
   ```

   It prints `management.html: OK`. For another release, replace `latest/download` with `download/<tag>`. The file
   carries the console's MIT license notice in a comment at its top.

2. In your config, stop the console's automatic updates. Otherwise the server replaces the file at startup and every
   3 hours with its own choice: Provimux with the latest provimux-ui, CLIProxyAPI with the original console:

   ```yaml
   management:
     disable-auto-update-panel: true
   ```

   Put it in your config's existing `management:` block if it has one. Configs from before CLIProxyAPI v8 call that
   block `remote-management:`; the server reads it too, but when a config has both, set the key in `management:`.

3. Start the server with `MANAGEMENT_STATIC_PATH` set to that folder (or to the file itself):

   ```bash
   MANAGEMENT_STATIC_PATH="$HOME/provimux-ui" provimux --config /path/to/your/config.yaml
   ```

4. Open `http://127.0.0.1:8317/management.html` (on the same machine; from another machine, use the server's
   address) and sign in with your management key (`management.secret-key`).

**Accounts.** Add API keys with **Add account** on the Accounts page. For a company, use API keys and cloud accounts
(for example Vertex), billed to the company under its own agreement with the provider.

Logins: see [Subscription logins](#subscription-logins).

Without `MANAGEMENT_STATIC_PATH`, the console lives in a `static` folder next to your config file (or under
`WRITABLE_PATH` when that is set): replacing `static/management.html` there, with automatic updates off, works too.
The console is served only when `management.disable-control-panel` is `false`, the default.

## Versions and releases

A provimux-ui version names the console release it is built on: `v1.28.3-pmx.1` is the CLI Proxy API Management Center
1.28.3 with Provimux build 1.

Releases are automatic. When the original console publishes a release, a workflow moves provimux-ui onto it, runs the
tests, the linter and the build, and when the check passes publishes `v<base>-pmx.1` on its own. Each release starts
as a prerelease and becomes the latest release once the published `management.html` has passed its checks, including
a headless browser run against a stub of the management API; Provimux then picks it up within 3 hours. A release that
fails a check waits for the owner, and the reason is in an issue. See
[.github/provimux/releases.md](provimux/releases.md) and [.github/provimux/SYNC.md](provimux/SYNC.md).

## Build it

With [Bun](https://bun.sh):

```bash
git clone https://github.com/ngvoicu/provimux-ui
cd provimux-ui
bun install && bun run build
```

The build is a single file, `dist/index.html`, with its scripts, styles and fonts inlined; rename it to
`management.html` to serve it as above. `bun run dev` starts a local server for working on it, and `bun run verify`
runs the tests, the linter and the build.

## Subscription logins

Provimux can also use a subscription login you own; whether a provider allows that is set by its terms, and you are
responsible for following them.

What the console does only for logins (`oauth`): **Add account** signs one in with OAuth Login's own sign-in;
**Accounts** shows a login's e-mail and, when it is signed out, **Sign in again**; **Subscriptions** (Auth Files) and
**Ways to sign in** (OAuth Login) stay under Advanced settings; **Quota Management** shows the quotas of logins; and on
**Models**, a login's route says where its list of models comes from (its own account's list, with Provimux's live
model lists) and how old it is; when a key learned a model a login also serves, the name says so, with the ways to
keep those requests on the login; and, when you have a Devin login, Devin's quota pause per model.

## Support

Provimux is free and stays open source (MIT). For companies that run it, providers.dev offers support plans:
**Community** (free: GitHub issues and discussions, best effort) and **Team**, **Business** and **Priority** (paid),
listed with prices and terms at
[provimux.providers.dev/support](https://provimux.providers.dev/support/). A paid plan buys a private channel and a
first reply within a stated number of business days: a reply, not a promised fix. Provimux has one
maintainer, and we say so: announced holidays pause the clock, there is no 24/7 and no uptime promise for a service
you host yourself, and the code stays MIT, so you can always fork it.

## Built on the CLI Proxy API Management Center

provimux-ui is the [CLI Proxy API Management Center](https://github.com/router-for-me/Cli-Proxy-API-Management-Center)
by [Router-For.ME](https://github.com/router-for-me) and
[its contributors](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/graphs/contributors), MIT
licensed: every page, setting and request in the console is their work, except Provimux's own pages. It manages
[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI), which Provimux is a distribution of.

It stays close to the original on purpose. Each provimux-ui version is an upstream console release with a thin
Provimux layer on top:

- everything Provimux is in new files under `src/provimux/` (brand, theme, translations of the brand, the System
  page's lines and links, the sponsor hiding, Provimux's pages and their API clients);
- the original's files reach it only through one-line seams: an import, a logo, a line on a page;
- the parts of the console that compose requests to AI providers (quota and usage calls, OAuth logins, model lists,
  the AI Providers page's connection test and key usage check) are never changed: a check on every push and pull
  request, `provimux-ui-guard`, fails when a Provimux commit touches them.

The original's README, in [English](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/blob/main/README.md) and [Chinese](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/blob/main/README_CN.md), describes the
console's features.

This repository's GitHub **Sponsor** button goes to [the owner's GitHub Sponsors](https://github.com/sponsors/ngvoicu).
Sponsorships support Provimux and the owner's other open-source tools.

## License

MIT, like the original console. See [LICENSE](../LICENSE). Geist and Geist Mono are under the SIL Open Font License
([OFL.txt](../src/provimux/theme/fonts/OFL.txt)).

Provimux is not affiliated with or endorsed by Anthropic or OpenAI.
