# Trip.com reservations by email → bookings

Trip.com's room-level iCal feed only mirrors blocked dates, so reservations from
that channel never create themselves. Their reservation emails do carry
everything a booking needs, so we read those instead.

```
Trip.com  →  POST /api/inbound/trip
Airbnb    →  POST /api/inbound/airbnb   (Gmail Apps Script reads both)
```

Cloudflare accepts the mail, checks SPF/DKIM itself, and the Worker forwards the
plain text with a shared secret. Nothing else can reach the endpoint: it rejects
any request without the secret, and any sender outside `trip.com`.

## What the endpoint does

| Situation | Action |
| --- | --- |
| Reservation number already in the system | **Reconcile** — fix the channel, the price, guest count, guest name. Never a duplicate. |
| New reservation, room matched, unit free | **Create** the booking (`trip_com`, `confirmed`, `paid_online`) on a free bed/room |
| Cancellation email | **Nothing** — emails staff to check by hand |
| Can't parse / no matching room / no free unit | **Nothing** — emails staff with what it read |

It never guesses. A phantom booking or a double-sold bed costs more than keying
one reservation by hand.

**Which price goes where.** Trip.com's email shows two figures, and they are not
interchangeable:

| Email line | Column | Meaning |
| --- | --- | --- |
| Original room rate (incl. taxes and fees) | `total_amount` | the **selling price** — what the room was sold for, before the channel's cut |
| Final room rate (incl. taxes and fees) | `net_amount` | what actually reaches the bank after commission — the figure Accounting and the P&L read |

Recording the net figure as the price would understate every OTA sale and make
the rate calendar disagree with what was charged.

## Before you start: where the DNS lives

Cloudflare Email Routing manages the zone's MX records, so it only works when
`sannstay.com`'s **nameservers point at Cloudflare**. As of Aug 2026 they point
at GoDaddy (`ns49/ns50.domaincontrol.com`), and the zone carries the records
that make guest email work:

| Type | Name | Value |
| --- | --- | --- |
| A | `@` | 76.76.21.21 (Vercel) |
| CNAME | `www` | cname.vercel-dns.com |
| CNAME | `app` | cname.vercel-dns.com |
| TXT | `@` | google-site-verification=M3EtGilk… |
| TXT | `_dmarc` | v=DMARC1; p=quarantine; … |
| TXT | `resend._domainkey` | DKIM for Resend — **guest email** |
| TXT | `send` | v=spf1 include:dc-fd741b8612._spfm.send.sannstay.com ~all |
| MX | `send` | 10 feedback-smtp.ap-northeast-1.amazonses.com |

Moving nameservers means every one of those has to exist on Cloudflare first.
Cloudflare's scanner imports most automatically; the Resend ones (`resend._domainkey`,
`send` TXT/MX and the `_spfm` chain they include) are the ones to check by hand,
because losing them silently stops every guest email.

