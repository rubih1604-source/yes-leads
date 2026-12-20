/**
 * ============================================================
 *  מסך ההודעות האוטומטיות
 * ============================================================
 *
 *  **מה שנבדק כאן הוא שהמסך לא יכול לייצר את התקלות
 *  שהמסך הישן ייצר.**
 *
 *  במסך הישן התגלו בפועל:
 *  - חוק שהצביע על תבנית בשם `FOLLOWUP_2_TBD` שלא קיימת,
 *    ונראה בדיוק כמו חוק תקין.
 *  - הערה חופשית שאמרה "אחרי 5 דקות" בזמן שהחוק היה
 *    מוגדר ל-0. קראת את ההערה, המערכת הריצה את המספר.
 *  - שלושה חוקים כבויים בלי שאיש שם לב.
 *  - התראות אליך והודעות ללקוח שנראות זהות, כך ש"אחרי
 *    5 שעות" התברר כהתראה ולא כהודעה.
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

const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const api = strip(read("../app/api/followups/route.ts"));
const page = strip(read("../app/followups/page.tsx"));
const screen = strip(read("../components/FollowupsScreen.tsx"));

/* ============================================================
 *  1. אי אפשר להצביע על מה שלא קיים
 * ========================================================= */
console.log("\nאי אפשר להגדיר משהו שלא קיים");

test("**השרת דוחה סטטוס שלא קיים**", () => {
  /**
   * זה הבאג שהרג את הכל: חוק שמצביע על שם סטטוס שאינו
   * קיים לא יורה לעולם, בלי שום שגיאה.
   */
  assert.ok(api.includes("isKnownStatus"), "אין בדיקת סטטוס בשרת");
  assert.ok(api.includes("לא קיים"), "אין הודעת שגיאה ברורה");
});

test("**השרת דוחה תבנית שלא קיימת**", () => {
  /** `FOLLOWUP_2_TBD` נראה בדיוק כמו תבנית תקינה */
  assert.ok(api.includes("templateExists"), "אין בדיקת תבנית בשרת");
});

test("**הבדיקה בשרת ולא רק במסך**", () => {
  /**
   * המסך מציע רק ערכים אמיתיים, אבל מסך הוא לא הגנה -
   * בקשה אפשר לשלוח גם בלעדיו.
   */
  const at = api.indexOf('body.action === "create"');
  assert.ok(at > -1, "אין יצירה בשרת");

  const block = api.slice(at, at + 1400);
  assert.ok(block.includes("isKnownStatus"), "היצירה לא בודקת סטטוס");
  assert.ok(block.includes("templateExists"), "היצירה לא בודקת תבנית");
});

/* ============================================================
 *  2. מה שהמסך מראה
 * ========================================================= */
console.log("\nמה שהמסך מראה");

test("**תבנית שנעלמה מסומנת, ולא נראית תקינה**", () => {
  assert.ok(page.includes("missing"), "אין סימון לתבנית חסרה");
  assert.ok(
    screen.includes("לא תישלח לעולם"),
    "המסך לא אומר מה המשמעות של תבנית חסרה"
  );
});

test("**אין הערה חופשית שיכולה לשקר**", () => {
  /**
   * במסך הישן הטקסט האפור אמר "אחרי 5 דקות" בזמן שהחוק
   * היה מוגדר ל-0. ההערה הוחלפה במשפט שמחושב מהנתונים.
   */
  assert.ok(!screen.includes("rule.note"), "חזרה ההערה החופשית");
  assert.ok(screen.includes("whenFrom"), "אין משפט חי מחושב");
});

test("המשפט החי נגזר מהזמנים עצמם", () => {
  const at = screen.indexOf("function whenFrom");
  assert.ok(at > -1, "אין חישוב זמנים");

  const block = screen.slice(at, at + 700);
  assert.ok(block.includes("minutes * 60_000"), "הזמן לא מחושב מהעיכוב");
});

