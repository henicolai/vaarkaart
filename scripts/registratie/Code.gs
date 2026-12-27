/**
 * VaarKaart — eenmalige registratie (naam + e-mail).
 * Apps Script-project "VaarKaart registraties", als web-app geïmplementeerd (uitvoeren als: ik, toegang: iedereen).
 * De registraties komen in de Google Sheet "VaarKaart registraties" (wordt bij de eerste keer vanzelf aangemaakt).
 */
const BEHEERDER = 'hnicolai@gmail.com';

function blad_() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const id = props.getProperty('sheetId');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('VaarKaart registraties');
    props.setProperty('sheetId', ss.getId());
    const sh = ss.getSheets()[0];
    sh.setName('Registraties');
    sh.appendRow(['tijd', 'naam', 'e-mail', 'apparaat', 'id']);
    sh.setFrozenRows(1);
  }
  return ss.getSheets()[0];
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return json_({ ok: true, dienst: 'VaarKaart registratie' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, fout: 'Ongeldig verzoek' }); }
  const naam = String(req.naam || '').trim().slice(0, 80);
  const email = String(req.email || '').trim().slice(0, 120);
  if (naam.length < 2) return json_({ ok: false, fout: 'Vul je naam in' });
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return json_({ ok: false, fout: 'Ongeldig e-mailadres' });
  const apparaat = String(req.apparaat || '').slice(0, 200), id = String(req.id || '').slice(0, 40);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let sh;
  try {
    sh = blad_();
    sh.appendRow([new Date(), naam, email, apparaat, id]);
  } finally { lock.releaseLock(); }
  try {
    if (MailApp.getRemainingDailyQuota() > 5) {
      MailApp.sendEmail({
        to: BEHEERDER,
        subject: 'VaarKaart: nieuwe registratie – ' + naam,
        body: naam + ' (' + email + ') heeft zich geregistreerd voor VaarKaart.\n\nApparaat: ' + apparaat +
              '\n\nAlle registraties: ' + sh.getParent().getUrl(),
        name: 'VaarKaart'
      });
    }
  } catch (x) { console.error('Mail mislukt: ' + x); }
  return json_({ ok: true });
}

// Eenmalig uitvoeren vanuit de editor: maakt de Sheet aan en vraagt toestemming.
function instellen() {
  const sh = blad_();
  MailApp.getRemainingDailyQuota();
  console.log('Sheet: ' + sh.getParent().getUrl());
}
