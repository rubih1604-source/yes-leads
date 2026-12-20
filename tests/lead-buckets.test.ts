/**
 * ============================================================
 *  רלוונטי, בטיפול, לא רלוונטי, סגירה
 * ============================================================
 *
 *  **המספרים האלה אמורים להגיד לך אם החודש היה טוב.**
 *  סיווג שגוי של סטטוס אחד מזיז את כל התמונה, ולכן כל
 *  סטטוס במערכת נבדק כאן בשמו.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bucketOf,
  summarize,
  inBucket,
  type LeadLike,
} from "../lib/lead-buckets";
import { DEFAULT_STATUSES } from "../lib/statuses";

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
const list = read("../components/LeadList.tsx");
const bar = read("../components/LeadStats.tsx");

/* ============================================================
 *  1. הסיווג
 * ========================================================= */
console.log("\nלאיזו קובייה שייך כל סטטוס");

test("**'אין מענה' רלוונטי, ו'אין מענה 2' לא**", () => {
  /**
   * שניהם באותה קטגוריה במערכת. זו החלטה עסקית ולא
   * משהו שנובע מהמבנה, ולכן היא כתובה במפורש.
   */
  assert.equal(bucketOf({ status: "אין מענה" }), "relevant");
  assert.equal(bucketOf({ status: "אין מענה 2" }), "out");
  assert.equal(bucketOf({ status: "אין מענה לאחר הצעת מחיר" }), "relevant");
});

test("כל סטטוס במערכת מסווג כמו שסוכם", () => {
  const expected: Record<string, string> = {
    "חדש": "relevant",
    "אין מענה": "relevant",
    "אין מענה 2": "out",
    "אין מענה לאחר הצעת מחיר": "relevant",
    "קיבל הצעה/פולואפ": "working",
    "נשלחה הצעת מחיר": "working",
    "שיחת המשך": "working",
    "מבצע חדש": "working",
    "לא מעוניין": "out",
    "לא מעוניין/אין מענה הודעה": "out",
    "לקוח קיים": "out",
    "נסגר דאבל יס": "won",
    "נסגר רק יס": "won",
    "נסגר דאבל סטינג": "won",
    /**
     * קנה אצל מתחרה. לא סגירה שלך, אבל גם לא "לא
     * רלוונטי" - הקבוצה הזו מוחקת אותו מהמכנה והייתה
     * מעלה לך את אחוז הסגירה בדיוק כמו סגירה.
     */
    "נסגר אצל משווק אחר": "relevant",
  };

  for (const def of DEFAULT_STATUSES) {
    assert.ok(expected[def.name], `הסטטוס "${def.name}" לא נבדק`);
    assert.equal(
      bucketOf({ status: def.name }),
      expected[def.name],
      `"${def.name}" סווג לא נכון`
    );
  }
});

test("**מספר לא תקין אינו רלוונטי, גם אם הסטטוס חדש**", () => {
  /** אי אפשר להתקשר אליו */
  assert.equal(bucketOf({ status: "חדש", badPhone: true }), "out");
  assert.equal(bucketOf({ status: "שיחת המשך", badPhone: true }), "out");
});

test("סטטוס לא מוכר נספר כרלוונטי ולא נעלם", () => {
  /** עדיף ליד שצריך טיפול מאשר ליד שנעלם מהמספרים בשקט */
  assert.equal(bucketOf({ status: "סטטוס שהמצאתי" }), "relevant");
});

/* ============================================================
 *  2. המספרים
 * ========================================================= */
console.log("\nהחישוב");

const sample: LeadLike[] = [
  { status: "חדש" },
  { status: "אין מענה" },
  { status: "אין מענה 2" },
  { status: "שיחת המשך" },
  { status: "נשלחה הצעת מחיר" },
  { status: "נסגר רק יס" },
  { status: "נסגר דאבל יס" },
  { status: "לא מעוניין" },
  { status: "לקוח קיים" },
  { status: "חדש", badPhone: true },
];