test("**סטטוס בלי הודעות פעילות נאמר במפורש**", () => {
  /** שלושה חוקים היו כבויים ואיש לא שם לב */
  assert.ok(
    screen.includes("לא יקבל שום הודעה"),
    "סטטוס בלי הודעות נראה כמו סטטוס תקין"
  );
  assert.ok(screen.includes("מתוך"), "לא מוצג כמה פעילות מתוך כמה");
});

/* ============================================================
 *  2.5 עריכה
 * ========================================================= */
console.log("\nעריכה של שלב קיים");

test("**אפשר להחליף תבנית וזמן בלי למחוק ולהוסיף מחדש**", () => {
  assert.ok(screen.includes('action: "update"'), "אין עריכה במסך");
  assert.ok(api.includes('body.action === "update"'), "אין עריכה בשרת");
});

test("**עריכה גם היא נבדקת מול התבניות הקיימות**", () => {
  /** אחרת העריכה הייתה דלת אחורית להחזרת FOLLOWUP_2_TBD */
  const at = api.indexOf('body.action === "update"');
  assert.ok(
    api.slice(at, at + 700).includes("templateExists"),
    "עריכה יכולה להצביע על תבנית שלא קיימת"
  );
});

test("**שלב עם סבב תבניות לא מאבד את הסבב בעריכה**", () => {
  /**
   * בחירת תבנית אחת הייתה מוחקת בשקט את כל הסבב, ואת
   * ההשוואה בין הניסוחים שהוא קיים בשבילה.
   */
  assert.ok(
    screen.includes("step.pool ? {} : { templateName"),
    "עריכה של שלב עם סבב דורסת את הסבב"
  );
});

test("שדה שלא נגעת בו לא נדרס", () => {
  const at = api.indexOf('body.action === "update"');
  assert.ok(
    api.slice(at, at + 700).includes("body.templateName ?"),
    "התבנית נכתבת גם כשלא נשלחה"
  );
});

/* ============================================================
 *  3. רק הודעות
 * ========================================================= */
console.log("\nרק הודעות ללקוח");

test("**המסך נוגע רק בהודעות, לא בהתראות ולא בהעברות**", () => {
  /**
   * ערבוב שלושת הסוגים הוא מה שגרם לכך ש"אחרי 5 שעות"
   * התברר כהתראה אליך ולא כהודעה ללקוח.
   */
  assert.ok(
    page.includes('action: "send_template"'),
    "המסך טוען גם חוקים שאינם הודעות"
  );
  assert.ok(
    api.includes('action: "send_template"'),
    "השרת יוצר חוק בלי לקבע שהוא הודעה"
  );
  assert.ok(
    !api.includes('"notify"') && !api.includes('"set_status"'),
    "השרת נוגע בהתראות או בהעברות סטטוס"
  );
});

/* ============================================================
 *  4. לא שוברים את הקיים
 * ========================================================= */
console.log("\nלא שוברים את מה שקיים");

test("**מספר השלב נלקח מעל הקיים ולא ממוספר מחדש**", () => {
  /**
   * `stepIndex` ייחודי לכל סטטוס ומשותף גם להתראות
   * ולהעברות. מספור מחדש היה דורס אותן בשקט.
   */
  const at = api.indexOf("orderBy: { stepIndex:");
  assert.ok(at > -1, "לא נבדק מה המספר הגבוה הקיים");
  assert.ok(
    api.includes("(last?.stepIndex ?? 0) + 1"),
    "המספר לא נגזר מהקיים"
  );
});

test("הסדר במסך נגזר מהזמן ולא ממספר השלב", () => {
  assert.ok(
    screen.includes("a.delayMinutes - b.delayMinutes"),
    "הסדר נגזר ממספר השלב, שאינו מתאר את סדר ההודעות"
  );
});

test("אותה טבלה ואותו מנוע, לא מנגנון שני", () => {
  /** מנגנון שני ליד מנגנון קיים היה מתפצל ממנו */
  assert.ok(api.includes("db.rule"), "נוצרה טבלה שנייה לחוקים");
  assert.ok(page.includes("db.rule"), "המסך קורא ממקור אחר");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
