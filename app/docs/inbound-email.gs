/**
 * SANN — forward OTA reservation emails from the hotel inbox to the PMS.
 *
 * Paste this over the whole file in Apps Script. Two things survive the paste
 * on purpose:
 *
 *   • the secret, which lives in Script Properties, not here
 *   • the trigger, because the function it calls is still named
 *     forwardTripEmails — renaming it would leave a trigger pointing at a
 *     function that no longer exists, and Apps Script fails that silently
 *
 * WHAT CHANGED FROM THE TRIP.COM-ONLY VERSION
 *
 *   • Airbnb is read too, and posted to its own endpoint
 *   • each channel keeps its OWN lastSeen, so adding one does not replay the
 *     other's backlog and a channel added later starts clean
 *   • the message DATE is sent, which Airbnb's parser needs: its confirmation
 *     emails print "Sat, Aug 22" and never a year
 */

const CHANNELS = [
  {
    name: 'Trip.com',
    // Gmail search. `newer_than` bounds the work per run; lastSeen below is
    // what actually decides which messages are new.
    query: 'from:trip.com newer_than:3d',
    backlog: 'from:trip.com newer_than:60d',
    endpoint: 'https://app.sannstay.com/api/inbound/trip',
    seenKey: 'lastSeen',      // the original key — keeps Trip.com's history
  },
  {
    name: 'Airbnb',
    query: 'from:airbnb.com newer_than:3d',
    backlog: 'from:airbnb.com newer_than:60d',
    endpoint: 'https://app.sannstay.com/api/inbound/airbnb',
    seenKey: 'lastSeenAirbnb',
  },
]

/**
 * The shared secret, read from Script Properties — NOT written in this file.
 *
 * It used to be a const at the top, and every time this script was replaced the
 * secret went with it. That is not a mistake someone makes once: the code is the
 * thing you paste and the secret is the thing you must not lose, so keeping them
 * together guarantees losing it. Pasting a new version over this one cannot
 * touch it.
 *
 * Set it ONCE: Project Settings (⚙) → Script Properties → Add script property
 *   Property: INBOUND_SECRET
 *   Value:    the same string as INBOUND_EMAIL_SECRET in Vercel
 */
function getSecret() {
  const s = PropertiesService.getScriptProperties().getProperty('INBOUND_SECRET')
  if (!s) {
    throw new Error('INBOUND_SECRET is not set. Project Settings (gear icon) → '
      + 'Script Properties → Add script property → INBOUND_SECRET = the value of '
      + 'INBOUND_EMAIL_SECRET in Vercel.')
  }
  return s
}

/**
 * Run by hand to check the secret against BOTH endpoints before trusting the
 * timer. Look at the Execution log:
 *   200 {"ok":true,"pong":true}   → correct
 *   401 {"error":"unauthorized"}  → INBOUND_SECRET does not match Vercel
 *   404                           → that endpoint is not deployed yet
 */
function testConnection() {
  CHANNELS.forEach(function (ch) {
    const res = UrlFetchApp.fetch(ch.endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + getSecret() },
      payload: JSON.stringify({ ping: true }),
      muteHttpExceptions: true,
    })
    console.log(ch.name, res.getResponseCode(), res.getContentText())
  })
}

/**
 * The trigger's entry point.
 *
 * Still called forwardTripEmails so the existing time-driven trigger keeps
 * working untouched — it now covers Airbnb as well.
 */
function forwardTripEmails() {
  CHANNELS.forEach(forwardChannel)
}

function forwardChannel(ch) {
  const props = PropertiesService.getScriptProperties()
  const label = GmailApp.getUserLabelByName('sann-imported')
    || GmailApp.createLabel('sann-imported')

  /**
   * The first run for a channel ADOPTS its backlog instead of importing it.
   *
   * Every OTA email already in this mailbox belongs to a booking that was keyed
   * by hand — or to one that was later cancelled — so replaying them would
   * recreate cancelled stays and duplicate anything keyed without the OTA
   * number. Per channel, so switching Airbnb on does not replay Trip.com's
   * history or vice versa.
   */
  let lastSeen = Number(props.getProperty(ch.seenKey) || 0)
  if (!lastSeen) {
    props.setProperty(ch.seenKey, String(Date.now()))
    GmailApp.search(ch.backlog, 0, 200).forEach(function (t) { t.addLabel(label) })
    console.log(ch.name + ': first run — existing mail marked as imported. '
      + 'Only mail arriving from now on is forwarded.')
    return
  }

  let newest = lastSeen
  GmailApp.search(ch.query, 0, 20).forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const at = msg.getDate().getTime()
      if (at <= lastSeen) return            // handled on an earlier run
      const res = UrlFetchApp.fetch(ch.endpoint, {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + getSecret() },
        payload: JSON.stringify({
          from: msg.getFrom(),
          subject: msg.getSubject(),
          text: msg.getPlainBody(),
          // Airbnb's confirmations date the stay as "Sat, Aug 22" with no year,
          // so the year is resolved against when the mail was sent. Trip.com
          // ignores this field.
          date: msg.getDate().toISOString(),
        }),
        muteHttpExceptions: true,
      })
      console.log(ch.name, msg.getSubject(), res.getResponseCode(), res.getContentText())
      if (at > newest) newest = at
    })
    thread.addLabel(label)
  })
  props.setProperty(ch.seenKey, String(newest))
}

/**
 * Run by hand from the function dropdown to replay the last 7 days of BOTH
 * channels. Safe: each endpoint reconciles an existing reservation instead of
 * duplicating it.
 */
function importLast7Days() {
  const props = PropertiesService.getScriptProperties()
  const since = String(Date.now() - 7 * 24 * 60 * 60 * 1000)
  CHANNELS.forEach(function (ch) { props.setProperty(ch.seenKey, since) })
  forwardTripEmails()
}

/**
 * Run by hand ONCE if you want Airbnb to start reading mail immediately rather
 * than adopting its backlog first. Only touches Airbnb.
 */
function replayAirbnbLast7Days() {
  PropertiesService.getScriptProperties()
    .setProperty('lastSeenAirbnb', String(Date.now() - 7 * 24 * 60 * 60 * 1000))
  CHANNELS.filter(function (c) { return c.name === 'Airbnb' }).forEach(forwardChannel)
}
