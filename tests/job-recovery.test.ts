/**
 * ============================================================
 *  "שולח ל-5 ואז 2 לא"
 * ============================================================
 *
 *  **התיאור הזה הוא ששלח אותי למקום הנכון.**
 *
 *  מנגנון שבור לא שולח לאף אחד. הגדרה שגויה עקבית. אקראי
 *  פירושו שמשהו קורה **תוך כדי ריצה** - ולכן חיפשתי מה
 *  קורה למשימה שמתחילה לרוץ ולא מסיימת.
 *
 *  שתי תשובות: משימה שנתקעה ב-"רץ" כשהתהליך מת באמצע,
 *  ושליחה שנכשלה פעם אחת ולא ניסתה שוב לעולם.
 *
 *  **והבדיקה החשובה כאן היא דווקא ההפוכה:** שהשחזור לא
 *  ישלח ללקוח פעמיים. זו הסכנה האמיתית בתיקון כזה.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  decideStuck,
  isPermanentFailure,
  retryDelayMinutes,
  STUCK_MINUTES,
  MAX_ATTEMPTS,
} from "../lib/job-recovery";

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
const runner = read("../lib/runner.ts");
const schema = read("../prisma/schema.prisma");

const now = new Date("2026-11-30T20:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

/* ============================================================
 *  1. משימה שנתקעה
 * ========================================================= */
console.log("\nמשימה שנתקעה באמצע");

test("**משימה תקועה בלי הודעה שיצאה - חוזרת לתור**", () => {
  assert.equal(
    decideStuck({
      startedAt: minutesAgo(STUCK_MINUTES + 5),
      now,
      hasOutboundMessage: false,
    }),
    "requeue"
  );
});

test("**משימה תקועה שכן הספיקה לשלוח - לא נשלחת שוב**", () => {
  /**
   * זו הסכנה האמיתית בתיקון הזה. המשימה יכלה להספיק
   * לשלוח רגע לפני שהתהליך מת, והחזרה לתור הייתה
   * מגיעה ללקוח פעמיים.
   */
  assert.equal(
    decideStuck({
      startedAt: minutesAgo(STUCK_MINUTES + 5),
      now,
      hasOutboundMessage: true,
    }),
    "mark_done"
  );
});

test("משימה שרצה ברגע זה לא נוגעים בה", () => {
  assert.equal(
    decideStuck({ startedAt: minutesAgo(1), now, hasOutboundMessage: false }),
    "leave"
  );
  assert.equal(
    decideStuck({
      startedAt: minutesAgo(STUCK_MINUTES - 1),
      now,
      hasOutboundMessage: false,
    }),
    "leave"
  );
});

test("**בלי זמן התחלה - לא נוגעים**", () => {
  /** עדיף משימה שתחכה סבב מאשר הודעה כפולה ללקוח */
  assert.equal(
    decideStuck({ startedAt: null, now, hasOutboundMessage: false }),
    "leave"
  );
});

/* ============================================================
 *  2. זמן ההתחלה חייב להיות אמיתי
 * ========================================================= */
console.log("\nזמן ההתחלה, ולא זמן התזמון");

test("**יש שדה נפרד לזמן ההתחלה**", () => {
  /**
   * משימה עם עיכוב של שש שעות תוזמנה לפני שש שעות.
   * שחזור שנשען על זמן התזמון היה מחזיר לתור משימה
   * שרצה ברגע זה - ושולח פעמיים.
   */
  assert.ok(
    schema.includes("startedAt    DateTime?"),
    "אין שדה זמן התחלה - השחזור ישלח פעמיים"
  );
});

test("הוא נרשם ברגע התפיסה", () => {
  const at = runner.indexOf("const claimed = await db.scheduledJob.updateMany");
  const block = runner.slice(at, at + 700);
  assert.ok(
    block.includes("startedAt: new Date()"),
    "זמן ההתחלה לא נרשם, ואי אפשר לדעת מה תקוע"
  );
});

test("**השחזור בודק את זמן ההתחלה, לא את זמן התזמון**", () => {
  /** בתוך פונקציית השחזור בלבד, לא בתפיסה שלמעלה */
  const fn = runner.slice(
    runner.indexOf("async function recoverJobs"),
    runner.indexOf("async function runDueJobsInner")
  );
  const at = fn.indexOf('state: "running",');
  const block = fn.slice(at, at + 400);
  assert.ok(
    block.includes("startedAt: { lt:"),
    "השחזור עדיין נשען על זמן התזמון - ישלח פעמיים"
  );
});

test("תזמון מחדש מאפס את זמן ההתחלה", () => {
  const rules = read("../lib/rules.ts");
  assert.ok(
    rules.includes("startedAt: null"),
    "זמן התחלה ישן נשאר על משימה חדשה"
  );
});

