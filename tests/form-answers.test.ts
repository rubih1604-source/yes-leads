/**
 * ============================================================
 *  התשובות שהלקוח מילא בטופס
 * ============================================================
 *
 *  **הכלל כאן הפוך מהכלל של זיהוי הספק, והבדיקות אוכפות
 *  את שניהם.**
 *
 *  לתצוגה: כל שאלה שהוספת לטופס היא שאלה ששאלת בכוונה,
 *  והתשובה עליה מוצגת - לא משנה איך קראת לה. קודם הוצג
 *  רק שדה שזוהה כ"שאלת ספק", ולכן טופס בניסוח אחר הציג
 *  שורה ריקה למרות שהתשובה הייתה שמורה.
 *
 *  להחלטה מיהו לקוח קיים: זיהוי צר ומכוון, כי סריקה רחבה
 *  כבר סימנה כאן כמעט כל ליד כלקוח קיים.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formAnswers,
  formAnswersLine,
  prettyQuestion,
} from "../lib/form-answers";
import { isExistingCustomer } from "../lib/existing-customer";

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

/** הרשומה האמיתית מהליד שנשבר */
const REAL = {
  full_name: "Avishag Kaspit Pashay",
  first_name: "Avishag",
  last_name: "Kaspit Pashay",
  "שם_מלא": "Avishag Kaspit Pashay",
  'דוא"ל': "avishag1968@gmail.com",
  phone_number: "+972526703130",
  inbox_url: "https://business.facebook.com/latest/29942280725391546",
  "מי_חברת_התקשורת_שלכם_היום?": "סלקום",
};

/* ============================================================
 *  1. מה שמוצג
 * ========================================================= */
console.log("\nמה מוצג בשורה");

test("**התשובה מוצגת גם כששם השאלה לא מכיל ספק**", () => {
  assert.equal(formAnswersLine(REAL), "סלקום");
});

test("**שאלה בניסוח כלשהו מוצגת**", () => {
  /**
   * זה הלב של התיקון: אין כאן רשימת שמות מוכרים. כל שאלה
   * שהוספת לטופס מוצגת.
   */
  for (const [question, answer] of [
    ["?כמה חדרים בבית", "4 חדרים"],
    ["?מתי נוח לחזור אליכם", "אחרי 17:00"],
    ["באיזה אזור אתם גרים", "חיפה"],
    ["?יש לכם אינטרנט מהיר", "לא"],
  ]) {
    const line = formAnswersLine({ full_name: "ישראל", [question]: answer });
    assert.equal(line, answer, `"${question}" לא הוצגה`);
  }
});

test("כמה שאלות מוצגות יחד", () => {
  const line = formAnswersLine({
    full_name: "ישראל",
    "?ספק נוכחי": "הוט",
    "?כמה חדרים": "4",
  });

  assert.equal(line, "הוט · 4");
});

test("שם השאלה מנוקה לקריאה", () => {
  assert.equal(
    prettyQuestion("מי_חברת_התקשורת_שלכם_היום?"),
    "מי חברת התקשורת שלכם היום"
  );
});

/* ============================================================
 *  2. מה שלא מוצג
 * ========================================================= */
console.log("\nמה שלא מוצג");

test("**שדות הזיהוי לא מוצגים פעמיים**", () => {
  /**
   * שם, טלפון ומייל כבר מוצגים במקומם בשורה. חזרה עליהם
   * הייתה ממלאת את השורה במה שכבר רואים.
   */
  const line = formAnswersLine(REAL);

  assert.ok(!line?.includes("Avishag"), "השם הוצג כתשובה");
  assert.ok(!line?.includes("@"), "המייל הוצג כתשובה");
  assert.ok(!line?.includes("972"), "הטלפון הוצג כתשובה");
});

test("**שדות שפייסבוק מצרפת בעצמה לא מוצגים**", () => {
  const line = formAnswersLine({
    ...REAL,
    fb_campaign: "מצטרפים ל-yes",
    fb_form: "טופס דצמבר",
    campaign_name: "מבצע 49",
    created_time: "2026-12-18T14:12:00Z",
    is_organic: "false",
    notify: "1",
  });

  assert.equal(line, "סלקום", "שדה מערכת הוצג כתשובה של הלקוח");
});

test("אותה תשובה לא מוצגת פעמיים", () => {
  /** השדה המקורי והעותק המזוהה נושאים את אותו ערך */
  const line = formAnswersLine({
    "מי_חברת_התקשורת_שלכם_היום?": "סלקום",
    supplier_question: "סלקום",
  });

  assert.equal(line, "סלקום");
});

test("ליד בלי שאלות מחזיר ריק, ולא מחרוזת ריקה", () => {
  assert.equal(formAnswersLine({ full_name: "ישראל" }), null);
  assert.equal(formAnswersLine(null), null);
  assert.equal(formAnswers("לא אובייקט").length, 0);
});

/* ============================================================
 *  3. הגבול שאסור לחצות
 * ========================================================= */
console.log("\nהגבול בין תצוגה להחלטה");

test("**הרוחב הזה לא דולף להחלטה מיהו לקוח קיים**", () => {
  /**
   * ============================================================
   *  למה זו הבדיקה החשובה בקובץ
   * ============================================================
   *
   *  שמות הקמפיינים והטפסים של העסק מכילים "yes" כמעט
   *  תמיד. אילו ההחלטה על לקוח קיים הייתה סורקת את כל
   *  השדות כמו שהתצוגה עושה, כמעט כל ליד היה מסומן
   *  כלקוח קיים וכל הפילוחים היו נשברים. זה כבר קרה.
   */
  const extra = {
    full_name: "ישראל ישראלי",
    fb_campaign: "מצטרפים ל-yes",
    "?באיזה אזור": "yes planet חיפה",
  };

  assert.equal(isExistingCustomer(extra), false, "סומן כלקוח קיים בטעות");

  /** ובכל זאת התשובה כן מוצגת */
  assert.ok(formAnswersLine(extra)?.includes("yes planet"));
});

test("קובץ התצוגה לא משמש להחלטה", () => {
  const decision = read("../lib/existing-customer.ts");

  assert.ok(
    !decision.includes("form-answers"),
    "ההחלטה על לקוח קיים משתמשת בסריקה הרחבה של התצוגה"
  );
});

test("לקוח של יס עדיין מזוהה נכון", () => {
  const extra = {
    full_name: "ישראל ישראלי",
    "מי_חברת_התקשורת_שלכם_היום?": "יס",
  };

  assert.equal(isExistingCustomer(extra), true);
  assert.equal(formAnswersLine(extra), "יס");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
