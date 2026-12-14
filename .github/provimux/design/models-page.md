# One page for every model name (Models)

Models (`/provimux/models`, `src/provimux/pages/models/`) answers one question: which model names can a tool send,
and what serves each one, in the order it is really tried. It replaced three pages (Aliases, `aliases-page.md`;
Model routes; Model lists) and has since been redrawn around three things the owner said of it: the list was too
long to read, the buttons on every row were too many, and a key just added showed nothing to do.

The page as it is now:

- **Three views** under one header, in this order: **Provider models** (every model an account offers under its
  own name), **Virtual models** (the names the owner set, and the models kept under their own name) and
  **Excluded** (the models an account never serves). A bare address opens Provider models.
- **One line** at the top for the rule "Serve only virtual models", with its switch.
- **Rows, not cards**: a closed row is one line with only the buttons that act on the whole row (one or two);
  everything else is in the opened row.
- **Every change is written when its button is pressed.** There is no page-wide draft and no save bar. What takes
  more than a press (making or editing a virtual model, the preview of the switch, the refused names, the
  settings) is in a sheet that slides in from the side.

The proxy's rules and the configuration's format are unchanged. Sections 0 to 5 of `aliases-page.md` (the stores,
the writes with `If-Match`, the row model, the operations, what the page cannot read, the login files' own aliases)
are the rules this page writes names by: its data layer, `src/provimux/pages/aliases/`, is the Aliases page's,
extended by an API key's priority (section 5) and by a key's models beyond its rows (section 4.4).

Words. A **virtual model** is a name the configuration sets: an alias row gives it, or the kept list holds it. A
**provider model** is a model under the name its service gives it. The page never says alias, route table, login
type or catalog.

## 1. What it reads

| Read | For | Without it |
| --- | --- | --- |
| `GET /config` (with its `ETag`) and `GET /credentials` | the rows, entries and issues every write starts from | the page cannot load |
| `GET /provimux/model-routes`, every 30 s | every name the proxy serves, each route's priority and cooldown, and when the model was released (`release_date`, optional) | only the configuration's names; no order where a priority is unknown; one line says so |
| `GET /provimux/model-lists`, every 30 s | each login's list source and age, on its routes; the live-lists switch; what each key learned from its service | no list detail, no switch, no "learned" marks |
| `GET /provimux/model-lists?auth_index=…`, per login, again when its list changes | where each model's limits come from: which routes say "limits estimated", the sources in an opened row | no such marks or sources |
| `GET /provimux/virtual-models`, every 30 s | the rule as the gateway applies it now (section 8.1) | no policy line; every name is drawn as served |
| `GET /provimux/savings?period=30d&group=model&include=requested_models` | requests per name in 30 days, to put the names in use first | no "used" section |
| `GET /routing/model-definitions/<channel>`, when the Excluded form opens | the models to offer for a service | free text only |

`catalogBuild.ts` (pure) joins them: a served route is matched to its configuration row (an API key by `auth_index`,
a login type by provider) when the read has a row answering that name in that entry. A route without a row is
"built in" (a login's own model, a key's built-in list, or an alias in a login's own file, which the page never
reads). A row the proxy does not serve under a name gets a line of its own: ignored, or not reported.

## 2. The page's shape

```text
Models                                            Updated 11:40 PM  [Reload] [Settings] [+ New virtual model]
[shield] Serve only virtual models  On · 13 served · 71 not served        [2 names refused: Review] (switch)
 Provider models 71 | Virtual models 13 | Excluded 0
[Search names, models, accounts] [Any account v] Show [All v] (one chip, when something needs a look)
 the view: rows
```

On a phone the header's buttons wrap under the title, the policy line wraps with its switch kept on the first
line, the tabs scroll sideways, and the search and the two selects each take a line.

### 2.1 The three views

`viewRows.ts` (pure) makes the rows of all three from one input, so a tab's count is the number of rows its view
lists, and never disagrees with them. Every name of the page is in exactly one of the first two.

| View | Lists |
| --- | --- |
| **Provider models** | every name that is not a virtual model: **Used in the last 30 days**, then **Other models**, folded until asked for (a search or a filter unfolds it). With the switch on these are the models that are not served, each with Keep (8.4) |
| **Virtual models** | every name an alias row gives or the kept list holds, most used first; with the switch on, also **Virtual models under a prefix** (8.4) |
| **Excluded** | one row per model or pattern an account never serves (section 6) |

The order is one constant (`MODELS_VIEWS` in `address.ts`), and everything that chooses a view by itself reads
it: the tabs and their arrow keys (Home is Provider models, End is Excluded), where a link without a view lands
(2.3), where a filter set from a settings card is shown (`viewHolding`), and the order of the "found in another
view" buttons of an empty view. Provider models comes first because it is where an install starts: a new install
has accounts and their models, and no virtual model yet.

A virtual model is in Virtual models whatever the gateway still says of it (a name just made over a model's own
name is among the answer's `others` until the gateway applies the change), so no name is listed twice.

### 2.2 The toolbar

The search, **Served by** (an account, or a kind of account; it starts at "Any account") and **Show** are the
page's, not a view's: they narrow all three, and every tab shows its count under them as they are typed, so a
search that finds nothing in this view shows at once where it does.

- **Show** is one select: All, More than one account, Cooling down, Needs a look, Learned, Also paid per token,
  each with how many rows it then lists (`showViews.ts`). It replaced the row of summary chips.
- **One chip** beside it, and only when something needs attention: a name Provimux cannot serve as set, else a
  model also paid per token, else a route cooling down (`attentionOf`). Never more than one; the rest are in Show.
- **Clear filters** when anything narrows the list.
- A view with no row never ends the search (`ViewEmpty.tsx`, `viewEmptyState`): it says what found nothing, and
  each other view that lists rows now is one press away, with its count. The models that are not served count
  here too: before, a search for one of them said "no model matches" while the row was a fold below.
- Under Needs a look, Also paid per token and Cooling down the rows are drawn opened: those views ask about
  something only the opened row shows.

### 2.3 Addresses

The view is in the address (`?tab=virtual`, `provider`, `excluded`), with the search and filters. The page keeps
the location it opened with while only its query changes (upstream's page transition), so the view is the page's
own state, read from the address when it opens and written back to it; a tab switches it without a navigation.

Which view a link opens (`landingView` in `address.ts`):

| Address | Opens |
| --- | --- |
| a `tab` in it | that view, always |
| bare | Provider models, whatever "Serve only virtual models" says: with it on, the view lists the models that are not served (8.4) |
| anything else that narrows the list (`?account=`, `?family=`, `?provider=`, `?channel=`, `?store=`, `?view=`, `?q=`) | the first view that holds a match, in the tabs' order (Provider models, Virtual models, Excluded), known once the reads have answered; with no match anywhere, Provider models |
| `?settings=lists` | the page with its Settings sheet open on the live model lists |
| `?tab=excluded&model=<name>` | Excluded, searched for that model; another view pressed from there keeps that search as `?q=<name>`, so a reload shows what the page showed |

An account's link from Accounts opens Provider models when the account offers a model under its own name (a key
just added does), and Virtual models when every model of it is behind a virtual model; "what it learned" lands
the same way.

A link whose subject is virtual models names that view, since a link without one tries Provider models first:

| Link | Address |
| --- | --- |
| the "N virtual models" line of an AI Providers form (`aliasesPageFor`) | `?tab=virtual`, with `&family=<family>` when the form has one |
| the old Aliases page and the old login alias editor (`modelsAddressFor`, `ModelsRedirect.tsx`): `/provimux/aliases` (`?family`, `?channel`, `?store`), `/auth-files/oauth-model-alias` (`?provider` as the login type) | `?tab=virtual`, with their filter |
| Routing's line for a typed name that is a virtual model (8.9) | `?q=<name>&tab=virtual` |

The old Model routes page (`/provimux/model-routes`, `?provider`) listed every model served: its address keeps its
filter, names no view, and lands as any other link does. So does Routing's link for a refused name (`?q=<name>`):
the search finds its row under Provider models, and an empty view names the one that holds it.

## 3. A name and its row

### 3.1 The closed row

One line (`NameCard.tsx`; two or three on a phone). On the test install, all thirteen virtual models are on
screen at once at 1440 by 1000:

- a **chevron**, a real button (`aria-expanded`, `aria-controls`, labelled "Routes and details of opus"): Enter or
  Space opens the row and the focus stays on it;
- the **name**, then its marks: "Virtual model"; "kept under its own name"; "Needs a look" (a problem); "Excluded
  in 2 places"; "also paid per token", else "learned"; "Cooling down". Every mark the opened row explains is on
  the closed row, so a row never has to be opened to learn that it needs it;
- **who serves it**: one coloured dot and label per service and kind, in the order they are tried ("Claude
  subscription", "Claude API key · paid per token", two logins of a type "×2"; `rowGroups.ts`). A name no
  account offers says so in their place;
- how many accounts, only when more than one (one account is said by its own label), and the requests in 30 days;
- on a provider model, **when it was released** (below);
- **what acts on the whole row**: **Edit** on a virtual model. On a provider model, **Exclude** (section 6.5) and then
  **Make a virtual model** while it is served, or **Keep** while it is not (section 8.4). On a phone two long labels
  take two lines rather than leave the row (Russian: "Исключить", "Сделать виртуальной моделью").

A closed row used to have one button at most. A provider model now has two, because excluding a model its accounts
offer is as common as making a virtual model with it, and it took opening the row and one switch per account. What
acts on one account or one detail still waits in the opened row. The chevron and "Excluded in 2 places" open the row
and are disclosures; the tests tell them from the buttons that act by `aria-expanded`.

**When a provider model was released** (`Released.tsx`, one component for both kinds of row):

- The value is the gateway's `release_date`, on `models[]` of model-routes (a served model) and on `others[]` of
  virtual-models (one that is not served). It is a day, `2026-11-09`, or a month, `2026-06`, where the source
  states no day. The console prints it as it is: no month names, no locale, no time zone, and a month is never
  padded to a day. ISO dates are the same width and sort by eye, which is what a list is scanned for.
- The date alone is drawn. "Released 2026-11-09" is its title, and the text a screen reader is given in its
  place (the visible date is hidden from it), so a bare date among accounts and requests is not a riddle.
- It is the last thing the row says, at the end of its line: the dates of a list share one right edge at every
  width, before the row's action on a wide screen and at the end of the accounts' line on a narrow one. Where
  some model of the view has a date, a row without one keeps the date's place on a wide screen, so the requests
  before it line up too. The actions after the date have one width in every row for the same reason: a row with
  nothing left to exclude keeps Exclude's place (6.5).
- No date, nothing drawn: no dash, no "unknown". The gateway leaves the key out for a model none of whose routes
  names a providers.dev entry, and an older gateway sends none at all; then no row reserves anything. Any other
  value (a year alone, a timestamp, a number) reads as no date (`dayOrMonth`, `api/primitives.ts`).
- Provider models only. A virtual model can stand over several models, so it has no date of its own, and a copy
  of one under an account's prefix (`team-a/opus`) has none either, though the routes list it with a date
  (`providerModel`, the test `ModelsBoard` gives "Serve here" by); the rows of the preview and of the refused names
  stay as they are.
- A held row (6.4) keeps the date it had. The reads drop a model with its last route, and one a key's own list
  names comes back from the file without a date; the row says what it said until the view is left.

### 3.2 The opened row

Everything the cards showed, nothing dropped:

- the **routes**, one line each, numbered in the order they are tried: kind and service, the account, the model
  sent, the list it comes from and its age, its state (cooling down with the time left, not served now, ignored and
  why), and its priority. A key's priority is a button that opens its control there (section 5); a login's leads to
  its account on Accounts;
- **Offered by / Serve here**: a switch per account (6.4);
- **details**: context, output and reasoning levels, each with where it comes from;
- the **paid overlap** box where a paid key shares a model with a subscription, with its two ways out;
- a problem's sentence ("one service answers this name with different models");
- at the foot, the secondary actions: **Add models under this name** on a provider model, **Stop keeping** on a
  kept one.

A provider model that is not served has no routes: its opened row holds Serve here and **Make a virtual model**.

### 3.3 Order, accounts and lines

- Order: among the tried routes (not removed, not ignored, not shadowed, not turned off), the highest priority
  first; equal priorities share a rank. When a tried route's priority is not known, no route of the name is ranked.
- Accounts: a row counts the accounts Provimux can send the name to, each once, as Accounts counts them: a login;
  an API key; an OpenAI-compatible entry with all its keys (a pool of several models under one name in it is one
  account). Where the proxy reports what it serves, a row it does not serve now (a model the key excludes, a login
  type no login of which offers it) is not one; a signed-out or cooling login still is. The same model under
  another name (`devin/claude-opus-5-5`, OpenRouter's `anthropic/claude-opus-5.5`) is another name, with its own
  accounts: a request for one never goes to another's account. The words are "account", never "route" or
  "fallback" (with the same priority, the accounts share the requests).
- Lines: an OpenAI-compatible entry with several keys has one route per key in the proxy (each its own cooldown),
  so one line per key, each naming its key masked as Accounts masks one ("openrouter.ai · key fi******h8"). The
  entry still counts once. A line the proxy does not serve now gets no order number ("–"). A pool (two or more rows
  of one OpenAI-compatible entry under one name) is one route per key, which takes turns between the pool's models
  and tries the next one when one fails (`proxy:sdk/cliproxy/auth/conductor_models.go`): the other models are drawn
  on the route's own line, "→ deepseek/deepseek-v4 or deepseek/deepseek-v4-pro".
- Problems, one sentence each: a row Provimux ignores (`incomplete`, `same-as-name`, `duplicate`), a row a key
  never uses (`shadowed`), one service answering the name with different models (`several-models`, not a pool). A
  name served by several services is not a problem: it is a pool.

Every label says what it means. A route of a model that only the login's own list has carries **new: request values
from its list**, with one line on why; one whose model has a limit no list states carries "request values:
defaults". Rows show no sizes; the opened row lists them with their source ("from Codex's list", "from the built-in
list", "a default"). A login's list reads "Claude's model list, 2 hours ago", "built-in model list" or
"providers.dev model list".

### 3.4 While the page cannot write

While a read or a write runs, or the read has no version tag, the list is marked busy (`aria-busy`, `data-locked`) and
**each control that writes is disabled by itself**: Edit, Keep, Exclude, Make a virtual model, the Serve here
switches, the priority controls. Before, one `fieldset disabled` wrapped the list, which also disabled the chevrons
and the links: the rows could not be read while a 30-second read ran. Chevrons, "Excluded in N places" and the links
to Accounts stay live. A test walks every button of a locked page and allows only those.

## 4. The virtual model sheet

One sheet (`VirtualModelSheet.tsx`, size `lg`) makes a virtual model, edits one, and adds models under a name. It
opens from: **New virtual model** in the header; **Edit** on a virtual model's row; **Make a virtual model** on a
provider model (the model ticked already, or, when it cannot go under a name, the picker searched for it so its
reason shows); **Add models under this name** in an opened row (the sheet opens on that name, as Edit does);
**Make it a virtual model** on a refused name (the name typed already, 8.5).

### 4.1 What it holds

`sheetForm.ts` is the sheet as pure functions: what it holds (`SheetState`), the draft that makes (`sheetDraft`)
and everything it draws (`sheetView`).

- **The name**, with one line under it: free; already on the page (the models join it); ticked models that cannot
  go under it.
- **The order**: the routes the name will have, in the order they will be tried, as the list draws a row's lines.
  Each can be taken out and put back; one that stays says why (the account offers the model under this name by
  itself; a key's model under its own name; a row the page cannot read whole). A member's three options are here:
  its own name too, what replies say, the name shown in lists. A key's priority has − and + on its line; a login's
  says it is changed on Accounts.
- **The models to tick**, grouped by account, subscriptions first; a search over models and accounts, a filter by
  kind, and how many are ticked. A model that cannot go under the name is listed with its reason and takes no
  click.
- **The footer**: what the button will do, and why it does nothing yet (no name, no model, a conflict, a row
  Provimux would ignore, nothing changed). With the switch on it says the name is served as soon as it is created,
  and names what the save stops serving (8.6). Edit has **Remove virtual model**, armed first and done by the
  button, so it can be taken back.

The sheet keeps its edits to itself. They reach the page only when its button is pressed; closing it drops them,
after `confirmClose` has asked when it holds any (`sheetDirty`). So nothing else on the page ever waits on an
unsaved name: before, a name being typed held every Keep, every exclusion and the switch.

### 4.2 Its one write

`commit.ts` (`runCommit`): the change is put on the page's read and saved at once by `aliasesApi.commit`
(aliases-page.md 3.4): the same `PUT /config/api-keys/<family>` and `PUT /config/oauth/model-alias`, each with
`If-Match`. The page holds the edit only from the press to the save's answer.

| Result | Meaning |
| --- | --- |
| `saved` | every request was confirmed |
| `partial`, `failed` | some, or none, were: what was not is listed at the top of the page, in words to type again from (aliases-page.md 3.6) |
| `blocked` | a changed entry has a row Provimux would ignore: nothing was sent, and the sheet names the row |
| `busy` | the page was reading or writing, or the read has no tag: nothing was sent |
| `nothing` | the change changed nothing |

After the first three the save was sent: the sheet closes and the page reads again: the configuration, then the
model lists (a key's rows decide what it learned), and the routes and virtual models once the gateway applied the
save (the lists again with them). After the others the sheet stays as it is. A change that was not sent is dropped again: the page never keeps an edit. Leaving the page asks
first only while a sheet holds edits or the list of edits not confirmed saved is up.

### 4.3 What can go under a name

`candidatesFor` in `catalogEdits.ts`: every model each login type serves (from the routes), the subscription models
the gateway holds back (the answer's `others`), and every model each API key lists.

- **A login type** gets an alias row with `fork: true`; **an API key** a second row for the model (its own name
  stays).
- Refused, with why: a model already under the name; a login model whose own name is the name; a login type or key
  that already answers the name with another model (Provimux would ignore, or never use, the second row; an
  OpenAI-compatible entry pools them instead).
- **Rename**: every alias row of the name takes the new name; routes under the model's own name keep the old one.
  Each row is checked as a model ticked under the new name is (`renameConflicts`): an account that answers the new
  name with another model, or a key that serves a model of that name by itself (rule 2 of 4.4, without case), holds
  the save, and the name's line names the account.
- **A key whose prefix is forced** (`routing.force-model-prefix` and the key's `prefix`) serves its rows only as
  `<prefix>/<name>`. The name typed is the name served: `team/fast` is written as the row's `fast`
  (`servedAlias` in `aliases/collisions.ts`, the inverse of `clientNames`), so the order and the count show the key's
  model under it. The list, edits and warnings all use the same served names. Editing or removing `fast` on
  another account leaves this key's `team/fast` alone. A name without the prefix is unavailable for this key,
  and a rename to such a name suggests the prefixed one. When the alias equals the prefix, the gateway serves
  both `team` and `team/team`. Editing either changes the same row, and the warning accounts for both names.
- **Whether the name can be changed** is decided by the name the sheet opened on: Edit of a virtual model keeps the
  field editable whatever is typed (its model's own id included); "Add models under this name" keeps the model's own
  name fixed whatever is ticked.
- **Remove**: a login row is deleted; a key's row loses its alias, so the key keeps the model under its own name.
- Rows of a part the page cannot read take no edit (aliases-page.md 2.5).

### 4.4 A key's models beyond its rows

A key without a model in its settings serves what its service lists, and those models had no row to give a name
to: a Gemini key just added offered nothing in the picker. They are offered now, behind one gate
(`pickableModels` in `keyLists/keyLists.ts`, checked against the gateway's code and run in its tests).

A key's first row replaces what it served without rows by "its rows, plus what its own service lists", and the
rest survives only while that list is held at the moment of the save. So a key's models beyond its rows are
offered only while its own list is held and in use (`keyListState(…).kind === 'live'`):

| Key | Offered beyond its rows |
| --- | --- |
| any key with rows, its list live | what it learned from its service; one more row there only adds |
| an OpenAI-compatible entry without rows, a key of it live | what its keys learned; any state only adds there |
| a Gemini key on Google's own host without rows | every model its auth index serves or the gateway holds back, and only while that list is also healthy (not a day old, no newer fetch that failed): a first row must not be written onto a list that is already failing |
| every other key without rows (Claude, Codex, xAI, Meta, a Gemini key with its own address, Interactions, Vertex), a key set to a fixed list, live lists off, a server without key lists | nothing: its first row would leave it with that row alone. One line names these keys and says to set their models on AI Providers first |

A first row is checked against two reads, and both must agree: the lists' **latest** answer (a list held, in use
and healthy; when the last read of the lists failed, the answer before it is not used, `stale` in
`useProvimuxResource`), and the configuration read now (the key has no rows, is a Gemini key on Google's own host,
is not set to a fixed list, and `models.live-lists` is not off). A Reload whose lists answer 503 after the key was
set to a fixed list, or after a Claude key's rows were taken out elsewhere, offers no first row.

Four rules go with the gate:

1. **Two rows for such a pick**, `{ name: X }` then `{ name: X, alias: V }` (`addToName`, `addKeyModel`): the alias
   row alone would take the model's own name away on that key. When the name is the model's own, the first row is
   all there is to write.
2. **A name equal to a model the same key offers without a row is refused**, compared without case as the gateway
   does, unless the pick is that model itself, and under the key's prefix too. Unlike the gate, this check reads
   wide (`offeredOf`): what the lists say a key learned whatever their state, and what its auth indexes serve or the
   gateway holds back, less what its rows name. So it holds right after a key's first row, before its lists are read
   again, and while their read fails.
3. **The draft stays reversible**: a bare row a pick added goes with its last alias row, so unticking or closing
   leaves a key that had no rows with none.
4. **Said once, in the sheet, when the save gives a key its first row**: from then on the key serves the models in
   its settings plus what its service lists, and if that list stops refreshing, the models in its settings alone.

Not built: taking a saved bare row out again from this page (it needs "the service lists this model" per row).

## 5. An API key's priority

The proxy reads an API key's priority from `api-keys.<family>`: the group's `priority`, which its keys inherit, or
the key's own (`null` inherits); an OpenAI-compatible entry has its own. That is the list the page already writes
(`priority.ts`): set on the key (on the entry for OpenAI-compatible), in the same request as the family's rows, with
the same `If-Match`. A priority-only edit leaves the model list where it is stored. It applies to every model of the
key, and the page says so.

It is changed in three places. On an opened row, the key's "priority 10" opens its control, and **Apply** writes it
at once. In the paid-overlap box, "Set the key's priority to N" writes at once. In the sheet, − and + are part of the
sheet's edits and go with its button. A login's priority is in its login file: shown, and changed on Accounts. An
order per name would need a change in the proxy.

## 6. Excluded models, and Serve here

A model an account never serves is excluded in three places of the page, by the same rules and the same requests: the
third view, **Excluded** (`src/provimux/pages/excluded/`), lists every rule with its place; an opened row of a
provider model has a switch per account (6.4); and the row itself has **Exclude**, which turns every one of those
switches off at once (6.5) and is where most exclusions now start.

### 6.1 What is excluded where

`exclusions.ts` reads the page's one read of the configuration (no other request): places, and the rules on them.

| Place | Stored in | How the proxy applies it |
| --- | --- | --- |
| One API key (Gemini, Interactions, Claude, Codex, xAI, Meta, Vertex) | the key's `excluded-models`, else its connection's (`api-keys.<family>[g]`) | the key's list replaces the connection's; `*` alone is the key's off switch (Accounts' switch), not listed |
| Every subscription of a login type | `oauth.excluded-models.<type>` | applies to every login of the type, unless the login's own file has a list, which then replaces it (`sdk/cliproxy/service_models.go`) |
| A login's own list | `excluded_models` in its login file, next to its tokens | never read here: one line says so and links to Subscriptions (Auth Files filtered to the service's type) |

OpenAI-compatible entries (OpenRouter and the owner's own) have no exclusions in the proxy: they serve only the
models in their list, and one line says so. The one switch is `familyExcludes` in `exclusions.ts`: places, the write
guard and that line all follow it. Matching is upstream's (`matchesExcludedRule`): case does not matter and `*`
stands for any characters; the proxy matches the served name and the upstream model. A part of the file the page
cannot read whole is named in one line, not listed and never written.

### 6.2 The view

One row per model or pattern, in name order; in it one line per place (the service's icon, "Every Claude
subscription · 1 login now" or "Claude API key st******a1 · anthropic", the kind as on Accounts, **Remove**). A
key's line links to its account on Accounts; a key that uses its connection's list says "from its connection
“anthropic”, shared by 2 keys". Where the proxy reports its routes, each row says whether something still serves a
model the rule matches: **Served nowhere now**, or "Still served by 1 account" with who. The page's search finds a
pattern by a model it takes out, and Served by narrows the places.

**Exclude a model** opens the form in a sheet: the model (the service's built-in list and the served names
offered, free text and patterns allowed), the service, then where: every subscription of it or one of its keys.
Closing it with a model typed or a place chosen asks first (`confirmClose`, as the virtual model sheet does), and
so does leaving the page; closed, the focus goes back to the button that opened it.
Before writing, one line says what it will mean. Refused, with why: `*` alone, a space or a comma, a rule the place
has, a model a pattern of the place already takes out. Most exclusions no longer start here: a model on the list is
excluded from its own row (6.4); the form is for patterns and for models no account lists now.

### 6.3 Writes

Each change is written at once, one request, from the page's read and with `If-Match` set to its tag (`planExclusion`
in `writes.ts`, `exclusionsApi.write`); the page then reads again, whatever the answer. A row's Exclude is several
changes at once and has its own write (6.5); a switch and the Excluded view keep this one.

| Change | Request | Body |
| --- | --- | --- |
| Every subscription of a type | `PUT /config/oauth/excluded-models` | the map as read; the type's list with the rule added or taken out, its other spellings folded in; a list left empty is removed |
| One key | `PUT /config/api-keys/<family>` | the family's list as read with one list changed: the key's own when it has one (an emptied own list stays, so the key still does not use its connection's); the connection's when no other key uses it; otherwise the key gets its own, the connection's with the change. `*` and anything not a string stay |

A file changed since the read is refused (412) and nothing is written: the page says so and has read again. A read
without a tag writes nothing. One write at a time: while a sheet's save is on its way, a switch waits and says so.

### 6.4 Serve here

An opened row of a provider model lists each account that offers it under **Offered by**, with a switch under
**Serve here** (`ServeHere.tsx`, `serveLines.ts`). Turning one off writes the exclusion of 6.3 for that
place at once, the same request the Excluded view sends: the owner no longer has to go to another view and type the
model's name again.

- A line is a place the configuration has: one API key, one OpenAI-compatible entry (all its keys), or every
  subscription of a login type. Two logins of one type are one line ("Every Claude subscription · 1 login now").
- Where a switch stands is read from the configuration's rules, never from the routes: a route goes a moment after
  its exclusion is written, and a login with a list in its own file keeps its own. So a place that excludes the
  model stays a line of its row, dimmed, and turning it back on uses the same switch. The lines keep their order.
  For a held-back model, the accounts come from `virtual-models` even if the first routes read fails.
- The rule is the model as the account's service lists it: the gateway takes excluded models out before it gives
  them a prefix. What else it takes depends on the place (`service_models.go`):
  - **every subscription of a login type**: the rule runs before the logins' names too, so it takes the model off
    them under every name. When virtual models go through it, the line says which ("Turning it off also takes this
    account from opus, sonnet") before the press.
  - **one API key, or an OpenAI-compatible entry**: the key's rows are its models already, each under the name it
    gives (`{ name: X, alias: V }` is the model `V` sent upstream as `X`), and the rule is matched against that name.
    So the switch stops the key serving `X` under its own name only; a virtual model that sends `X` to the key keeps
    doing so. The line says that, never more ("Turning it off only stops this account serving it under its own
    name: the account still serves it as haiku. To stop that too, take this account out of haiku with Edit."), and
    once excluded it says "Excluded under its own name only" with the same names instead of "under any name".
    A configured row counts even while the routes read lags or fails, unless the row is disabled, ignored or
    excluded under that name as well. The virtual model's sheet can take the key out of the virtual model.
- Turning off the last account asks once, in the line itself, with confirm and cancel. For a key or compatible
  entry the question and the excluded line always refer to the model's own name, even when no other name is
  known. A row whose every account excludes the model says "No account currently serves the model under this name."
- A line a pattern excludes is locked, names the pattern, and links **Manage in Excluded**. A line that cannot be
  switched says why: an OpenAI-compatible entry has no exclusions on this server; a part of the configuration the
  page cannot read; an account the read does not hold.
- A closed row with an excluded place carries "Excluded in N places": pressing it opens the row in place.

The paid-overlap box's "Exclude it on the key" is the same write.

### 6.5 A row's Exclude

**Exclude**, beside the name of a provider model (`ExcludeButton` in `ServeHere.tsx`, `useRowExclude.ts`), excludes
the model in every place of its row at once: what turning each Serve here switch off one by one does. It is on the
rows of **Provider models** with the rule of section 8 off and on, where it stands before Keep.

- **The places** are the row's lines that serve the model now and can be excluded (`excludable` in `serveLines.ts`). A
  place that excludes it already, one a pattern takes it out of, one that cannot be switched and one the row only
  remembers are left as they are. With no such place the row has no button: a model excluded everywhere, a virtual
  model (Edit takes its models out), a sheet's row.
- **It asks first only for what the owner may rely on** (`excludeAsks`): a virtual model that loses an account with it
  (a login type is among the places), always; and, while every model is served, a model tools asked for in the page's
  30 days. Then the row opens on one question above its switches, not a dialog: "Exclude claude-sonnet-5-5 in 2
  places?", the places by name, the requests, "After this no account serves it under this name: a request for it gets
  an error" where that is so, the virtual models that lose it, and those a key keeps answering; **Exclude in 2
  places** and **Cancel**. The focus goes to the first, and back to Exclude on Cancel; Exclude pressed again, or the
  row closed, takes the question back. While the rule of section 8 is on, the name is refused already, so its use and
  "no account serves it" are not said and only a virtual model's loss asks.
- **Otherwise one press writes**: a model no tool asked for, one whose use is not known, and with the rule on one that
  no virtual model loses. A virtual model a key keeps answering loses nothing, so that alone does not ask.
- **The row stays** where it is (held as a switch holds it, 6.4) and as it stands: a closed row stays closed, so
  excluding one model after another opens nothing under the pointer. It carries "Excluded in N places", the mark that
  opens it on its places, each switch off and live, to serve the model there again. A row that is open already (its
  question opened it, or the owner did) stays open and shows its switches going off. The focus goes to the row's
  chevron, because the button waits and then is gone. While the write runs the button is busy and, in an open row, its
  places' switches wait, off already.
- **A closed row keeps its height** wherever its text fills the same lines. On a phone a "Not served" row's actions
  keep their own line with Keep alone, as they had it with Exclude beside it (`data-actions-line`). The text itself
  changes: the mark is wider than "Not served", and one sentence stands where the accounts stood. So a row whose
  accounts filled several lines gets shorter, and one whose text the wider mark wraps gets a line taller.
- **The button's place stays** on a row with nothing left to exclude (`ExcludePlace`): it has the button's own
  label, so the button's width in every language, and it is nothing to see, hear or press. Where the actions end the
  date's line (a wide screen; a "Not served" row beside its text) every row then has one width of actions, and the
  dates of a list keep one right edge (3.1) whichever rows have the button, also when the last one of a list is
  pressed. A virtual model's copy under a prefix keeps the place too while every model is served: it stands among
  the provider models then, with no Exclude of its own. Where the actions have a line of their own the place is
  dropped: a phone shows no gap. A page that cannot exclude from a row keeps no place, and neither does a name no
  account offers.
- **The write** (`planExclusions`, `exclusionsApi.writeAll`) is one request per part of the file: `PUT
  /config/oauth/excluded-models` once for every login type among the places, then `PUT /config/api-keys/<family>` once
  per family, each family's keys in one body. Two keys of a family in one body leave what their two switches pressed
  in turn leave. Every request is conditional: the first on the tag of the page's read, each next one on the tag the
  one before it answered, as the virtual model sheet's save chains its own (4.2). Nothing is read in between, and an
  answer without a tag ends the chain: no request is ever sent without `If-Match`. Everything is planned before the
  first request, so a place the read no longer holds sends nothing.
- **A chain that ends early** (the file changed elsewhere, a refusal, no answer) leaves some of the places excluded
  and the others untouched, never anything else, and nothing is undone: an exclusion that landed is what was asked
  for. The page reads again and says how many places of how many ("claude-sonnet-5-5 is now excluded in 1 of 2 places.
  The configuration changed elsewhere before the rest was written. The page has read it again: press Exclude once more
  for the places that are left."). A refusal or an error says the same count and ends with the gateway's own words.
  This is the one time a write opens a closed row: its switches show which places were written, and Exclude stays on
  it for the rest. With nothing written the row is left as it was, and the notice is a switch's ("…so nothing was
  written").
- **What it says when done** counts places, never requests (`excludeNotice.ts`): one place reads as its switch would
  ("is now excluded for every Claude subscription"), several as "is now excluded in 2 places".

## 7. The System page's models card, and the catalog update

System's "Available models" list is a duplicate of Models. The theme hides that card (`theme/_system.scss`), and one
line takes its place: "Every model your accounts serve, with its names, its routes and where it is excluded, is on
Models", with **Open Models**. `SystemPage.tsx` is not edited: the line comes from Provimux's seam already in its
Quick links card (`ProvimuxLinks` renders `ProvimuxSystemModels`), placed after the hidden card through a portal.
**Open Models** opens Provider models (`?tab=provider`): the card listed the models the accounts serve.
When upstream no longer has that card, nothing is placed and nothing is hidden. The card's "Update model catalog"
is the settings sheet's Sync model catalog (section 9).

## 8. Serve only virtual models

The owner asked for a setting under which only the names set on this page are served, the rest as if excluded. The
gateway's design is Provimux's `.github/provimux/design/only-virtual-models.md` (the rule, the setting, the
refusal, the status endpoint). This section is the page.

A name is a **virtual model** when an alias row gives it, or when `models.only-virtual-models.keep` lists it (a
model kept under its provider's name: an alias row equal to its name is dropped by the proxy, aliases-page.md 3.5).
With the switch on, every other name is refused as an unknown model.

### 8.1 What it reads and writes

| | |
| --- | --- |
| `GET /provimux/virtual-models`, every 30 s with the routes | the rule as the gateway applies it now (`applied`): the virtual models (each with its `copies`), every other name with its accounts and its `release_date` (`others`), the switch's state, `keep` entries the gateway ignores, and the names asked for and refused. A 404 hides the policy line and changes nothing else |
| The page's read of the configuration | `models.only-virtual-models` as stored (`readSetting`): the source of every write's body, and where the switch stands while a write is not applied yet |
| The 30-day usage (section 1), read with the page and again when the preview opens | the order by use: `requested_models`, the names tools sent; when they start inside the 30 days (`from`), the days before by model, and one line says from when names are counted. Failed, folded or truncated: one line says the order by use is not complete |
| `PUT /config/models/only-virtual-models` | the whole object, `{...as stored, enabled, keep}`, with `If-Match` on the read's tag (`onlyVirtualModelsApi.ts`): other fields of the object, patterns and anything not a string in `keep` stay as stored |

Writes are the exclusions' (6.3): one at a time, nothing without a tag or over a setting the page cannot read whole;
a 412 writes nothing and the page reads again.

**A write applied.** The gateway answers a write before its accounts have registered again, and its answer
describes the rule it applies until they have. After every write the page reads the configuration, then the answer
at once, at 150 ms, 300 ms, 600 ms, 1 s, … and once a second up to 15 s (`ruleApplied.ts`), until
`applied.config_etag` is the tag the write left and `applied.applying` is false; then it reads the routes. Meanwhile
the switch stands where the file puts it and the line reads "Applying…"; a kept name stays among the models that
are not served, its Keep busy, until the gateway serves it; the write's notification comes only then. Past 15 s the
line reads "Not applied yet" in the warning tone, and goes with the first 30-second read that reflects the write. A
gateway whose answer has no `applied` is read again 1 s and 4 s after the write.

### 8.2 The policy line

One line above the tabs (`OnlyVirtualModelsSwitch`, `policyState.ts`): it decides what the whole list means, so it
is the first thing on the page, and it no longer takes a card's height.

| State | The line |
| --- | --- |
| Off | "Off · all 84 models served": every model the accounts offer, virtual models and their prefixed copies included. The line names what it counts: "84 served" beside the setting's name read as 84 virtual models. One model reads "1 model served"; with no model at all the line is "Off" alone |
| On | "On · 13 served · **71 not served**" (the count is a link: it opens Provider models), the left edge in the brand colour |
| On, no virtual model | "On, and you have no virtual model: nothing is served…", warning tone |
| Applying, late | "Applying…" / "Not applied yet", with their sentence (8.1); the switch disabled while applying |
| Home, or a reason the console does not know | the switch disabled, "Doesn't apply", with why |

At its right, only while a refused name is still not a virtual model: the chip **2 names refused: Review**, which
opens the refused sheet (8.5). Under the line, only when there is one: the `keep` entries the gateway ignores (a
pattern, an empty one, `auto`), with **Remove them**.

Turning it on writes nothing: it opens the preview. Turning it off is one press, written at once, no question.

### 8.3 The preview sheet

What turning it on changes, before anything is switched (`OnlyVirtualModelsPreview.tsx`):

- "547 names will stop being served. 6 of them were used in the last 30 days."
- **Stay served**: the virtual models as chips; a kept one has its own ×, Stop keeping.
- **Used in the last 30 days**: most used first, each with its requests, who serves it, and **Keep**; **Keep all
  6** writes them in one request.
- **Not used in 30 days** (or "Every other name" when the usage is not known): folded; unfolded, a search and the
  rows, 60 at a time.
- The sheet's footer is the confirming row: "Serve only virtual models (14)"; while used names are not kept, the
  danger button "Turn on: 3 used names will be refused" with its line; with no virtual model the button is disabled
  and the line says to keep one first.

Keep writes at once, while the switch is still off, so the list shrinks as the owner goes and the switch goes on
last. Closing the sheet leaves the switch off. These rows are not the list's compact rows: each shows who serves it
and its Keep without opening anything, since the sheet is read once, top to bottom.

### 8.4 With it on

- **Virtual models** lists what is served. A kept name says "kept under its own name", and **Stop keeping** is in
  its opened row (its tooltip says tools asking for it are refused from then on); one no account offers now says
  so, and is served as soon as one does. Under them, **Virtual models under a prefix**: an account's prefixed copy
  of a virtual model (`team-a/opus`, the answer's `copies`), served as that one is, and not counted as a name the
  owner set.
- **Provider models** lists what is not served: each row with the mark "Not served", its requests, who offers it, when
  it was released (3.1), **Exclude** (6.5) and **Keep**; used ones first, the rest folded. Opened, a row has Serve
  here and **Make a virtual model**. The search and Served by narrow them through the accounts that offer them, and
  "Learned" through the model lists' key rows (`notServedFilter.ts`): a model that is not served has no route to carry
  those. The other narrowing views ask about routes, and list none of them.
- Under an account filter with no virtual model of that account, a note stands above the rows: "None of the 48
  models listed here is served yet", why, and **Keep all 48** in one request (`nothingServedYet`). This is where a
  key just added lands from Accounts (section 10).

### 8.5 The refused sheet

Opened from the policy line's chip (`RefusedSheet`): "Tools asked for 2 names that aren't served", since when it
counts, and per name how many times, when last, who would serve it, **Keep** and **Make it a virtual model** (the
virtual model sheet, the name typed already); most refused first. The name is the one the gateway resolved (a speech
route's `tts-1` shows as `grok-tts`). A name kept leaves the list once the gateway serves it; when the last one has,
the sheet says so and stays until closed. Over 256 names: one line says only the first 256 are counted.

A refused name that no account registers in any case has no Keep: "No account offers this name, in any case:
keeping it would serve nothing. Check the name the tool sends."

### 8.6 A save that stops serving a name

With the switch on, a save that takes a name's last alias away, the name not kept, stops serving it: the sheet's
footer says so before the button is pressed ("2 names will no longer be served: haiku, sonnet", `droppedBySave`).
A rename counts as the old name going.

### 8.7 Names are compared exactly

The gateway judges a name by the configuration and the name alone, compared trimmed and nothing else
(only-virtual-models.md 17 and 18). The page follows it wherever the switch reaches.

- `GPT-5.5` kept and `gpt-5.5` offered are two rows: the kept one under Virtual models ("No account offers this
  name now"), the offered one under Provider models with Keep. Keep writes the exact id it is pressed on; Stop
  keeping takes out that spelling only.
- Left folded: the alias pages' own checks ("one name, several services", a login type's "already answers this
  name"), because upstream resolves aliases without regard to case. They decide nothing about what the switch
  serves.
- `auto` is never a name: it cannot be kept, and a `keep` entry of it is named in the ignored line.
- A spelling with a thinking level (`opus(high)`) is not a name: it is not counted and has no row; the row of the
  id it spells says "Also served as opus(high)".
- A sent spelling an account offers only in another case (`B-Coder` sent, `b-coder` offered) is served while the
  switch is off and refused once on. It is listed with the models that are not served, with the accounts of the
  spelling it reaches and "Reaches b-coder, the same name in another case"; Keep writes it as sent. A kept
  spelling served that way says "served through b-coder" in place of "No account offers this name now".

### 8.8 What the contract does not give the page

- `applied.config_etag` matches only the configuration the gateway last read: when another writer changes the file
  after the page's read, the page reads the tag alone, and an answer whose tag is the file's as it is now applies
  the file the write is part of.
- `requested_models` has no days before its `from`, is not filtered and has no per-key split: the preview cannot
  say which tool sent a name.
- A prefixed copy is drawn as the routes list it, not on its name's row: `copies` gives its accounts, not its
  routes.
- A refused name does not say which client key asked: the sheet can say what and when, not which tool.

### 8.9 On the Routing page

Upstream's Routing page previews a typed model through the tiers from what each account offers, not from what is
served. With the switch on, the gateway refuses a name that is not a virtual model before any tier is tried. The
page must not let a refused name read as working.

It reads `GET /provimux/virtual-models` on open and every 30 s while visible (`useProvimuxRoutingNames`). While the
switch is on, under the model field: with nothing typed, "Serve only virtual models is on: a model that isn't one
is refused before routing"; for a name that is not served, a warning with **Keep it on Models**, and beside each
tier line that says the tier serves, "refused before routing"; for a virtual model, a prefixed copy, a spelling
with a thinking level, or one no account offers, a line that says which. The links open Models searched for the
typed name, on Virtual models when the name is one (2.3). Off, Home, a 404 or no answer yet: nothing on the page
changes.

Upstream's files take it in two files: `RoutingPage.tsx` (the hook, the line in the model picker, the tier note
passed down) and `TierLadder.tsx` (an optional `stateNote`). The rest is `src/provimux/routing/` (`nameVerdict.ts`
pure, `useRoutingNames.ts`, `RoutingNames.tsx`). Tests: `tests/provimux/routing-names.test.ts`.

## 9. The settings sheet

**Settings** in the header, or a link (`?settings=lists`), opens one sheet (`ModelsSettingsSheet.tsx`,
`ModelsSettings.tsx`): what decides the models the list holds, set once, so it no longer stands below every list.

- **Live model lists**, first: the switch, with **Refresh lists now** and, for when live lists are off, **Sync
  model catalog** (Auth Files' own action, `useModelCatalogSync`, the request the System page's "Update model
  catalog" sent); each button's line says which does what.
- **Devin's quota pause**, only with a Devin login; **OpenRouter built in**, only with an OpenRouter entry; both
  only where Provimux answers.
- **How the order is decided**: the note that stood under the list.

A switch written here (live model lists, Devin's quota pause) moves the configuration's tag. The page owns the
write and reads the configuration again, with its routes and lists, even if the sheet closes before the response.
Both switches hold the page's write lock from the request until that read starts, so nothing can be edited on the
old tag meanwhile. The next priority or virtual model saved carries the new tag in If-Match.

Closing it takes `settings` out of the address, so a reload does not open it again. Accounts links here where a
key's list says "The switch is on Models, under its settings".

## 10. Accounts: "What it serves"

A key just added to Accounts said nothing about its models while Serve only virtual models was on: its sheet
linked to Models "with only the models this account serves", which was an empty list. The sheet now says what the
account serves in one sentence, from one more read (`src/provimux/pages/accounts/accountServes.ts`,
`WhatItServes.tsx`).

Accounts reads `GET /provimux/virtual-models` with its other reads (every 30 s, on refresh, and again after each of
its writes). `accountServes` counts the account's models as Models lists them under that account: the same
`virtualModelKeys`, `othersOf` and routes, so the two numbers equal the two tab counts the link lands on. A spelling
with a thinking level is not counted. One difference is accepted: a name tools sent in another case, which Models
adds from the usage, is not counted here (Accounts does not read the usage).

| State | The sentence | The link |
| --- | --- | --- |
| On, none of its models a virtual model | "Google AI Studio listed 48 models. None is served yet: Serve only virtual models is on." | **Choose which to serve on Models**, to `?account=<id>&tab=provider` |
| On, some | "3 virtual models use this account. 45 more of its models are not served: Serve only virtual models is on." | the same |
| Off, some | "3 virtual models use this account. 45 more are served under their own names." | See its models |
| Off | "Google AI Studio listed 48 models. All of them are served." | **See its models**, to `?account=<id>` |
| The account offers nothing | "No model of this account is served now." | See its models |
| No answer (a server without the endpoint, the first read failed, the routes not read) | no sentence: the link and its hint as before | See its models |

- "Listed" is said only when it is true: every key of the account holds a live list, none has a model in its
  settings, and the listed count is the count served or held. Otherwise the sentence is "This account offers 48
  models."
- A count of virtual models above zero never reads "none is served": the account then serves through them.
- The tone is a dot before the sentence: amber and hollow while models are held back, green when all are served.
- **See its models** names no view: it opens Provider models when the account offers a model under its own name,
  else Virtual models (2.3).
- **Choose which to serve on Models** names its view (`tab=provider`), so the landing does not depend on what
  else the filter matches. It lands on the note of 8.4 with **Keep all 48**, each row's Keep, and in an opened
  row Serve here and Make a virtual model.
- The key-list card under it keeps its own sentence about the list's age and source.

## 11. Files and tests

`src/provimux/pages/models/`:

| File | Holds |
| --- | --- |
| `ModelsPage.tsx`, `ModelsBody.tsx`, `ModelsBoard.tsx` | the page: its reads and writes; what stands above the list (edits not confirmed saved, what cannot be read); the policy line, tabs, toolbar, views and sheets |
| `address.ts`, `viewRows.ts`, `ViewTabs.tsx`, `ViewEmpty.tsx`, `showViews.ts`, `notServedFilter.ts` | the views, their counts, the landing rule, the empty states, Show and its chip |
| `NameCard.tsx`, `NameCardParts.tsx`, `NameLine.tsx`, `NameLineParts.tsx`, `rowGroups.ts`, `Released.tsx` | a row, closed and opened; when a provider model was released |
| `VirtualModelSheet.tsx`, `VirtualModelSheetParts.tsx`, `sheetForm.ts`, `commit.ts`, `catalogEdits.ts` | the sheet, its one write, what can go under a name |
| `ServeHere.tsx`, `serveLines.ts`, `useRowExclude.ts`, `excludeNotice.ts` | Serve here; a row's Exclude, its question and what the page says after it |
| `OnlyVirtualModels.tsx`, `policyState.ts`, `OnlyVirtualModelsPreview.tsx`, `OnlyVirtualModelsNotServed.tsx`, `OnlyVirtualModelsRows.tsx`, `onlyVirtualModelsSetting.ts`, `onlyVirtualModelsAnswer.ts`, `onlyVirtualModelsApi.ts`, `ruleApplied.ts` | the policy line, the preview and refused sheets, the rows of what is not served, the setting, the answer, the write, the wait |
| `ModelsSettingsSheet.tsx`, `ModelsSettings.tsx` | the settings sheet |
| `catalog.ts`, `catalogBuild.ts`, `catalogLines.ts`, `catalogFilter.ts`, `catalogReads.ts`, `labels.ts` | the names and their lines, the order, the filter, the reads, the words |

Tests, in `tests/provimux/`, on the fixtures of `fixtures/models/` (`owner-*.json` is one install; the
`gateway-virtual-models*` pair is the gateway's own example):

| Test | Covers |
| --- | --- |
| `models-page.test.ts`, `aliases-page.test.ts` | the list, the order, the words, the locale rules of all seven languages |
| `models-views.test.ts`, `models-not-served-filter.test.ts` | the three views, their counts, the landing of every address, the empty states |
| `models-rows.test.ts` | a closed row has only the buttons of its kind in every view and state; the marks it carries; when a provider model was released, as a day or a month, with the switch off and on, and never on a virtual model's copy under a prefix; the opened row holds every line, detail and action; the chevron by a press; the sheets' rows unchanged; the locked page |
| `virtual-model-sheet.test.ts`, `models-commit.test.ts`, `key-model-picking.test.ts`, `key-lists.test.ts` | the sheet, its write and its results, the gate of 4.4 |
| `serve-here.test.ts`, `excluded.test.ts` | the switches, their places, the asking and the locks; a row's Exclude: its places, when it asks, pressed through on one place and on two parts, the row left closed and none opened, a held row keeping its actions' line, Exclude's place and its date, a chain that ends early opening it, and with the rule on; the exclusions and their writes, the one request and the chain of several |
| `models-policy.test.ts`, `only-virtual-models.test.ts` | the policy line in every state, the preview, the refused sheet, the wait, exact names |
| `account-serves.test.ts` | Accounts' counts equal Models' for every account, on and off; a new key; the sentences; no answer; the link |
| `routing-names.test.ts`, `system-models.test.ts` | the Routing lines; the System card |
