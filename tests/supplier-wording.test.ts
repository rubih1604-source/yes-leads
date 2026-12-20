/**
 * ============================================================
 *  שאלת הספק, איך שלא ניסחת אותה
 * ============================================================
 *
 *  **הבאג שזה סוגר עלה כסף אמיתי, ולא רק תצוגה.**
 *
 *  טופס חדש שאל "מי חברת התקשורת שלכם היום?" - בלי המילה
 *  "ספק". הזיהוי חיפש בדיוק את המילה הזו, והתוצאה הייתה:
 *
 *  - השדה לא הוצג בשורת הליד.
 *  - **לקוח קיים של יס מהטופס החדש לא סומן כלקוח קיים.**
 *    התקשרת אליו, ופייסבוק קיבלה עליו אות הפוך מהאמת.
 *
 *  הקובץ הזה בודק את שתי השכבות שנבנו כדי שזה לא יחזור,
 *  ובעיקר את מה שאסור שיישבר בדרך: סריקה רחבה מדי שמסמנת
 *  את כולם כלקוחות קיימים.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canonicalFieldOf,
  isSupplierValue,
  supplierFieldOf,
  withCanonicalFields,
} from "../lib/field-aliases";
import { isExistingCustomer, supplierAnswer } from "../lib/existing-customer";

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

/* ============================================================
 *  1. הניסוח שנשבר
 * ========================================================= */
console.log("\nהניסוח שנשבר בפועל");

test("**מי חברת התקשורת שלכם היום? מזוהה כשאלת ספק**", () => {
  /** זה השם המדויק שפייסבוק שלחה, עם קווים תחתונים */
  assert.equal(
    canonicalFieldOf("מי_חברת_התקשורת_שלכם_היום?"),
    "supplier_question"
  );
});

test("**הליד שנשבר נקלט נכון מקצה לקצה**", () => {
  const out = withCanonicalFields({
    full_name: "אבישג כספית פשה",
    phone_number: "+972526703130",
    "מי_חברת_התקשורת_שלכם_היום?": "סלקום",
  });

  assert.equal(out.supplier_question, "סלקום", "השדה לא הושלם");
});

test("ניסוחים נוספים שעלולים להגיע", () => {
  for (const name of [
    "איפה אתם היום?",
    "מי מספק לכם טלוויזיה",
    "חברת הכבלים שלכם",
    "חברת הטלוויזיה הנוכחית",
    "current_company",
  ]) {
    assert.equal(
      canonicalFieldOf(name),
      "supplier_question",
      `"${name}" לא זוהה`
    );
  }
});

/* ============================================================
 *  2. השכבה שלא תישבר בטופס הבא
 * ========================================================= */
console.log("\nזיהוי לפי התשובה");

test("**שאלה בניסוח שאיש לא חזה מזוהה לפי התשובה**", () => {
  /**
   * זו השכבה שנבנתה כדי שלא נחזור לכאן בעוד חודשיים עם
   * ניסוח שלישי.
   */
  const out = withCanonicalFields({
    full_name: "ישראל ישראלי",
    "?מה המצב אצלכם בבית": "פרטנר",
  });

  assert.equal(out.supplier_question, "פרטנר");
});

test("ערך שאינו שם של חברת תקשורת לא נתפס", () => {
  const out = withCanonicalFields({
    full_name: "ישראל ישראלי",
    "?מתי נוח לחזור אליכם": "אחרי הצהריים",
  });

  assert.equal(out.supplier_question, undefined);
  assert.equal(isSupplierValue("אחרי הצהריים"), false);
});

test("שם שדה מפורש גובר על ניחוש לפי ערך", () => {
  const found = supplierFieldOf({
    "מי_חברת_התקשורת_שלכם_היום?": "הוט",
    "?שאלה אחרת": "סלקום",
  });

  assert.equal(found?.value, "הוט");
});

/* ============================================================
 *  3. מה שאסור שיישבר
 * ========================================================= */
console.log("\nמה שאסור שיישבר");

