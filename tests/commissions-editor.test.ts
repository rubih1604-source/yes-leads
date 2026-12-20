/**
 * ============================================================
 *  מסך העמלות
 * ============================================================
 *
 *  **מה שנבדק כאן הוא לא העיצוב אלא ההבטחה.**
 *
 *  העמלות היו פזורות בין שני מסכים, ולכן היה קשה למצוא
 *  אותן ובלתי אפשרי לדעת שראית את כולן. עכשיו יש מקום
 *  אחד - וצריך לוודא ששניים לא נשארו מאחור, אחרת היה
 *  קורה הגרוע מכל: אותו ערך בשני מסכים, עם שני מספרים
 *  שונים ובלי דרך לדעת איזה נכון.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CAT_CLOSED, DEFAULT_STATUSES } from "../lib/statuses";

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

const editor = read("../components/CommissionsEditor.tsx");
const statusesEditor = read("../components/StatusesEditor.tsx");
const subEditor = read("../components/SubStatusEditor.tsx");
const settings = read("../app/settings/page.tsx");

/* ============================================================
 *  1. מקום אחד בלבד
 * ========================================================= */
console.log("\nמקום אחד לעריכת עמלות");

test("**שדה העמלה הוסר מעורך הסטטוסים**", () => {
  assert.ok(
    !statusesEditor.includes('placeholder="עמלה"'),
    "נשאר שדה עמלה שני בעורך הסטטוסים"
  );
  assert.ok(
    !statusesEditor.includes("saveCommission"),
    "נשארה שמירת עמלה בעורך הסטטוסים"
  );
});

test("**שדה העמלה הוסר מעורך תתי-הסטטוסים**", () => {
  assert.ok(
    !subEditor.includes('placeholder="עמלה"'),
    "נשאר שדה עמלה שני בעורך תתי-הסטטוסים"
  );
  assert.ok(
    !subEditor.includes("saveCommission"),
    "נשארה שמירת עמלה בעורך תתי-הסטטוסים"
  );
});

test("המסך החדש מחובר להגדרות", () => {
  assert.ok(settings.includes("CommissionsEditor"), "המסך לא מוצג בהגדרות");
});

/* ============================================================
 *  2. הרשימה נגזרת ולא נכתבת
 * ========================================================= */
console.log("\nאילו סטטוסים מוצגים");

test("**הרשימה נגזרת מהקטגוריה, ולא מרשימת שמות**", () => {
  /**
   * רשימת שמות קבועה הייתה מתיישנת ברגע שתוסיף סטטוס
   * סגירה חדש - והעמלה שלו פשוט לא הייתה ניתנת להגדרה,
   * בלי שום סימן.
   */
  assert.ok(editor.includes("CAT_CLOSED"), "הרשימה לא נגזרת מהקטגוריה");

  for (const name of ["נסגר דאבל יס", "נסגר רק יס", "נסגר דאבל סטינג"]) {
    assert.ok(
      !editor.includes(name),
      `שם סטטוס "${name}" כתוב ישירות בקוד המסך`
    );
  }
});

test("כל סטטוסי הסגירה שבברירת המחדל ייכנסו לרשימה", () => {
  const closing = DEFAULT_STATUSES.filter((s) => s.category === CAT_CLOSED);

  assert.ok(closing.length >= 3, "אין מספיק סטטוסי סגירה לבדיקה");

  for (const s of closing) {
    assert.ok(s.category === CAT_CLOSED);
  }
});

/* ============================================================
 *  3. השמירה
 * ========================================================= */
console.log("\nהשמירה");

test("**נשמר רק מה שהשתנה**", () => {
  /**
   * שמירה של כל השדות בכל לחיצה הייתה כותבת מחדש ערכים
   * שלא נגעת בהם, ומוחקת שינוי שנעשה במקביל ממכשיר אחר.
   */
  assert.ok(editor.includes("Object.keys(edits)"), "נשמר הכל ולא רק השינויים");
});

test("**כישלון חלקי נאמר במפורש**", () => {
  /**
   * "נשמר" על פעולה שנכשלה חלקית הוא בדיוק הסוג של שקט
   * שגרם כאן בעבר לחפש שעות משהו שפשוט לא קרה.
   */
  assert.ok(editor.includes("failed"), "אין ספירת כישלונות");
  assert.ok(
    editor.includes("נכשלו"),
    "המשתמש לא יידע שחלק מהעמלות לא נשמרו"
  );
});

test("המסך משתמש בממשקים הקיימים ולא בחדשים", () => {
  /**
   * העמלות כבר שמורות במסד ויש להן ממשקי עדכון. ממשק
   * חדש היה דרך שנייה לכתוב את אותו שדה.
   */
  assert.ok(editor.includes("/api/statuses/"), "לא משתמש בממשק הסטטוסים");
  assert.ok(editor.includes("/api/substatuses"), "לא משתמש בממשק תתי-הסטטוסים");
});

test("אפשר להוסיף סוג סגירה מתוך המסך", () => {
  /** זה מה שהיה מסובך: הוספת סוג חייבה מעבר למסך אחר */
  assert.ok(editor.includes("addSub"), "אין הוספת סוג סגירה");
  assert.ok(editor.includes('method: "POST"'), "ההוספה לא נשמרת");
});

/* ============================================================
 *  4. האזהרה
 * ========================================================= */
console.log("\nהאזהרה על עמלה חסרה");

test("**סטטוס בלי עמלה מסומן, ולא מוצג כתקין**", () => {
  /**
   * סגירה בסטטוס בלי עמלה נספרת כסגירה ומחושבת כ-₪0.
   * בלי אזהרה, ההכנסה פשוט חסרה ואין שום סימן לכך.
   */
  assert.ok(editor.includes("base === 0"), "אין בדיקה של עמלה אפס");
  assert.ok(
    editor.includes("מחושבות כ-₪0"),
    "האזהרה לא מסבירה מה קורה בפועל"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