**This is why we don't use Cloudflare here.** The chosen path is
[the Gmail script](#gmail-apps-script--the-path-in-use), which needs no DNS
change at all. Cloudflare's steps are kept below in case the DNS ever moves.

## Cloudflare Email Routing (not in use — needs the DNS moved first)

### 1 · Set the secret in Vercel

```
INBOUND_EMAIL_SECRET=<a long random string>
```

Generate one with `openssl rand -hex 32`. Redeploy after adding it.

### 2 · Cloudflare Email Routing

1. Cloudflare dashboard → your `sannstay.com` zone → **Email** → **Email Routing**
2. Enable it and add the MX records Cloudflare offers (one click)
3. **Destination addresses** → verify your own inbox first, so mail is never lost
   while this is being set up
4. **Routes** → create address `trip@sannstay.com` → action **Send to a Worker**
   (created in the next step)

### 3 · The Worker

Workers & Pages → **Create** → **Worker**, then paste:

```js
export default {
  async email(message, env) {
    // Cloudflare has already run SPF/DKIM/DMARC on this message.
    const raw = new Response(message.raw)
    const text = await raw.text()

    // The plain-text part is enough for the parser; strip headers.
    const body = text.split(/\r?\n\r?\n/).slice(1).join('\n\n')

    const res = await fetch('https://app.sannstay.com/api/inbound/trip', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.INBOUND_EMAIL_SECRET}`,
      },
      body: JSON.stringify({
        from: message.from,
        subject: message.headers.get('subject') ?? '',
        text: body,
      }),
    })

    // Keep a copy in a human inbox whatever happens — if this ever mis-reads a
    // reservation, the original must still be somewhere to read.
    await message.forward('sannascent.co@gmail.com')

    if (!res.ok) console.log('inbound failed', res.status, await res.text())
  },
}
```

Then **Settings → Variables → Add secret**: `INBOUND_EMAIL_SECRET`, the same
value as in Vercel.

### 4 · Point Trip.com at it

Trip.com extranet → account/notification settings → set the reservation
notification address to `trip@sannstay.com`. Keep your own address on the list
too, so a human still sees every reservation.

## Gmail Apps Script — the path in use

Trip.com mail already lands in `sannascent.co@gmail.com`, so a script on that
mailbox forwards it to the endpoint. Nothing in DNS changes.

1. [script.google.com](https://script.google.com) → **New project**
2. Paste the script below as-is — there is nothing in it to edit.
3. **Project Settings** (⚙ in the left sidebar) → **Script Properties** →
   **Add script property**: `INBOUND_SECRET` = the value of
   `INBOUND_EMAIL_SECRET` in Vercel. This is the only place the secret lives,
   and replacing the code later will not disturb it.
4. Run **`testConnection`** once. `200 {"ok":true,"pong":true}` means the secret
   is right; fix it before going any further if it is not.

> The script now lives in **[`inbound-email.gs`](./inbound-email.gs)** — one file
> to copy, rather than a code block inside prose that drifts from what is
> actually running. It covers **Trip.com and Airbnb**.
>
> Two things survive a paste on purpose: the secret (Script Properties, never in
> the file) and the trigger (the entry point is still called
> `forwardTripEmails`, so an existing trigger keeps working untouched).

3. Run `forwardTripEmails` once and approve the Gmail permission prompt. This
   first run imports **nothing** — it marks the existing Trip.com mail as
   already handled and starts the clock.
4. **Triggers** (clock icon) → Add trigger → `forwardTripEmails`, time-driven,
   **every 5 minutes**

   Not every minute. A 1-minute timer runs 1,440 times a day against Gmail's
   per-account quotas, and the runs that get refused show up as a failed
   execution rather than as a missed reservation — the trigger page read a
   53.71% error rate on exactly that setting. Five minutes costs four minutes
   of delay and stops the failures.

From then on only mail that arrives **after** that first run is forwarded, and
each email is forwarded exactly once. To replay the last week deliberately, run
`importLast7Days` from the function dropdown.

**If mail stops arriving**, check in this order:
1. Apps Script → **Executions** — is `forwardTripEmails` still running, and what
   does a run say? The response code is logged next to each subject, so a `401`
   there means the SECRET above no longer matches Vercel and NOTHING is getting
   through. Google also disables a trigger that keeps failing.
2. Apps Script → **Triggers** — error rate. Anything above a few percent means
   the interval is too short or the quota is exhausted.
3. The admin activity log — `booking.inbound.received` records every email that
   reached the server, before anything can go wrong with reading it. A
   `received` with no `create`/`reconcile`/`skipped` after it is a crash on our
   side; no `received` at all means the email never left Gmail.

### Known limitation of this version

`muteHttpExceptions: true` means a non-2xx reply comes back as an ordinary
response, and `lastSeen` advances regardless — so an email the server rejects
or fails on is marked as handled and never retried. A cold start, a deploy
mid-flight or a wrong secret loses those reservations silently.

A hardened version that checks the response code, retries failures, holds a
lock and emails on repeated failure was written and set aside on 2026-08-26:
pasting it lost the working SECRET, and an hour of 401s was worse than the
failure mode it prevents. If this bites again, it is in the git history of this
file — the only change it truly needs is keeping the real secret through the
paste.

Trade-off: reservations land within 5 minutes rather than instantly, and it
depends on that one Google account staying signed in. Nothing in DNS moves, and
the Resend records that carry guest email are never touched.

Re-running the script over the same email is safe — the endpoint reconciles
instead of duplicating — so a missed label or a re-triggered run cannot produce
a second booking.

## Checking it works

Run `forwardTripEmails` by hand (or forward one real Trip.com email to the
mailbox and wait for the 5-minute trigger) and watch for the hotel notification: `🆕 Trip.com: การจองใหม่ SANN…`, `✅ …อัปเดตการจอง…`, or
`📥 Trip.com: …` when it handed the job back to you.

Cloudflare → Workers → your worker → **Logs** shows what was forwarded, and
Admin → Activity log records `booking.inbound.create` / `booking.inbound.reconcile`.

## Room names

Trip.com's room names are not ours, and the rate plan is glued on the end:

| On Trip.com | In the system |
| --- | --- |
| Bed in Dormitory Room (Male Only) *Non-Refundable-Room Only-Prepay* | 10-Bed Male Dormitory Room |
| Family Room with Private Bathroom *…* | Family Room with Private Bathroom |
| Double Room with Private Bathroom *…* | Double Room with Private Bathroom |

So matching is on distinctive **words**, weighted by how many of our rooms use
each one: "dormitory" or "family" identifies a room by itself, "private" and
"bathroom" appear in two and prove little, and rate-plan words are ignored
entirely. The winner has to beat the runner-up outright — a near-tie goes to
staff rather than a guess, because the wrong room type is worse than keying one
booking by hand.

Renaming a room on either side is fine as long as one distinctive word survives.
`matchRoom` in `lib/inbound/trip-com.ts` is pure, so a new name can be tried
against it directly.

## If Trip.com changes their template

`lib/inbound/trip-com.ts` is a pure function — paste a copy of the new email into
a test and adjust the patterns. A template change makes the endpoint hand the
mail back to staff; it never invents a booking from a body it cannot read.
