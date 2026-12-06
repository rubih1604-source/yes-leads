/**
 * ============================================================
 *  חלון התגובה: הבאג של "1 מתוך 3"
 * ============================================================
 *
 *  **מה שקרה בשטח.** שונה סטטוס לשלושה לידים, והודעה יצאה
 *  לאחד. המערכת לא שגתה - היא ביטלה שתי משימות בכוונה,
 *  כי לפני שליחה היא בודקת "האם הלקוח ענה מאז שתוזמנה
 *  המשימה?".
 *
 *  **אלא שהשאלה נשאלה על החלון הלא נכון.** שורת משימה
 *  נוצרת פעם אחת לכל (ליד, חוק, שלב) ומאז רק מתעדכנת,
 *  ולכן `createdAt` שלה יכול להיות מלפני חודש. כל הודעה
 *  ישנה של הלקוח ביטלה הודעה חדשה.
 *
 *  **למה דווקא 1 מתוך 3:** הליד שקיבל היה חדש לסטטוס
 *  הזה - שורה חדשה, חלון נכון. שני האחרים כבר היו בו
 *  פעם, ולכן נשאו שורה ישנה עם היסטוריה.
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
const runner = read("../lib/runner.ts");
const rules = read("../lib/rules.ts");
const schema = read("../prisma/schema.prisma");
const watchdog = read("../lib/watchdog.ts");
const trace = read("../app/api/diagnostics/trace/route.ts");

/* ============================================================
 *  1. הבאג עצמו
 * ========================================================= */
console.log("\nהחלון שעליו נשאלת השאלה");

test("**יש שדה שאומר מתי המשימה תוזמנה**", () => {
  assert.ok(
    /scheduledAt\s+DateTime\s+@default\(now\(\)\)/.test(schema),
    "אין שדה תזמון - השאלה תישאל שוב על רגע יצירת השורה"
  );
});

test("**השדה מתעדכן בכל תזמון מחדש, לא רק ביצירה**", () => {
  /**
   * זו השורה שהייתה חסרה. בלעדיה השדה היה נשאר על
   * התאריך הראשון, בדיוק כמו createdAt - והבאג היה חוזר
   * עם שם חדש.
   */
  const at = rules.indexOf("await db.scheduledJob.upsert");
  const block = rules.slice(at, rules.indexOf("created++", at));

  const create = block.slice(block.indexOf("create:"), block.indexOf("update:"));
  const update = block.slice(block.indexOf("update:"));

  assert.ok(create.includes("scheduledAt"), "לא נרשם זמן תזמון ביצירה");
  assert.ok(
    update.includes("scheduledAt: new Date()"),
    "תזמון מחדש לא מעדכן את זמן התזמון - הבאג חוזר"
  );
});

test("**בדיקת התגובה משתמשת בזמן התזמון**", () => {
  const at = runner.indexOf('direction: "in"');
  const block = runner.slice(at, at + 600);

  assert.ok(
    block.includes("job.scheduledAt"),
    "הבדיקה עדיין שואלת לפי רגע יצירת השורה"
  );
  assert.ok(
    !/createdAt:\s*\{\s*gte:\s*job\.createdAt\s*\}/.test(runner),
    "נשארה ההשוואה הישנה"
  );
});

test("תזמון מחדש מאפס גם את זמן הריצה הקודם", () => {
  /** אחרת 'רץ ב-' היה מציג ריצה של לפני חודש על משימה חדשה */
  const at = rules.indexOf("await db.scheduledJob.upsert");
  const update = rules.slice(rules.indexOf("update:", at), rules.indexOf("created++", at));
  assert.ok(update.includes("ranAt: null"), "זמן הריצה הישן נשאר");
});

/* ============================================================
 *  2. ההתנהגות עצמה
 * ========================================================= */
console.log("\nההחלטה, על נתונים");

/** אותה השוואה שהמנוע עושה, בלי מסד נתונים */
function wouldCancel(args: {
  scheduledAt: Date;
  createdAt: Date;
  lastInbound: Date | null;
}): boolean {
  const since = args.scheduledAt ?? args.createdAt;
  return args.lastInbound !== null && args.lastInbound >= since;
}

const d = (s: string) => new Date(s);

test("**ליד שענה לפני חודש מקבל את ההודעה החדשה**", () => {
  /** זה המקרה שנפל: שורה ישנה, הודעה ישנה, ביטול */
  assert.equal(
    wouldCancel({
      createdAt: d("2026-10-01T10:00:00Z"),
      scheduledAt: d("2026-11-29T09:00:00Z"),
      lastInbound: d("2026-10-02T12:00:00Z"),
    }),
    false,
    "הודעה ישנה עדיין מבטלת שליחה חדשה"
  );
});

test("ליד שענה אחרי התזמון - ההודעה נעצרת, כמו שצריך", () => {
  assert.equal(
    wouldCancel({
      createdAt: d("2026-10-01T10:00:00Z"),
      scheduledAt: d("2026-11-29T09:00:00Z"),
      lastInbound: d("2026-11-29T09:30:00Z"),
    }),
    true,
    "לקוח שענה עכשיו יקבל תזכורת אוטומטית מיותרת"
  );
});

