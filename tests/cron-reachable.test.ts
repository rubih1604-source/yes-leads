/**
 * ============================================================
 *  המנוע נגיש מבחוץ
 * ============================================================
 *
 *  **הבאג שהבדיקה הזו נולדה ממנו.**
 *
 *  מתזמן חיצוני הוא מה שמחזיק את השרת ער ומריץ הודעות
 *  מתוזמנות כשאף אחד לא נמצא במערכת. הוא פנה ל-
 *  `/api/cron/run` וקיבל **307 - הפניה למסך התחברות**,
 *  כי הנתיב לא היה ברשימת הכתובות הפתוחות.
 *
 *  כלומר הדרך היחידה שבה משימות רצו הייתה הטיימר
 *  הפנימי - וכשרנדר הרדים את השרת, הודעות מתוזמנות
 *  פשוט חיכו. זה היה שקט לגמרי: אף שגיאה, אף התראה.
 *
 *  **וההפניה גם דלפה:** היא העבירה את הטוקן בכתובת של
 *  מסך ההתחברות, שם הוא נראה לכל מי שמסתכל.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
const mw = read("../middleware.ts");
const cron = read("../app/api/cron/run/route.ts");

console.log("\nהמנוע נגיש למתזמן חיצוני");

test("**הנתיב לא מופנה למסך התחברות**", () => {
  assert.ok(
    mw.includes('pathname.startsWith("/api/cron/")'),
    "מתזמן חיצוני יקבל הפניה במקום הרצה - והמנוע ירוץ רק כשאתה פתוח במערכת"
  );
});

test("**הפתיחה לא מבטלת את ההגנה**", () => {
  /**
   * השומר רק הפריע לבדיקה לקרות. הבדיקה עצמה חייבת
   * להישאר בנתיב, אחרת זו באמת דלת פתוחה.
   */
  assert.ok(cron.includes("CRON_SECRET"), "הנתיב לא בודק טוקן בכלל");
  assert.ok(
    /401|unauthorized/i.test(cron),
    "הנתיב לא דוחה בקשה בלי טוקן"
  );
});

test("כל שאר הנתיבים הפנימיים נשארו מוגנים", () => {
  /** פתיחה רחבה מדי הייתה חושפת את כל המערכת */
  const at = mw.indexOf("const isPublic");
  const block = mw.slice(at, mw.indexOf("if (isPublic)"));

  for (const bad of ['"/api/leads', '"/leads', '"/api/"', '"/"']) {
    assert.ok(!block.includes(bad), `נפתח נתיב פנימי: ${bad}`);
  }

  assert.ok(
    mw.includes('request.cookies.get("yl_session")'),
    "בדיקת ההתחברות נעלמה"
  );
});

test("הנתיב הפתוח הוא התיקייה, ולא כל מה שמתחיל ב-cron", () => {
  /**
   * `/api/cron/` עם לוכסן בסוף. בלעדיו גם `/api/cronfoo`
   * היה נפתח.
   */
  assert.ok(
    mw.includes('"/api/cron/"'),
    "הנתיב פתוח רחב מדי"
  );
});

test("**השגיאה אומרת מה חסר, ולא רק 'אין הרשאה'**", () => {
  /**
   * לאותה תשובה יש שתי סיבות שונות לגמרי - אין משתנה
   * בשרת, או טוקן שלא תואם - והטיפול בכל אחת אחר.
   */
  assert.ok(
    cron.includes("לא מוגדר CRON_SECRET בשרת"),
    "אי אפשר לדעת אם המשתנה בכלל קיים"
  );
  assert.ok(
    cron.includes("אינו תואם"),
    "אי אפשר לדעת אם הטוקן פשוט שגוי"
  );
});

test("**השגיאה לא חושפת את הטוקן**", () => {
  /** הודעת שגיאה שמחזירה את הסוד היא דליפה */
  const at = cron.indexOf('error: "unauthorized"');
  const block = cron.slice(at, at + 900);

  assert.ok(
    !/\$\{expected\}|\$\{token\}/.test(block),
    "הטוקן עצמו מוחזר בתשובה"
  );
  assert.ok(
    block.includes("token.length") && block.includes("expected.length"),
    "לא מוחזר מידע שימושי להשוואה"
  );
});

test("**רווחים לא מפילים את הטוקן**", () => {
  /**
   * רווח או שורה חדשה בסוף הערך בהגדרות השרת אינם
   * נראים על המסך - והם גרמו לכישלון קבוע שאי אפשר
   * לאבחן, כי כל טוקן חדש נכשל בדיוק אותו דבר.
   *
   * כל שאר המערכת מנקה רווחים. רק כאן לא.
   */
  assert.ok(
    /searchParams\.get\("token"\)\s*\?\?\s*""\)\.trim\(\)/.test(cron),
    "הטוקן מהכתובת לא מנוקה"
  );
  assert.ok(
    /process\.env\.CRON_SECRET\s*\?\?\s*""\)\.trim\(\)/.test(cron),
    "הערך מההגדרות לא מנוקה - רווח נסתר יפיל הכל לתמיד"
  );
});

test("ההשוואה עצמה נשארה קפדנית", () => {
  /** ניקוי רווחים הוא לא היתר להשוואה רופפת */
  assert.ok(cron.includes("token === expected"), "ההשוואה השתנתה");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