test("**שם קמפיין שמכיל yes לא הופך את הליד ללקוח קיים**", () => {
  /**
   * ============================================================
   *  האזהרה שכתובה בקוד, ובצדק
   * ============================================================
   *
   *  שמות הקמפיינים, העמודים והטפסים של העסק מכילים "yes"
   *  כמעט תמיד - "מצטרפים ל-yes". סריקה רחבה סימנה בעבר
   *  כמעט כל ליד כלקוח קיים ושברה את כל הפילוחים.
   *
   *  השכבה החדשה סורקת ערכים, ולכן היא **חייבת** לעמוד
   *  בבדיקה הזו.
   */
  const extra = {
    full_name: "ישראל ישראלי",
    campaign_name: "מצטרפים ל-yes",
    fb_form: "yes גיאוגרפי",
    ad_name: "yes דצמבר",
    inbox_url: "https://business.facebook.com/latest/yes",
  };

  assert.equal(supplierFieldOf(extra), null, "שדה פייסבוק נתפס כשאלת ספק");
  assert.equal(isExistingCustomer(extra), false, "סומן כלקוח קיים בטעות");
});

test("שדות מוכרים אחרים לא נחטפים לשאלת הספק", () => {
  const found = supplierFieldOf({
    full_name: "יס ישראלי",
    email: "yes@example.com",
    phone_number: "0521234567",
  });

  assert.equal(found, null, "שם או מייל נתפסו כתשובת ספק");
});

/* ============================================================
 *  4. לקוח קיים
 * ========================================================= */
console.log("\nזיהוי לקוח קיים");

test("**לקוח של יס מהטופס החדש מסומן כלקוח קיים**", () => {
  /** זה בדיוק מה שלא עבד, וזה החלק שעלה כסף */
  const extra = withCanonicalFields({
    full_name: "ישראל ישראלי",
    "מי_חברת_התקשורת_שלכם_היום?": "יס",
  });

  assert.equal(supplierAnswer(extra), "יס");
  assert.equal(isExistingCustomer(extra), true);
});

test("סטינג מזוהה גם הוא", () => {
  const extra = withCanonicalFields({
    "מי_חברת_התקשורת_שלכם_היום?": "סטינג",
  });

  assert.equal(isExistingCustomer(extra), true);
});

test("ספק מתחרה אינו לקוח קיים", () => {
  for (const answer of ["הוט", "פרטנר", "סלקום", "אחר / ללא ספק"]) {
    const extra = withCanonicalFields({
      "מי_חברת_התקשורת_שלכם_היום?": answer,
    });

    assert.equal(
      isExistingCustomer(extra),
      false,
      `"${answer}" סומן כלקוח קיים`
    );
  }
});

test("הסימון הידני שלך עדיין גובר", () => {
  const extra = withCanonicalFields({
    "מי_חברת_התקשורת_שלכם_היום?": "הוט",
  });

  assert.equal(isExistingCustomer(extra, "לקוח קיים"), true);
});

/* ============================================================
 *  5. רשימה אחת, לא שתיים
 * ========================================================= */
console.log("\nנקודת אמת אחת");

test("**זיהוי לקוח קיים לא מחזיק רשימת שדות משלו**", () => {
  /**
   * שתי רשימות נפרדות פספסו את אותו טופס, כל אחת בדרכה.
   * רשימה שנייה היא רשימה שתתיישן לבד.
   */
  const src = read("../lib/existing-customer.ts");

  assert.ok(src.includes("supplierFieldOf"), "לא משתמש בזיהוי המשותף");
  assert.ok(
    !src.includes("SUPPLIER_KEYS"),
    "נשארה רשימת שמות שדה שנייה במערכת"
  );
});

test("הלידים שכבר נכנסו מושלמים, ולא רק החדשים", () => {
  /**
   * תיקון הזיהוי לבדו לא מחזיר לידים ששמורים כבר -
   * הם היו נשארים ריקים לנצח.
   */
  const repair = read("../lib/supplier-repair.ts");
  const runner = read("../lib/runner.ts");

  assert.ok(runner.includes("repairSupplierField"), "ההשלמה לא רצה מהמנוע");
  assert.ok(
    repair.includes("supplierFixedAt"),
    "אין חותמת, וההשלמה תסרוק את אותם לידים בכל דקה"
  );
  assert.ok(
    repair.includes("if (typeof current === \"string\" && current.trim()) continue"),
    "ערך קיים עלול להידרס"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
