/**
 * Sukoon → Google Doc chat log
 *
 * Every message sent in Sukoon is also written as a new line in a Google Doc, e.g.
 *   30 Nov 2026, 1:28 PM — Spidey: I'm home
 *
 * Setup (one time, about 3 minutes):
 *   1. Open https://script.new while signed in to the Google account that should own the doc.
 *   2. Delete the sample code, paste this whole file, and click Save.
 *   3. Optional: put an existing doc's ID in DOC_ID below. Left empty, a doc called
 *      "Sukoon chat log" is created in your Drive on the first message.
 *   4. Deploy → New deployment → type "Web app".
 *        Execute as: Me    Who has access: Anyone
 *      Click Deploy, allow access, and copy the Web app URL (ends in /exec).
 *   5. Put that URL in config.js:  window.DOC_LOG_URL = 'https://script.google.com/.../exec';
 *
 * Only the two chat members can write to the doc: each request carries the sender's
 * Firebase sign-in token, which is checked with Google before anything is written.
 */

var DOC_ID = '1fX52pykQN5njAhbPhsmB_74QZOn08NfWLnDs_QJbNwg'; // the Google Doc the chat is copied into
var DOC_TITLE = 'Sukoon chat log';
var FIREBASE_API_KEY = 'AIzaSyAblsDbs2TXV1sZETAUxNX4vylgwAuy9bU'; // same public key as config.js
var MEMBERS = { 'mh@sukoon.chat': 'Ghost', 'jh@sukoon.chat': 'Spidey' }; // sign-in email → name written in the doc
var TIME_ZONE = 'Asia/Dhaka';
var DATE_FORMAT = 'd MMM yyyy, h:mm a';

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var who = verifiedSender(body.token);
    if (!who) return reply({ ok: false, error: 'NOT_A_MEMBER' });

    var id = Number(body.id) || 0;
    var text = String(body.text || '').replace(/\r\n?/g, '\n').slice(0, 4000);
    if (!id || !text) return reply({ ok: false, error: 'EMPTY' });

    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (alreadyLogged(id)) return reply({ ok: true, dup: true });
      // The message id is the send time in ms × 10, so the time matches the chat exactly
      var when = Utilities.formatDate(new Date(Math.floor(id / 10)), TIME_ZONE, DATE_FORMAT);
      var p = openDoc().getBody().appendParagraph('');
      p.appendText(when + ' — ').setBold(false).setForegroundColor('#888888');
      p.appendText(who + ': ').setBold(true).setForegroundColor('#000000');
      p.appendText(text).setBold(false).setForegroundColor('#000000');
      rememberLogged(id);
    } finally {
      lock.releaseLock();
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err) });
  }
}

// Lets you open the web app link in a browser to check it is running
function doGet() {
  return reply({ ok: true, doc: openDoc().getUrl() });
}

// Checks the Firebase sign-in token with Google and returns "MH" / "JH", or '' if it is not valid
function verifiedSender(token) {
  if (!token) return '';
  var cache = CacheService.getScriptCache();
  var key = 't' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token))).slice(0, 40);
  var hit = cache.get(key);
  if (hit) return hit;
  var res = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return '';
  var users = JSON.parse(res.getContentText()).users || [];
  var email = String(users[0] && users[0].email || '').toLowerCase();
  var who = MEMBERS[email] || '';
  if (who) cache.put(key, who, 1800); // Firebase tokens last an hour; trust a checked one for 30 minutes
  return who;
}

function openDoc() {
  var props = PropertiesService.getScriptProperties();
  var id = DOC_ID || props.getProperty('DOC_ID');
  if (id) return DocumentApp.openById(id);
  var doc = DocumentApp.create(DOC_TITLE);
  props.setProperty('DOC_ID', doc.getId());
  return doc;
}

// The app retries if the connection drops, so the same message can arrive twice
function alreadyLogged(id) {
  var list = JSON.parse(PropertiesService.getScriptProperties().getProperty('RECENT') || '[]');
  return list.indexOf(id) !== -1;
}
function rememberLogged(id) {
  var props = PropertiesService.getScriptProperties();
  var list = JSON.parse(props.getProperty('RECENT') || '[]');
  list.push(id);
  if (list.length > 300) list = list.slice(list.length - 300);
  props.setProperty('RECENT', JSON.stringify(list));
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
