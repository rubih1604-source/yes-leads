/**
 * ============================================================
 *  טופס שלא שויך, ומטמון שהתרוקן בשקט
 * ============================================================
 *
 *  שתי צורות של אותה תקלה: ליד נוחת אצלך במקום אצל הקונה,
 *  **בלי שום סימן**. אחת בגלל שיוך חסר, אחת בגלל גמגום
 *  של המסד. שתיהן נבדקות כאן.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  UNMAPPED_TITLE,
  mappingKey,
  shouldWarn,
  type UnmappedInput,
} from "../lib/unmapped-form";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error("     " + (err instanceof Error ? err.message : String(err)));
  }
}

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const base: UnmappedInput = { leadId: "l1", matchedOn: null };

/* ============================================================
 *  1. מתי מתריעים
 * ========================================================= */
console.log("\nמתי מתריעים על טופס לא משויך");

test("**ליד ששויך לא מייצר התראה**", () => {
  /**
   * `matchedOn` מלא פירושו שמנגנון כלשהו תפס אותו. התראה
   * כאן הייתה רעש על מצב תקין.
   */
  assert.equal(
    shouldWarn({ ...base, matchedOn: "ערוץ: אלעד · טלוויזיה", formId: "123" }),
    false
  );
});

test("ליד שלא שויך, עם מזהה טופס, כן מתריע", () => {
  assert.equal(shouldWarn({ ...base, formId: "998877" }), true);
});

test("**בלי שום מזהה אין התראה, כי אין על מה להצביע**", () => {
  /**
   * "טופס לא ידוע" בלי שם או מזהה היא התראה שאי אפשר
   * לפעול לפיה, וכזו רק מלמדת לדלג על התראות.
   */
  assert.equal(shouldWarn(base), false);
  assert.equal(shouldWarn({ ...base, formId: "  ", campaign: "" }), false);
});

test("שם קמפיין לבדו מספיק", () => {
  assert.equal(shouldWarn({ ...base, campaign: "מצטרפים ל-yes" }), true);
});

/* ============================================================
 *  2. המפתח
 * ========================================================= */
console.log("\nהמפתח שמזהה את הטופס");

test("מזהה קודם לשם, ושם קודם לקמפיין", () => {
  /** אותו סדר עדיפויות של שרשרת ההכרעה עצמה */
  assert.equal(
    mappingKey({ ...base, formId: "111", formName: "טופס", campaign: "קמפיין" }),
    "111"
  );
  assert.equal(mappingKey({ ...base, formName: "טופס", campaign: "ק" }), "טופס");
  assert.equal(mappingKey({ ...base, campaign: "ק" }), "ק");
  assert.equal(mappingKey(base), null);
});

test("רווחים לא יוצרים מפתח מדומה", () => {
  assert.equal(mappingKey({ ...base, formId: "   " }), null);
  assert.equal(mappingKey({ ...base, formId: " 42 " }), "42");
});

/* ============================================================
 *  3. התראה אחת, לא אחת לכל ליד
 * ========================================================= */
console.log("\nכמה התראות");

const src = read("../lib/unmapped-form.ts");

test("**יש בדיקה של התראה קיימת לפני יצירת אחת חדשה**", () => {
  /**
   * טופס שלא שויך מייצר עשרות לידים ביום. עשרות התראות
   * זהות היו קוברות את ההתראה האמיתית, וזה גרוע יותר
   * מאפס התראות - כי זה נראה כאילו יש כיסוי.
   */
  assert.ok(src.includes("findFirst"), "אין בדיקת כפילות");
  assert.ok(src.includes("read: false"), "התראה שנקראה חוסמת התראה חדשה לנצח");
  assert.ok(src.includes("contains: key"), "הכפילות לא נבדקת לפי הטופס");
});

test("הליד מסומן, כדי שאפשר יהיה למצוא אותו בדיעבד", () => {
  /** ההתראה נקראת ונעלמת. הסימון על הליד נשאר. */
  assert.ok(src.includes("needsMapping: true"), "הליד לא מסומן");
});

test("הכותרת קבועה, אחרת אי אפשר למצוא התראה קודמת", () => {
  assert.ok(UNMAPPED_TITLE.length > 0);
  assert.ok(src.includes("title: UNMAPPED_TITLE"));
});

/* ============================================================
 *  4. החיבור לקליטה
 * ========================================================= */
console.log("\nהחיבור לקליטה");

const intake = read("../app/api/webhooks/leadmanager/route.ts");

test("**ההתראה רצה אחרי שהליד נולד, ולא לפני**", () => {
  /**
   * הקליטה היא העבודה; ההתראה היא תוספת. תוספת שרצה
   * לפני, או שלא עטופה, יכולה להפיל קליטה - וזו בדיוק
   * התקלה שכבר עלתה כאן ביוקר.
   */
  const at = intake.indexOf("warnUnmappedForm");
  assert.ok(at > -1, "ההתראה לא מחוברת לקליטה");

  const created = intake.indexOf("resultLeadId = lead.id");
  assert.ok(created > -1 && created < at, "ההתראה רצה לפני שהליד נוצר");

  assert.ok(
    intake.slice(at, at + 600).includes(".catch(() => null)"),
    "כישלון של ההתראה יכול להפיל את הקליטה"
  );
});

test("מתריעים רק כשאף אחד לא תפס את הליד", () => {
  assert.ok(
    intake.includes("!channel.matchedOn"),
    "ההתראה לא מותנית בכך שאף מנגנון לא תפס"
  );
});

/* ============================================================
 *  5. המטמון שהתרוקן בשקט
 * ========================================================= */
console.log("\nהמטמון של הערוצים");

const channels = read("../lib/channels.ts");

test("**תוצאה ריקה אחרי כישלון לא נשמרת במטמון**", () => {
  /**
   * ============================================================
   *  הבאג שזה סוגר
   * ============================================================
   *
   *  התופס היה ריק, והשורה שכותבת למטמון רצה בכל מקרה.
   *  כלומר גמגום אחד של המסד נשמר כאמת ל-30 שניות: "אין
   *  במערכת אף ערוץ".
   *
   *  בחצי הדקה הזו כל ליד שנכנס נחת אצלך, כי ברירת המחדל
   *  היא אתה - והערוץ נקבע בלידה ולא נבדק שוב, ולכן זה
   *  לא היה מתקן את עצמו גם אחרי שהמסד חזר.
   */
  const at = channels.indexOf("} catch (err) {");
  assert.ok(at > -1, "התופס הוסר או שונה");

  const end = channels.indexOf("cache = { at: Date.now()", at);
  assert.ok(end > -1, "לא נמצאה הכתיבה למטמון");

  const block = channels.slice(at, end);

  assert.ok(
    block.includes("return"),
    "התופס לא יוצא, ולכן התוצאה הריקה עדיין נשמרת ל-30 שניות"
  );
  assert.ok(block.includes("ok: false"), "אין סימון שהקריאה נכשלה");
});

test("**כישלון קריאה מייצר התראה, ולא שתיקה**", () => {
  assert.ok(channels.includes("warnLoadFailed"), "הכישלון בולע את עצמו");
  assert.ok(
    channels.includes("db.alert.create"),
    "אין התראה - וזה בדיוק מה שהפך את זה לבלתי ניתן לגילוי"
  );
});

test("לא מוצפים בהתראות כשהמסד נופל לדקה", () => {
  /** עשרות קריאות כושלות לא יהפכו לעשרות התראות זהות */
  assert.ok(channels.includes("WARN_EVERY_MS"), "אין ויסות");
  assert.ok(channels.includes("lastWarnAt"), "אין זיכרון של ההתראה האחרונה");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
