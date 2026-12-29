# Logins in the console

Reference for subscription logins (`oauth`) in provimux-ui. The [README](../README.md) covers API keys.

Provimux can also use a subscription login you own; whether a provider allows that is set by its terms, and you are
responsible for following them.

What the console does only for logins: **Add account** signs one in with OAuth Login's own sign-in;
**Accounts** shows a login's e-mail and, when it is signed out, **Sign in again**; **Subscriptions** (Auth Files) and
**Ways to sign in** (OAuth Login) stay under Advanced settings; **Quota Management** shows the quotas of logins; and on
**Models**, a login's route says where its list of models comes from (its own account's list, with Provimux's live
model lists) and how old it is; when a key learned a model a login also serves, the name says so, with the ways to
keep those requests on the login; and, when you have a Devin login, Devin's quota pause per model.

More on Accounts and Models for a login:

- **Accounts.** A login's row shows the kind as a subscription (in green) and the login's e-mail; when it is signed
  out it says **Signed out** and offers **Sign in again**. **Change settings** edits a subscription's note, retries
  and the others the console can show; its proxy, prefix, headers and the rest are in **Subscriptions**, under
  Advanced settings. A login's priority is in its file, changed on Accounts.
- **Models.** A login's route shows the login's account (it opens on Accounts) and where its list of models comes
  from and how old it is ("Claude's model list, 2 hours ago"); "new: limits estimated" marks a model only the login's
  own list has yet. Below the list, when you have a Devin login: **Devin's quota pause per model**
  (`oauth.providers.devin.model-level-cooling`).

How Provimux itself handles logins (each login's own model list, Devin's limits and quota pause) is in
[Provimux's logins reference](https://github.com/ngvoicu/provimux/blob/main/.github/provimux/logins.md).
