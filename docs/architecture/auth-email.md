# Auth email — sender, template, and the rate limit that will bite you

Last updated: 2026-12-09 15:22 -0600

Sign-in is a magic link. Supabase Auth sends that email, so how it looks and who
it appears to come from are configured in Supabase, not in this codebase. The
template is version-controlled here anyway (`supabase/templates/magic-link.html`)
so it cannot drift from what is pasted into the dashboard.

## The part that actually matters

**The built-in Supabase mailer is rate limited to a handful of messages per hour
for the entire project, and Supabase states plainly it is not for production.**

That is not a cosmetic problem. If you test sign-in a few times and then send the
link to someone you want to impress, their magic link can silently fail to
arrive. They see a page that says "check your email" and nothing lands. Custom
SMTP raises the limit to whatever your provider allows and is the only way to
change the sender.

You also cannot change the built-in sender. `Supabase Auth
<noreply@mail.app.supabase.io>` is fixed until custom SMTP is configured.

## 1. Custom SMTP (changes the sender, removes the cap)

Any SMTP provider works. Resend and Postmark are the least friction for a single
transactional stream; both have a free tier adequate for a demo.

1. Create the account and **verify a domain you control**. Verifying a domain,
   not just an address, is what lets you send as `auth@yourdomain.com` and what
   keeps the message out of spam.
2. Add the DNS records the provider gives you — SPF, DKIM, and ideally DMARC.
   Wait for the provider to show the domain as verified before continuing.
   Unverified domains fail silently or land in junk.
3. Create an API key scoped to sending only.
4. In the Supabase dashboard: **Project Settings → Authentication → SMTP
   Settings**, enable custom SMTP and fill in:

   | Field | Value |
   |---|---|
   | Host | your provider's SMTP host (e.g. `smtp.resend.com`) |
   | Port | `587` |
   | Username | usually `resend` or `apikey` — provider-specific |
   | Password | the API key |
   | Sender email | `auth@yourdomain.com` (on the verified domain) |
   | Sender name | `Buyback Agent` |

   Paste the API key directly into that dashboard field. Do not put it in this
   repo, in `.env`, or in a chat window — Supabase stores it, and nothing in this
   codebase needs to read it.

5. Raise the rate limit under **Authentication → Rate Limits** once SMTP is live;
   the default stays low until you do.

For local development only, the equivalent lives in `supabase/config.toml` under
the commented `[auth.email.smtp]` block, reading the key from an env var. Hosted
Supabase ignores that file.

## 2. The email templates — there are two, and the important one is not the obvious one

**Authentication → Emails → Templates.**

The app only calls `signInWithOtp`. GoTrue routes that call by whether the
address already exists, and the two branches use different templates:

| Address | Template that fires | Who sees it |
|---|---|---|
| New | **Confirm sign up** | every first-time visitor |
| Existing | **Magic link or OTP** | returning users |

Testing sign-in with your own address only ever exercises Magic link, because
your account exists. **Confirm sign up is what a reviewer or prospect receives**,
so it is the one that most needs to not look like stock Supabase.

Paste both. They share a subject and a design, so the experience is identical
either way:

- Subject (both): `Your sign-in link for Buyback Agent`
- Confirm sign up body: `supabase/templates/confirm-signup.html`
- Magic link or OTP body: `supabase/templates/magic-link.html`

Neither says "confirm your signup". The user typed their address into a form
labelled Sign in; naming the email after the backend's account-creation step
describes our plumbing rather than their intent.

To test the new-user path without burning a real address, use a plus address
(`you+prospect1@yourdomain.com`). Workspace and Gmail deliver it to your normal
inbox; Supabase treats it as a brand-new user. Each address is only new once, so
increment the suffix per run.

### The four templates to leave alone

Invite user, Change email address, Reset password and Reauthentication cannot
fire here: there is no password auth, no email-change UI, no reauthentication
step, and `inviteByEmail` adds an existing user to a workspace without sending
mail. Styling them is effort on unreachable paths, and it rots. Revisit only if
one of those flows is added.

Keep `{{ .ConfirmationURL }}` exactly as written; Supabase substitutes it. If you
edit the template in the dashboard, mirror the change back into this repo or the
two silently diverge.

The template is deliberately old-fashioned HTML — tables and inline styles, a
light ground, and the link printed as visible text beneath the button. Outlook
ignores modern CSS, email dark mode inverts backgrounds without reliably
inverting text, and corporate scanners rewrite anchors. The 2×2 mark is drawn
with nested tables rather than an image because most clients block images by
default.

## 3. Redirect URLs

**Authentication → URL Configuration.** The link lands on `/auth/callback`
(`app/auth/callback/route.ts`), which exchanges the code for a session.

- Site URL: `https://buyback-agent.vercel.app`
- Redirect URLs: add `https://buyback-agent.vercel.app/**`, plus
  `http://localhost:3000/**` for local work.

A Vercel preview deployment has a different hostname on every push, so magic
links from a preview will not redirect unless that exact hostname is allowed.
Test auth on production or on a stable alias.

## Captcha (Turnstile)

`signInWithOtp` runs in the browser, so without a captcha a script can create
`auth.users` rows for any address and send mail from your domain. `/sign-in`
renders a Cloudflare Turnstile widget (`app/sign-in/turnstile.tsx`, loaded as a
`<script>` from `challenges.cloudflare.com`, no npm package) and passes its token
to `signInWithOtp` as `captchaToken`. Supabase Auth verifies the token
server-side. A token is single-use, so the widget remounts after every attempt.

The widget renders only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set. With it
unset or empty, there is no widget and submit is never held. With it set, submit
waits for a token while the widget loads. If the script fails to load or the
widget reports an error, the form stops waiting and shows a line telling the user
to reload if sign-in fails. Supabase's captcha setting is the only enforcer.

**Order matters, and it is the reverse of the migration rule:**

1. Create a Turnstile widget in Cloudflare for `buyback-agent.vercel.app`, and
   add the hostname of the preview deploy you will check on.
2. Put the real site key in Vercel **Preview** env
   `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, deploy a preview, and open its
   `/sign-in`. The widget must show success, with no "domain not authorized" or
   1102xx error in the console. The always-pass test key skips Cloudflare's
   hostname check, so a local run does not cover this step.
3. Only after that check passes, set the key in Vercel Production env and
   deploy.
4. Only then paste the secret into Supabase Auth's captcha settings
   (provider Turnstile) and enable it.

If captcha is enabled before the widget ships, every sign-in is rejected for
lack of a token. Previews that should still sign in against the hosted project
once captcha is on need the key in Preview env and their hostname on the widget;
otherwise they render no widget and Supabase rejects their sign-ins.

Cloudflare's documented test site keys, for local checks only:

- `1x00000000000000000000AA` always passes.
- `3x00000000000000000000FF` forces an interactive challenge.

Local Supabase keeps captcha off: `[auth.captcha]` stays commented out in
`supabase/config.toml`, so local sign-in needs no key and no token.

## Verifying it worked

Send yourself a link and confirm all four:

1. The sender reads `Buyback Agent <auth@yourdomain.com>`, not `supabase.io`.
2. The subject is the one above.
3. The message renders with the mark and the button, and the visible fallback URL
   appears beneath it.
4. Clicking lands on `/app` signed in, not on an error.

Then send one to a second address on a different provider (Gmail and Outlook
behave differently) and check it is not in spam.