/* ============================================================
 *  3. ניסיון חוזר
 * ========================================================= */
console.log("\nשליחה שנכשלה מנסה שוב");

test("**תקלת רשת מנסה שוב, ולא נופלת לתמיד**", () => {
  assert.equal(retryDelayMinutes(0), 5);
  assert.equal(retryDelayMinutes(1), 20);
  assert.equal(retryDelayMinutes(2), 60);
});

test("אחרי מספיק ניסיונות - עוצרים ומתריעים", () => {
  assert.equal(retryDelayMinutes(MAX_ATTEMPTS - 1), null);
  assert.equal(retryDelayMinutes(99), null);
});

test("**תבנית שלא קיימת לא מנסה שוב**", () => {
  /**
   * תקלת רשת תיפתר מעצמה; תבנית חסרה לא תיפתר לעולם,
   * וניסיון חוזר רק יסתיר את הסיבה מאחורי רעש.
   */
  for (const reason of [
    "התבנית quote_followup_1 לא קיימת",
    "התבנית לא נמצאה",
    "ליד ברשימת אי-פנייה",
    "ליד מכירה - אין אוטומציה",
    "invalid recipient",
  ]) {
    assert.ok(isPermanentFailure(reason), `"${reason}" ינסה שוב לשווא`);
  }
});

test("שגיאה זמנית כן מנסה שוב", () => {
  for (const reason of [
    "timeout",
    "502 Bad Gateway",
    "שגיאת רשת",
    "connection reset",
    null,
  ]) {
    assert.ok(
      !isPermanentFailure(reason),
      `"${reason}" לא ינסה שוב - הודעה תיפול על תקלה רגעית`
    );
  }
});

/* ============================================================
 *  4. החיבור למנוע
 * ========================================================= */
console.log("\nהחיבור למנוע");

test("**השחזור רץ לפני בחירת המשימות**", () => {
  const recover = runner.indexOf("await recoverJobs(summary)");
  const pick = runner.indexOf("const due = await db.scheduledJob.findMany");
  assert.ok(recover > -1, "השחזור לא מחובר למנוע בכלל");
  assert.ok(recover < pick, "השחזור רץ אחרי הבחירה - יחכה סבב מיותר");
});

test("גם בניסיון חוזר נבדק שההודעה לא כבר יצאה", () => {
  const at = runner.indexOf("async function recoverJobs");
  const body = runner.slice(at, runner.indexOf("async function runDueJobsInner"));
  const checks = body.match(/db\.message\s*\n?\s*\.findFirst/g) ?? [];
  assert.ok(
    checks.length >= 2,
    `רק ${checks.length} בדיקות כפילות - צריך גם בתקועות וגם בנכשלות`
  );
});

test("**השחזור תופס רק משימות שליחה שנכשלו**", () => {
  const at = runner.indexOf("const failed = await db.scheduledJob");
  const block = runner.slice(at, at + 300);
  assert.ok(
    block.includes('action: "send_template"'),
    "ינסה לשחזר גם משימות התראה ומעבר סטטוס"
  );
});

/* ============================================================
 *  5. השרת שנרדם
 * ========================================================= */
console.log("\nהמנוע שנרדם בין סבבים");

test("**המרווח הגרוע הופך לתשובה ולא נשאר מדידה מתה**", () => {
  /**
   * המדידה כבר הייתה קיימת ונשמרה בכל סבב - ופשוט לא
   * הוצגה בשום מקום. הודעות שיוצאות רק כשאתה פתוח
   * במערכת הן בדיוק התסמין.
   */
  const watchdog = read("../lib/watchdog.ts");
  assert.ok(
    watchdog.includes("async function checkEngineGap"),
    "המרווח נמדד ואף אחד לא מסתכל עליו"
  );
  assert.ok(
    watchdog.includes("checkEngineGap,"),
    "הבדיקה לא רשומה ברשימת הבדיקות"
  );
  assert.ok(
    watchdog.includes("/api/cron/run?token="),
    "הבדיקה לא אומרת מה בדיוק לעשות"
  );
});

test("מרווח רגיל לא מרעיש", () => {
  /** שרת עמוס יכול לאחר דקה-שתיים; זו לא תקלה */
  const watchdog = read("../lib/watchdog.ts");
  const fn = watchdog.slice(
    watchdog.indexOf("async function checkEngineGap"),
    watchdog.indexOf("const CHECKS")
  );
  assert.ok(
    fn.includes("worst <= 300"),
    "כל איחור קטן יצעק, ואז תפסיק להסתכל על ההתראות"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