test("ליד שלא ענה בכלל - ההודעה יוצאת", () => {
  assert.equal(
    wouldCancel({
      createdAt: d("2026-11-29T09:00:00Z"),
      scheduledAt: d("2026-11-29T09:00:00Z"),
      lastInbound: null,
    }),
    false
  );
});

test("**שלושת הלידים מהמקרה האמיתי - כולם מקבלים**", () => {
  /**
   * שחזור המקרה: שלושה לידים, אותו סטטוס, אותו רגע.
   * שניים מהם כבר היו בסטטוס הזה פעם וענו מאז.
   */
  const now = d("2026-11-29T09:00:00Z");

  const leads = [
    { name: "חדש לסטטוס", createdAt: now, lastInbound: null },
    {
      name: "היה בסטטוס, ענה לפני חודש",
      createdAt: d("2026-10-01T08:00:00Z"),
      lastInbound: d("2026-10-03T14:00:00Z"),
    },
    {
      name: "היה בסטטוס, ענה לפני שבוע",
      createdAt: d("2026-09-15T08:00:00Z"),
      lastInbound: d("2026-11-22T11:00:00Z"),
    },
  ];

  for (const lead of leads) {
    assert.equal(
      wouldCancel({ ...lead, scheduledAt: now }),
      false,
      `"${lead.name}" עדיין לא יקבל הודעה`
    );
  }
});

/* ============================================================
 *  3. שלא יהיה שקט שוב
 * ========================================================= */
console.log("\nביטול כבר לא שקט");

test("**הסיבה לביטול מוצגת במעקב אחרי הליד**", () => {
  /**
   * הסיבה תמיד הייתה כתובה ב-lastError. היא פשוט לא
   * הוצגה בשום מקום, ולכן מבחוץ זה נראה כאילו לא קרה
   * כלום.
   */
  assert.ok(trace.includes("jobs:"), "המעקב לא טוען את המשימות בכלל");
  assert.ok(
    trace.includes("הסיבה: j.lastError"),
    "הסיבה לביטול עדיין לא מוצגת"
  );
  assert.ok(trace.includes("תוזמן_ב"), "אי אפשר לראות על איזה חלון נשאלה השאלה");
});

test("הסוכן סופר ביטולים ומראה אותם באותו יום", () => {
  assert.ok(
    watchdog.includes("async function checkCancelledSends"),
    "אין בדיקה - תגלה את הביטולים בעוד חודשיים"
  );
  assert.ok(
    watchdog.includes("checkCancelledSends,"),
    "הבדיקה לא רשומה ברשימת הבדיקות"
  );
});

/* ============================================================
 *  4. כל נקודות השתיקה בשרשרת
 * ========================================================= */
console.log("\nכל יציאה בשרשרת משאירה עקבה");

test("**אותו סטטוס שוב - נרשם, ומתריע אם אין משימה**", () => {
  /**
   * לחצת, לא קרה כלום, ואין סימן. מבחוץ זה נראה בדיוק
   * כמו תקלה - וזו הייתה נקודת השתיקה השלישית.
   */
  const at = rules.indexOf("if (lead.status === params.toStatus)");
  const block = rules.slice(at, at + 2200);

  assert.ok(block.includes("rules_evaluated"), "יציאה בלי שום רישום");
  assert.ok(
    block.includes("pending === 0"),
    "לא נבדק אם בכלל יש משימה ממתינה"
  );
  assert.ok(
    block.includes("שינוי סטטוס שלא עשה כלום"),
    "אין התראה כשבאמת לא תצא שום הודעה"
  );
});

test("ליד שהועבר לקונה - נרשם ולא נעלם", () => {
  const at = rules.indexOf("if (transfer?.transferred)");
  const block = rules.slice(at, at + 1200);
  assert.ok(block.includes("rules_evaluated"), "ההעברה לא מתועדת");
});

test("**הסדר בשרשרת נשמר: ביטול, העברה, ואז תזמון**", () => {
  /**
   * תזמון לפני הביטול היה מבטל את המשימה שזה עתה נוצרה,
   * והודעה לא הייתה יוצאת לעולם.
   */
  const cancel = rules.indexOf("await cancelPendingJobs(lead.id");
  const transferAt = rules.indexOf("transferOnStatus(lead.id");
  const schedule = rules.indexOf("await scheduleForStatus(lead.id");

  assert.ok(cancel > -1 && transferAt > -1 && schedule > -1, "חסר שלב");
  assert.ok(cancel < transferAt, "ההעברה קורית לפני ביטול המשימות הישנות");
  assert.ok(transferAt < schedule, "התזמון קורה לפני ההעברה לקונה");
});

test("משימות נבחרות מהישנה לחדשה, בלי להרעיב אף אחת", () => {
  const at = runner.indexOf("const due = await db.scheduledJob.findMany");
  const block = runner.slice(at, at + 300);
  assert.ok(
    block.includes('orderBy: { runAt: "asc" }'),
    "משימה ישנה יכולה להיתקע לנצח מאחורי חדשות"
  );
  assert.ok(block.includes('state: "pending"'), "נבחרות גם משימות שכבר רצו");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