test("**סגירה נספרת כרלוונטית, ולא בנפרד ממנה**", () => {
  /**
   * עסקה שנסגרה הייתה בוודאי רלוונטית. אחרת אחוז
   * הסגירות היה נמדד מול מספר שלא כולל אותן.
   */
  const s = summarize(sample);

  assert.equal(s.total, 10);
  assert.equal(s.out, 4, "לא מעוניין, לקוח קיים, אין מענה 2, מספר פסול");
  assert.equal(s.relevant, 6);
  assert.equal(s.working, 2);
  assert.equal(s.won, 2);
});

test("האחוזים מחושבים על הבסיס הנכון", () => {
  const s = summarize(sample);

  assert.equal(s.relevantPct, 60);
  assert.equal(s.outPct, 40);
  assert.equal(s.wonOfRelevantPct, 33, "2 מתוך 6 רלוונטיים");
  assert.equal(s.wonOfTotalPct, 20, "2 מתוך 10 בסך הכל");
});

test("רשימה ריקה לא שוברת כלום", () => {
  const s = summarize([]);
  assert.equal(s.total, 0);
  assert.equal(s.relevantPct, 0);
  assert.equal(s.wonOfRelevantPct, 0);
});

/* ============================================================
 *  3. הלחיצה על קובייה
 * ========================================================= */
console.log("\nלחיצה על קובייה");

test("**הקובייה מציגה בדיוק את מה שכתוב עליה**", () => {
  /**
   * אם "רלוונטיים" כתוב 6 ולחיצה הציגה 2, המספר היה
   * מאבד את המשמעות שלו.
   */
  const s = summarize(sample);

  const count = (b: Parameters<typeof inBucket>[1]) =>
    sample.filter((l) => inBucket(l, b)).length;

  assert.equal(count("relevant"), s.relevant);
  assert.equal(count("working"), s.working);
  assert.equal(count("out"), s.out);
  assert.equal(count("won"), s.won);
});

test("בלי בחירה מוצגים כל הלידים", () => {
  assert.equal(sample.filter((l) => inBucket(l, null)).length, sample.length);
});

/* ============================================================
 *  4. החיבור למסך
 * ========================================================= */
console.log("\nהחיבור למסך הלידים");

test("**הסרגל נספר לפני סינון הקובייה**", () => {
  /**
   * אחרת לחיצה על "לא רלוונטיים" הייתה משנה את הסרגל
   * עצמו ל-100%, והמספרים היו רצים מתחת לאצבע.
   */
  const at = list.indexOf("const summary = useMemo");
  const shownAt = list.indexOf("const shown = useMemo");

  assert.ok(at > -1 && shownAt > -1, "חסר אחד מהחישובים");
  assert.ok(at < shownAt, "הסרגל מחושב אחרי סינון הקובייה");
  assert.ok(
    list.slice(at, shownAt).includes("visible.map"),
    "הסרגל נספר על הרשימה המסוננת לפי קובייה"
  );
});

test("**יש דרך חזרה**", () => {
  assert.ok(
    bar.includes("חזרה לכל הלידים"),
    "אפשר להישאר תקוע בתוך קובייה ולחשוב שאלה כל הלידים"
  );
  assert.ok(
    bar.includes("onPick(on ? null : tile.key)"),
    "לחיצה שנייה על אותה קובייה לא מבטלת"
  );
});

test("ברירת המחדל היא החודש ולא כל הזמן", () => {
  assert.ok(
    /period:\s*"month"/.test(list),
    "ברירת המחדל מערבבת שנה שלמה ומטשטשת את התמונה"
  );
});

test("הסינון חי עם התקופה והקמפיין, ולא מסך נפרד", () => {
  /** מסך שני לאותם לידים נפרד מהראשון עם כל עדכון */
  assert.ok(
    list.includes("<LeadStats"),
    "הסרגל לא מחובר למסך הלידים"
  );
  assert.ok(
    !/router\.push\(.{0,20}bucket/.test(list),
    "הלחיצה מנווטת למסך אחר במקום לסנן"
  );
});

test("התקופה כתובה מתחת לסרגל", () => {
  assert.ok(
    list.includes("export function periodLabel"),
    "אי אפשר לדעת על איזו תקופה המספרים מדברים"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
