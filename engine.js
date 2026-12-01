/* מנוע החוקים של שגרת הטיפוח.
   פונקציות טהורות, בלי תלות ב-Claude או ברשת: מקבלות אירועי יומן ומצב, ומחזירות שגרה ל-7 ימים.
   כל החוקים כאן מבוססים על הכללים שנקבעו בסקיל (routines.md, progression.md) ועל ההעדפות הקבועות של Eli. */
(function (root) {
"use strict";

const DAYS = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const KIND_LABELS = { sun:"☀️ שמש", sea:"🌊 ים/בריכה", sweat:"🏋️ אימון", late:"🌙 לילה מאוחר", yoav:"🏠 אצל יואב", camp:"⛺ קמפינג", important:"⭐ אירוע חשוב", interview:"🎤 ראיון/הרצאה/דייט" };
const KIND_ORDER = ["important","interview","sun","sea","sweat","late","yoav","camp"];
const N = 7;          // ימים בתוכנית
const H = 10;         // ימי יומן שנקראים

/* ---------- עזרי תאריך ---------- */
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const dm = d => `${d.getDate()}.${d.getMonth()+1}`;
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const parseISO = s => { const [y,m,dd] = String(s).slice(0,10).split("-").map(Number); return new Date(y, m-1, dd); };
const diffDays = (a, b) => Math.round((midnight(a) - midnight(b)) / 864e5);
const mins = d => d.getHours()*60 + d.getMinutes();
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (d, h, m=0) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
const overlapMin = (s, e, s2, e2) => Math.max(0, (Math.min(e, e2) - Math.max(s, s2)) / 60000);

/* ---------- סיווג אירועים לפי מילות מפתח ---------- */
const HEB = "\\u0590-\\u05FF";
function has(text, words) {
  const re = new RegExp(`(^|[^${HEB}A-Za-z0-9])[הובלמכש]{0,2}(?:${words})(?![${HEB}A-Za-z0-9])`, "i");
  return re.test(text);
}
const W = {
  camp:      "קמפינג|לינת שטח|לינה בשטח|אוהל|לילה(?: \\S+){0,2} (?:ב|ל)?(?:מדבר|שטח|טבע|נחל|חניון)",
  wedding:   "חתונה|חינה|ברית|אירוסין|בר[ -]?מצווה|בת[ -]?מצווה|צילומים|אירוע משפחתי|אירוע משפחה",
  interview: "ראיון|ראיונות|הרצאה|דייט",
  sea:       "ים|חוף|גלישה|סאפ|שנורקל|צלילה",
  pool:      "בריכה|שחייה",
  sunOnly:   "טיול|פיקניק|פסטיבל|יום כיף|ברביקיו|מנגל|על האש",
  sweat:     "אימון|אימונים|ריצה|ספינינג|HIIT|כושר|קרוספיט|טאבטה",
  calm:      "יוגה|פילאטיס|פילטיס",
  yoav:      "יואב",
  sleep:     "לישון|לינה|ללון|סופ\"ש|סופש|סוף שבוע|אצל"
};
function endsLate(ev) {
  if (ev.allDay) return false;
  const sd = diffDays(ev.end, ev.start);
  if (sd === 0) return mins(ev.end) >= 22*60+30;
  if (sd === 1) return mins(ev.end) < 5*60 && mins(ev.start) >= 17*60;
  return false;
}
function classify(ev) {
  const t = `${ev.title || ""} ${ev.location || ""}`;
  const k = new Set();
  const multi = ev.allDay ? diffDays(ev.end, ev.start) > 1 : (diffDays(ev.end, ev.start) >= 1 && mins(ev.end) > 0);
  const calm = has(t, W.calm);
  if (has(t, W.camp)) k.add("camp");
  if (has(t, W.wedding)) { k.add("important"); if (!ev.allDay && mins(ev.start) < 17*60) k.add("sun"); }
  if (has(t, W.interview)) k.add("interview");
  if (has(t, W.sea)) { k.add("sea"); k.add("sun"); }
  if (has(t, W.pool)) k.add("sea");
  if (has(t, W.sunOnly)) k.add("sun");
  if (!calm && has(t, W.sweat)) k.add("sweat");
  if (has(t, W.yoav)) {
    const lateEnd = !ev.allDay && mins(ev.end) >= 21*60+30 && diffDays(ev.end, ev.start) <= 1;
    if (multi || lateEnd || ev.allDay || has(t, W.sleep)) k.add("yoav");
  }
  if (!k.has("yoav") && !k.has("camp") && endsLate(ev)) k.add("late");
  return KIND_ORDER.filter(x => k.has(x));
}

/* ---------- דגלים לכל יום ---------- */
function eventsCount(e) { // כמה לילות האירוע מכסה
  let n = 0;
  for (let d = midnight(e.start), i = 0; d < e.end && i < 30; d = addDays(d, 1), i++) {
    const nextMid = addDays(d, 1);
    if (e.start < nextMid && e.end > nextMid) n++;
  }
  return n;
}
function timeLabel(e, date) {
  if (e.allDay) return "";
  const ds = midnight(date), de = addDays(ds, 1);
  const s = e.start > ds ? e.start : null, en = e.end < de ? e.end : null;
  if (s && en) return ` ${hhmm(s)}–${hhmm(en)}`;
  if (s) return ` מ-${hhmm(s)}`;
  if (en) return ` עד ${hhmm(en)}`;
  return "";
}
const EMOJI = { sun:"☀️", sea:"🌊", sweat:"🏋️", late:"🌙", yoav:"🏠", camp:"⛺", important:"⭐", interview:"🎤" };
function computeDay(date, events) {
  const ds = midnight(date), de = addDays(ds, 1);
  const f = { date: ds, sun:false, sea:false, sweat:false, late:false, yoavNight:false, yoavNights:0, campNight:false, campReturn:false,
              important:null, eveningBusy:false, evTexts:[] };
  for (const e of events) {
    if (!(e.start < de && e.end > ds)) continue;
    const k = new Set(e.kinds || []);
    const s = e.start > ds ? e.start : ds, en = e.end < de ? e.end : de;
    const emo = KIND_ORDER.filter(x => k.has(x)).map(x => EMOJI[x]).join("");
    f.evTexts.push(`${emo ? emo + " " : ""}${e.title}${timeLabel(e, ds)}`);
    if (!e.allDay && s < at(ds,21) && en > at(ds,18,30)) f.eveningBusy = true;
    if (k.has("late") && !e.allDay && en > at(ds,19)) f.eveningBusy = true;
    // שמש
    if (k.has("sun") && (e.allDay || overlapMin(s, en, at(ds,9), at(ds,17)) >= 90)) f.sun = true;
    if (k.has("camp") && (e.allDay || overlapMin(s, en, at(ds,10), at(ds,16)) >= 120)) f.sun = true;
    // מים / זיעה: חפיפה ביום שבו האירוע נגמר
    if (e.end <= de) { if (k.has("sea")) f.sea = true; if (k.has("sweat")) f.sweat = true; }
    // לילה מאוחר
    if (k.has("late") || k.has("important") || k.has("interview")) {
      const endedLate = !e.allDay && ((e.end <= de && e.end > ds && mins(e.end) >= 22*60+30) || (e.end > de && e.end <= at(ds,29) && e.start >= at(ds,17)));
      if (endedLate) f.late = true;
    }
    // לינה מחוץ לבית
    const coversMidnight = e.start < de && e.end > de;
    if (k.has("yoav") && (coversMidnight || e.allDay || (!e.allDay && e.end <= de && e.start >= ds && mins(e.end) >= 21*60))) { f.yoavNight = true; f.yoavNights = Math.max(f.yoavNights, Math.max(1, eventsCount(e))); }
    if (k.has("camp") && (coversMidnight || e.allDay)) f.campNight = true;
    if (k.has("camp") && e.start < ds && e.end > ds && e.end <= de) f.campReturn = true;
    // אירוע חשוב
    if ((k.has("important") || k.has("interview")) && e.start >= ds && e.start < de && !f.important)
      f.important = { type: k.has("important") ? "big" : "interview", title: e.title, start: e.start, allDay: e.allDay };
  }
  return f;
}

/* ---------- מוצרים ומסלולים ---------- */
function makeCtx(products, tracking, startNowIds, today) {
  const byId = id => products.find(p => p.id === id);
  const status = id => byId(id)?.status;
  const startsMap = (tracking && tracking.starts) || {};
  const inUse = id => (startNowIds || []).includes(id) || status(id) === "בשימוש";
  const startOf = id => {
    if ((startNowIds || []).includes(id)) return today;
    if (status(id) !== "בשימוש") return null;
    return startsMap[id] ? parseISO(startsMap[id]) : today;
  };
  return { byId, status, inUse, startOf };
}

/* ---------- בניית השגרה ---------- */
function buildPlan(opts) {
  const N = Math.max(1, Math.min(9, (opts.days | 0) || 7));   // ימים בתוכנית (ברירת מחדל 7)
  const today = midnight(opts.today || new Date());
  const now = opts.now || new Date();
  const events = (opts.events || []).map(e => ({ ...e, kinds: e.kinds || classify(e) }));
  events.forEach(e => { e._nights = eventsCount(e); });
  const inputs = opts.inputs || {};
  const products = opts.products || [];
  const tracking = opts.tracking || { washes: [], skin_log: [], starts: {} };
  const startNow = (inputs.startNow || []).slice();
  const C = makeCtx(products, tracking, startNow, today);
  const pimple = !!inputs.pimple;
  const skin = inputs.skin || "תקין";
  const pauseActives = skin === "גירוי משמעותי";
  const reasons = Array.from({length:N}, () => []);
  const summaryChanges = [], alerts = [], reminders = [];

  const ovr = {};   // שינויים ידניים לפי אינדקס יום: { wash: true/false, pm: "oil"|... }
  Object.entries(inputs.overrides || {}).forEach(([k, v]) => { const i = diffDays(parseISO(k), today); if (i >= 0 && i < N) ovr[i] = v; });
  const flags = Array.from({length:H}, (_, i) => computeDay(addDays(today, i), events));
  const dow = i => addDays(today, i).getDay();
  const isImp = i => !!flags[i]?.important;
  const bigImp = i => flags[i]?.important?.type === "big";

  /* ---- חפיפות ---- */
  const forced = {};                       // i -> {why, kind, soft, ellips, longMask}
  for (let i = 0; i < N; i++) {
    if (flags[i].sea)   forced[i] = { why: "אחרי ים/בריכה", kind: "water", ellips: true };
    else if (flags[i].sweat) forced[i] = { why: "אחרי אימון", kind: "water" };
    if (flags[i].campReturn) forced[i] = { ...(forced[i]||{}), why: "חזרה מקמפינג: חפיפה מלאה", kind: "camp", longMask: true, ellips: true };
  }
  for (let k = 0; k < H; k++) {
    if (!isImp(k)) continue;
    const j = k - 2;
    if (j >= 0 && j < N) forced[j] = { ...(forced[j]||{}), why: `חפיפה יומיים לפני ${flags[k].important.title}`, kind: "d2", longMask: true, ellips: true };
    const d1 = k - 1;
    if (d1 >= 0 && d1 < N && forced[d1] && forced[d1].kind === "water") forced[d1].soft = true;
  }
  const isD1 = i => { for (let k = 0; k < H; k++) if (isImp(k) && k - 1 === i) return true; return false; };
  const blocked = i => i >= N ? false : (flags[i].yoavNight || flags[i].campNight || isD1(i));

  const histIdx = ((tracking.washes) || []).map(s => diffDays(parseISO(s), today)).filter(x => x <= 0);
  if (inputs.lastWash) histIdx.push(Math.min(0, diffDays(parseISO(inputs.lastWash), today)));
  histIdx.sort((a,b) => a-b);
  let last = histIdx.length ? histIdx[histIdx.length-1] : -3;
  const washIdx = histIdx.slice();
  const washAt = {};
  for (let i = 0; i < N; i++) {
    const ds = i - last;
    if (ovr[i] && ovr[i].wash !== undefined) {
      if (ovr[i].wash) { washAt[i] = forced[i] ? { ...forced[i] } : { why: "נבחרה ידנית", kind: "manual" }; washIdx.push(i); last = i; }
      continue;
    }
    if (forced[i]) { washAt[i] = { ...forced[i] }; washIdx.push(i); last = i; continue; }
    if (blocked(i)) continue;
    if ((forced[i+1] || forced[i+2]) && ds < 5) continue;
    const recent = washIdx.filter(x => x >= i-6 && x <= i-1).length;
    if (recent >= 2 && ds < 5) continue;
    let doWash = ds >= 3;
    if (!doWash && ds >= 2) {
      // הקדמה לפני יציאה: אם הימים הבאים חסומים
      let n = i + 1; while (n < N && blocked(n)) n++;
      const stretch = n - (i + 1);
      if (stretch >= 2 || (stretch >= 1 && n - last > 5)) doWash = true;
    }
    if (doWash) { washAt[i] = { why: `${ds} ימים אחרי החפיפה הקודמת`, kind: "regular" }; washIdx.push(i); last = i; }
  }
  // מועד החפיפה ביום (בוקר/ערב) והחלפת סרום/Ellips
  let ends = tracking.hairEnds === "ellips" ? "serum" : "ellips";
  Object.keys(washAt).map(Number).sort((a,b)=>a-b).forEach(i => {
    const w = washAt[i];
    w.time = flags[i].eveningBusy ? "morning" : "evening";
    if (w.ellips) { w.ends = "ellips"; ends = "serum"; }
    else { w.ends = ends; ends = ends === "ellips" ? "serum" : "ellips"; }
  });
  const hairEndsLast = (() => { const idx = Object.keys(washAt).map(Number).sort((a,b)=>a-b); return idx.length ? washAt[idx[idx.length-1]].ends : tracking.hairEnds; })();

  /* ---- סוגי ערב ---- */
  const forcedType = Array(N).fill(null);
  const noOil = Array(N).fill(false);
  for (let i = 0; i < N; i++) {
    const f = flags[i];
    if (f.campNight) { forcedType[i] = "camp"; reasons[i].push("קמפינג: שגרת מינימום בשטח, בלי רכיבים פעילים ובלי שמן"); }
    else if (f.campReturn) { forcedType[i] = "heal"; reasons[i].push("חזרה מקמפינג: ערב החלמה"); }
    else if (f.yoavNight) { forcedType[i] = "yoav"; reasons[i].push("אצל יואב: הערכה הקבועה, בלי שמן ובלי מסכה"); }
    else {
      let t = null;
      for (let k = 0; k < H; k++) {
        if (!isImp(k)) continue;
        const big = bigImp(k);
        if (big && i === k-2) { t = "mask"; reasons[i].push("יומיים לפני אירוע חשוב: ערב מסכה"); }
        else if (big && i === k-1) { t = "hydration"; reasons[i].push("ערב לפני אירוע חשוב: ערב לחות עם רטיות עיניים, בלי שמן"); }
        else if (!big && i === k-1) { t = "regular"; reasons[i].push("ערב לפני ראיון: רטיות עיניים, בלי שמן"); }
        if (t) break;
      }
      if (t) forcedType[i] = t;
      else if (f.late) { forcedType[i] = "min"; reasons[i].push("חזרה אחרי 22:30: שגרת מינימום, בלי חפיפה בערב ובלי שמן"); }
      else if (f.sun) { forcedType[i] = "heal"; reasons[i].push("יום שמש: ערב החלמה בלי שמן"); }
      else if (isImp(i)) { forcedType[i] = "regular"; reasons[i].push("יום אירוע חשוב: ערב רגיל, בלי שמן"); }
    }
    if (forcedType[i] === "regular") noOil[i] = true;
  }
  const free = i => i != null && i >= 0 && i < N && !forcedType[i] && !noOil[i];
  const idxDow = d => { for (let i = 0; i < N; i++) if (dow(i) === d) return i; return null; };
  const pmType = Array(N).fill("regular");
  for (let i = 0; i < N; i++) if (forcedType[i]) pmType[i] = forcedType[i];
  // ערב שמן ראשון (ראשון, ואם יש אילוץ אז שני), שני (שלישי, ואם אילוץ או שהראשון זז: רביעי, ואז הפנוי הבא)
  const sun = idxDow(0), mon = idxDow(1), tue = idxDow(2), wed = idxDow(3);
  let o1 = null;
  if (free(sun)) o1 = sun; else if (free(mon)) { o1 = mon; reasons[mon].push("ערב השמן הראשון הועבר לשני כי בראשון יש אילוץ"); }
  let o2 = null;
  const movedFirst = o1 !== null && o1 === mon;
  if (!movedFirst && free(tue) && tue !== o1) o2 = tue;
  else {
    const start = wed;
    if (start != null) for (let i = start; i < N && o2 === null; i++) { if (dow(i) === 6) continue; if (free(i) && i !== o1) o2 = i; }
    if (o2 !== null) reasons[o2].push("ערב השמן השני הועבר לכאן כי שלישי תפוס או שהראשון הועבר");
  }
  [o1, o2].forEach(i => { if (i != null) pmType[i] = "oil"; });
  const sat = idxDow(6);
  let maskI = null;
  if (free(sat) && pmType[sat] === "regular") maskI = sat;
  else { const fri = idxDow(5); if (free(fri) && pmType[fri] === "regular") { maskI = fri; reasons[fri].push("ערב המסכה הועבר לשישי כי בשבת יש אילוץ"); } }
  if (maskI != null) pmType[maskI] = "mask";
  Object.keys(ovr).forEach(i => { if (ovr[i].pm) { pmType[i] = ovr[i].pm; reasons[i].push("סוג הערב נבחר ידנית"); } });

  /* ---- רכיבים פעילים ---- */
  const startAz = C.startOf("p12"), startRet = C.startOf("p13"), startTxa = C.startOf("p14"), startTim = C.startOf("p15"), startFan = C.startOf("p16");
  const retinolNight = Array(N).fill(false), azelaicNight = Array(N).fill(false), fankolNight = Array(N).fill(false);
  const eligibleEvening = i => ["regular","oil","mask","hydration"].includes(pmType[i]) || (pmType[i] === "yoav" && flags[i].yoavNights > 1);
  const nextSun = i => i + 1 < H && flags[i+1].sun;
  if (!pauseActives) {
    if (startRet) {
      for (let i = 0; i < N; i++) {
        const dd = diffDays(addDays(today, i), startRet); if (dd < 0) continue;
        const wk = Math.floor(dd / 7);
        const offs = wk < 2 ? [0,3] : wk < 4 ? [0,2,4] : null;
        const hit = offs ? offs.includes(dd % 7) : (dd % 2 === 0);
        if (!hit || !eligibleEvening(i) || pmType[i] === "yoav") continue;
        if (nextSun(i) || isD1(i)) { reasons[i].push("בלי רטינול בערב שלפני יום שמש או אירוע חשוב"); continue; }
        retinolNight[i] = true;
      }
    }
    if (startAz && !startRet) {
      for (let i = 0; i < N; i++) {
        const dd = diffDays(addDays(today, i), startAz); if (dd < 0) continue;
        if (!eligibleEvening(i)) continue;
        if (dd < 14 && dd % 2 !== 0) continue;
        azelaicNight[i] = true;
      }
    }
    if (startFan) {
      for (let i = 0; i < N; i++) {
        const dd = diffDays(addDays(today, i), startFan); if (dd < 0) continue;
        if (!eligibleEvening(i) || retinolNight[i] || pmType[i] === "yoav") continue;
        const wk = Math.floor(dd / 7);
        const hit = wk < 4 ? [1,3,5].includes(dd % 7) : (dd % 2 === 0);
        if (hit) fankolNight[i] = true;
      }
    }
  }
  const azMorning = !!startAz && !!startRet && !pauseActives;

  /* ---- בניית טקסט הימים ---- */
  const vitC = startTim ? "ויטמין C Timeless 20%" : "ויטמין C של BoJ";
  const NIA = pimple ? "סרום ניאצינמיד על כל הפנים, מסביב למדבקה" : "סרום ניאצינמיד על כל הפנים (כולל הסנטר)";
  const PATCH = "🩹 מדבקת פצעונים על הפצעון בסנטר (על עור נקי ויבש, לפני הסרום והקרם)";
  const MICELLAR = "מים מיסלריים", SOAP = "סבון SeboCalm";
  const PAN = "קרם פנתנול";
  const dayObjs = [];
  const packList = () => ["סבון SeboCalm", vitC, "קרם סנטלה", "קרם הגנה", "מים מיסלריים", "סרום ניאצינמיד", "קרם פנתנול", "קרם תלתלים"];

  for (let i = 0; i < N; i++) {
    const date = addDays(today, i), f = flags[i];
    const d = { day: DAYS[date.getDay()], date: dm(date), iso: iso(date), events: "", changed: false, am: [], pm_type: "", pm: [], hair_am: "",
                wash: false, wash_products: [], extras: [], why: "" };
    d.events = f.evTexts.length ? f.evTexts.join(" · ") : "–";
    const wA = washAt[i];
    const prevWash = washAt[i-1] || (i === 0 && histIdx.includes(-1));
    const extras = d.extras;

    // בוקר
    const amSteps = [];
    if (pimple) amSteps.push("להסיר את מדבקת הפצעונים");
    const campMorning = i > 0 && flags[i-1].campNight;
    const importantToday = isImp(i);
    if (campMorning && !(flags[i-1] && false)) {
      amSteps.push("קרם הגנה SPF50 (בימי שמש לחדש כל שעתיים)", "ויטמין C רק אם קל להביא");
    } else {
      amSteps.push(SOAP);
      if (!(startTim && diffDays(date, startTim) < 7 && diffDays(date, startTim) % 2 === 1)) amSteps.push(vitC);
      if (azMorning) amSteps.push("אזלאית Kisocare (כמות אפונה על הלחיים, השפם והסנטר)");
      if (importantToday) amSteps.push("רולר עיניים קר מהמקרר");
      amSteps.push(startTxa ? "PURCELL TXA (במקום קרם הסנטלה)" : "קרם סנטלה");
      amSteps.push(f.sun ? "קרם הגנה SPF50 בכמות נדיבה (שתי אצבעות לפנים ולצוואר)" : "קרם הגנה SPF50");
    }
    d.am = amSteps;

    // שיער בבוקר
    let hair = "הרטבה קלה ← קרם תלתלים";
    if (wA && wA.time === "morning") hair = "חפיפה בבוקר (ראי בלוק החפיפה)";
    else if (prevWash) hair += " ← סרום Leaves על הקצוות (יום אחרי חפיפה)";
    if (importantToday) hair = "הרטבה קלה ← קרם תלתלים ← קפסולת Ellips על הקצוות";
    const departCamp = f.campNight && !(i > 0 && flags[i-1].campNight);
    const departYoav = f.yoavNight && !(i > 0 && flags[i-1].yoavNight);
    if (f.sea) hair = "הרטבה במים מתוקים ← ספריי Argania ← מעט קוקוס או קפסולת Ellips על הקצוות ← קוקו או צמה";
    if (departCamp) hair = "ספריי Argania או מעט קוקוס על הקצוות ← קוקו או צמה";
    if (f.yoavNight && i > 0 && flags[i-1].yoavNight) hair = "קרם תלתלים";
    d.hair_am = hair;

    // חפיפה
    if (wA) {
      d.wash = true;
      const prep = "אופציונלי, 1–2 שעות לפני: שמן קוקוס על האורכים + כמה טיפות קיק על הקרקפת";
      if (wA.soft) {
        d.wash_products = ["שטיפה טובה של הקרקפת במים, בלי שמפו", "מסכת Leaves על האורכים 10 דק'", "ספריי Argania", "קרם תלתלים", "קפסולת Ellips על הקצוות"];
        reasons[i].push(`${wA.why} ביום שלפני אירוע חשוב: שטיפה ומסכה בלבד, בלי שמפו. החפיפה המלאה כבר הייתה יומיים לפני`);
      } else {
        d.wash_products = [prep, "שמפו Leaves על הקרקפת", `מסכת Leaves ${wA.longMask ? (wA.kind === "camp" ? "15 דק'" : "15–20 דק'") : "5–10 דק'"}`, "ספריי Argania", "קרם תלתלים",
          wA.ends === "ellips" ? "קפסולת Ellips על הקצוות (½–1 קפסולה)" : "כמה טיפות סרום Leaves על הקצוות"];
        reasons[i].push(wA.kind === "regular" ? `חפיפה: ${wA.why}` : wA.why);
      }
      extras.push(wA.time === "morning" ? (i === 0 ? "חפיפה היום, לפני היציאה" : "חפיפה בבוקר, לפני היציאה") : "חפיפה בערב. כדאי מוקדם מספיק כדי שהשיער יתייבש לפני השינה");
      if (blockedWashNote(i)) reasons[i].push(blockedWashNote(i));
    }

    // ערב
    const t = pmType[i];
    const pm = [];
    const patch = () => { if (pimple) pm.push(PATCH); };
    const azelaicStep = "אזלאית Kisocare (כמות אפונה על הלחיים, השפם והסנטר)";
    const retinolSteps = () => [PAN + " (שכבה דקה)", "רטינול DERMA E, 3–4 טיפות", PAN];
    if (t === "camp") {
      d.pm_type = "שגרת מינימום";
      pm.push("מגבונים או מים מיסלריים על פד"); patch(); pm.push(PAN);
    } else if (t === "min") {
      d.pm_type = "שגרת מינימום";
      pm.push(MICELLAR + " (ניקוי כפול אם היה איפור)", SOAP); patch(); pm.push(PAN, "אם יש כוח: ניאצינמיד לפני הקרם" + (pimple ? ", מסביב למדבקה" : ""));
      if (i > 0 || true) { /* בלי חפיפה ובלי שמן */ }
    } else if (t === "heal") {
      d.pm_type = "ערב החלמה";
      pm.push(MICELLAR, SOAP); patch(); pm.push(NIA, "קרם פנתנול בשכבה נדיבה");
    } else if (t === "yoav") {
      d.pm_type = "ערכת יואב";
      pm.push(MICELLAR, SOAP); patch();
      if (retinolNight[i]) { pm.push(NIA, ...retinolSteps()); } else { if (azelaicNight[i]) pm.push(azelaicStep); pm.push(NIA, PAN); }
    } else if (t === "hydration") {
      d.pm_type = "ערב לחות";
      pm.push(MICELLAR, SOAP); patch(); pm.push("רטיות עיניים 15 דק' (על עור נקי, לפני הסרומים)");
      if (azelaicNight[i]) pm.push(azelaicStep);
      pm.push(NIA, "רולר עיניים", PAN + " (בלי שמן)");
    } else if (t === "mask") {
      d.pm_type = "ערב מסכה";
      pm.push(MICELLAR, SOAP); patch(); if (azelaicNight[i]) pm.push(azelaicStep);
      pm.push(NIA, "שכבה עבה של קרם פנתנול כמסכת לילה" + (pimple ? " (על הסנטר רק שכבה דקה)" : ""));
      extras.push("מסכת לילה ביתית לפנים");
    } else { // regular / oil
      d.pm_type = t === "oil" ? "ערב שמן" : "ערב רגיל";
      pm.push(MICELLAR, SOAP); patch();
      if (retinolNight[i]) { pm.push(NIA, "רולר עיניים", ...retinolSteps()); }
      else {
        if (azelaicNight[i]) pm.push(azelaicStep);
        if (fankolNight[i]) pm.push("FANKOL (שכבה דקה על הפנים, בלי להתקרב לעיניים)");
        pm.push(NIA, "רולר עיניים", PAN);
      }
      if (t === "oil") pm.push("2–3 טיפות שמן ויטמין E על הלחיים ומסביב לעיניים (לא על הסנטר)");
      if (isD1(i) && flags.some((x, k) => x.important && x.important.type === "interview" && k - 1 === i)) pm.splice(2 + (pimple?1:0), 0, "רטיות עיניים 15 דק' (על עור נקי, לפני הסרומים)");
    }
    d.pm = pm;
    if (retinolNight[i]) reasons[i].push("ערב רטינול (עם פנתנול לפני ואחרי)");
    if (azelaicNight[i]) reasons[i].push("ערב אזלאית");
    if (fankolNight[i]) reasons[i].push("ערב FANKOL");

    // תוספות
    if (f.sun) extras.push("☀️ קרם הגנה בתיק: לחדש כל שעתיים ואחרי מים. כובע.");
    if (f.sea) extras.push("🌊 לפני הים/הבריכה: להרטיב שיער במים מתוקים, ספריי Argania, מעט קוקוס או Ellips על הקצוות, קוקו או צמה. אחרי: חפיפה מלאה היום");
    if (f.sweat) extras.push("🏋️ אחרי האימון: לשטוף פנים בסבון. אם האימון היה בבוקר, להחזיר קרם הגנה");
    if (departCamp) extras.push("🎒 לארוז לקמפינג: מגבונים או מים מיסלריים, קרם פנתנול, קרם הגנה, ויטמין C אם קל, ספריי Argania או קוקוס" + (pimple ? ", מדבקות פצעונים" : ""));
    if (f.campReturn) extras.push("⛺ חזרה מקמפינג: חפיפה מלאה (מסכה 15 דק', Ellips). אם חוזרים אחרי 23:00: לפחות שטיפה עם מסכת Leaves, וחפיפה מלאה בבוקר");
    if (departYoav) extras.push("🎒 לארוז ליואב: " + packList().join(", ") + (pimple ? ", מדבקות פצעונים" : "") + (flags[i].yoavNights > 1 ? (startAz && !startRet ? ", אזלאית" : startRet ? ", רטינול" : "") : ""));
    for (let k = 0; k < H; k++) {
      if (!isImp(k)) continue;
      const big = bigImp(k);
      if (big && i === k-3) extras.push("שמן קוקוס + כמה טיפות קיק על השיער לכל הלילה (הכנה לחפיפה)");
      if (big && i === k-1) extras.push("כמה טיפות סרום Leaves על הקצוות. מסכת פנים ביתית אם יש זמן");
      if (i === k) extras.push("בוקר האירוע: רולר עיניים קר, ואם יש זמן רטיות עיניים 15–20 דק' לפני האיפור. בחזרה הביתה: ניקוי כפול, גם אם מאוחר");
    }
    d.extras = extras;
    d.why = reasons[i].filter(Boolean).join(". ");
    d.changed = reasons[i].some(x => !/^ערב (אזלאית|רטינול|FANKOL)/.test(x) && !/^חפיפה: \d+ ימים/.test(x));
    dayObjs.push(d);
  }
  function blockedWashNote() { return ""; }

  /* ---- התקדמות (🔔) ---- */
  const impDates = []; for (let k = 0; k < H; k++) if (isImp(k)) impDates.push({ k, f: flags[k] });
  const nextImp = impDates[0] ? `${DAYS[flags[impDates[0].k].date.getDay()]} ${dm(flags[impDates[0].k].date)} (${impDates[0].f.important.title})` : null;
  const skinOk = since => {
    const entries = (tracking.skin_log || []).filter(x => !since || parseISO(x.week_start) >= since);
    return entries.every(x => x.reaction === "תקין") && skin === "תקין";
  };
  const days = (id) => { const s = C.startOf(id); return s ? diffDays(today, s) : -1; };
  const seq = [];
  if (!C.inUse("p12")) seq.push({ id:"p12", name:"אזלאית Kisocare", ok:true, how:"שבועיים ערב כן ערב לא, אחר כך כל ערב" });
  else if (!C.inUse("p13")) seq.push({ id:"p13", name:"רטינול DERMA E", ok: days("p12") >= 28 && skinOk(C.startOf("p12")), need:"צריך 4 שבועות \"תקין\" על אזלאית", how:"פעמיים בשבוע עם פנתנול לפני ואחרי. האזלאית עוברת לבוקר. לא בהריון ובהנקה" });
  else if (!C.inUse("p14")) seq.push({ id:"p14", name:"PURCELL TXA", ok: days("p13") >= 56 && skinOk(C.startOf("p13")), need:"צריך 8 שבועות יציבים על רטינול", how:"בוקר, במקום קרם הסנטלה" });
  else if (!C.inUse("p16")) seq.push({ id:"p16", name:"FANKOL", ok: days("p14") >= 28 && skinOk(C.startOf("p14")), need:"צריך 4 שבועות יציבים על PURCELL", how:"ערב, 3 פעמים בשבוע בערבים בלי רטינול" });
  if (C.status("p04") === "נגמר" && !C.inUse("p15")) seq.unshift({ id:"p15", name:"Timeless 20% C", ok:true, how:"בוקר, בשבוע הראשון כל בוקר שני" });
  const sug = seq[0];
  if (sug) {
    const st = C.status(sug.id);
    if (st === "בבית") {
      if (!sug.ok) alerts.push({ text: `${sug.name} בבית, אבל עוד לא הזמן. ${sug.need || ""}`.trim(), startId: null });
      else if (nextImp) alerts.push({ text: `🔔 הגיע הזמן ל${sug.name}, אבל יש אירוע חשוב (${nextImp}). לא מתחילים רכיב חדש בשבועיים שלפני אירוע חשוב, אז כדאי לדחות.`, startId: sug.id, blocked: true });
      else if (skin !== "תקין") alerts.push({ text: `${sug.name} בבית. העור הגיב עם גירוי, ולכן לא מתקדמים השבוע.`, startId: null });
      else alerts.push({ text: `🔔 אפשר להתחיל השבוע את ${sug.name}: ${sug.how}. ודאי שאין אירוע חשוב בשבועיים הקרובים.`, startId: sug.id });
    } else if (st === "בדרך") {
      alerts.push({ text: `${sug.name} עוד לא הגיע. כשיגיע, לסמן "הגיע" במסך "מה בהמשך".`, startId: null });
    }
  }
  if (pauseActives) alerts.push({ text: "גירוי משמעותי: השבוע בלי רכיבים פעילים, ערבי החלמה. אחרי שהעור נרגע חוזרים שלב אחורה בעדינות.", startId: null });
  if (skin === "קצת גירוי") alerts.push({ text: "קצת גירוי: נשארים באותו שלב ולא מעלים תדירות.", startId: null });
  if (C.inUse("p13") && skin !== "תקין") alerts.push({ text: "אם יש יובש או מתיחות בתקופת רטינול/אזלאית, אפשר להוסיף סרום היאלורוני פשוט על עור לח.", startId: null });

  /* ---- סיכום ושורת תזכורות ---- */
  const events_summary = events.filter(e => (e.kinds || []).length && e.end > today && e.start < addDays(today, H))
    .map(e => ({ text: `${dm(e.start)} ${e.title}`, category: (e.kinds || []).map(x => KIND_LABELS[x]).join(" + ") }));
  dayObjs.forEach(d => { if (d.changed && d.why) summaryChanges.push(`${d.day} ${d.date}: ${d.why}`); });
  const washDays = Object.keys(washAt).map(Number).sort((a,b)=>a-b).map(i => `${dayObjs[i].day} ${dayObjs[i].date}${washAt[i].time === "morning" ? " בבוקר" : ""}${washAt[i].soft ? " (שטיפה בלבד)" : ""}`);
  reminders.push(`חפיפות השבוע: ${washDays.length ? washDays.join(", ") : "אין"}`);
  if (pimple) reminders.push("🩹 כל ערב, עד שהפצעון נרגע: מדבקת פצעונים על הסנטר, ומורידים בבוקר. בלי שמן ויטמין E על האזור, ולא ללחוץ");
  for (let k = N; k < H; k++) {
    const f = flags[k];
    const bits = [];
    if (f.important) bits.push(`אירוע חשוב: ${f.important.title}`);
    if (f.campNight) bits.push("קמפינג");
    if (f.yoavNight) bits.push("לינה אצל יואב");
    if (bits.length) reminders.push(`${DAYS[f.date.getDay()]} ${dm(f.date)}: ${bits.join(", ")}${f.important ? `. החפיפה לפני האירוע תהיה ב-${DAYS[addDays(f.date,-2).getDay()]} ${dm(addDays(f.date,-2))}` : ""}`);
  }
  const waiting = products.filter(p => p.status === "בדרך").map(p => p.short);
  if (waiting.length) reminders.push(`עוד לא הגיעו: ${waiting.join(", ")}. כשיגיעו, לסמן "הגיע" במסך "מה בהמשך"`);
  if (inputs.note) reminders.push(`הערה שלי: ${inputs.note}`);

  return {
    summary: { events: events_summary, changes: summaryChanges, alerts },
    plan: { title: `שגרת טיפוח ${dayObjs[0].date}–${dayObjs[N-1].date}`, week_start: iso(today), days: dayObjs, reminders },
    startedNow: startNow, hairEnds: hairEndsLast
  };
}

const api = { buildPlan, classify, KIND_LABELS, KIND_ORDER, DAYS, iso, dm, addDays, parseISO, diffDays, midnight };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.BeautyEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
