/**
 * ============================================================
 *  בחירת קמפיין
 * ============================================================
 *
 *  **שתי בעיות אמיתיות נבדקות כאן:**
 *
 *   1. רשימה שממוינת לפי כמות, שבה קמפיין ענק מלפני חצי
 *      שנה יושב בראש בזמן שמה שהעלית הבוקר נקבר באמצע.
 *
 *   2. **במסך המכירה, קמפיין שלא נרשם לא הופיע כלל** -
 *      ולכן אי אפשר היה לסנן לפיו, למרות שהלידים שלו
 *      כבר יושבים ברשימה.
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
const picker = read("../components/CampaignPicker.tsx");
const list = read("../components/LeadList.tsx");
const sales = read("../components/LeadSalesScreen.tsx");
const api = read("../app/api/campaigns/route.ts");

/* ============================================================
 *  1. המיון
 * ========================================================= */
console.log("\nהמיון");

test("**ממוין לפי הליד האחרון, לא לפי כמות**", () => {
  /**
   * קמפיין ישן שעדיין מביא לידים חשוב יותר מקמפיין חדש
   * שמת. המיון צריך לשקף מה רץ, לא מה גדול.
   */
  assert.ok(
    !/\.sort\(\(a, b\) => b\.count - a\.count\)/.test(list),
    "רשימת הקמפיינים עדיין ממוינת לפי כמות"
  );
  assert.ok(
    list.includes("b.lastAt.localeCompare(a.lastAt)"),
    "אין מיון לפי תאריך הליד האחרון"
  );
});

test("קמפיין בלי תאריך יורד לסוף ולא קופץ לראש", () => {
  const at = picker.indexOf("const at = a.lastAt");
  const block = picker.slice(at, at + 260);
  assert.ok(block.includes("-1"), "קמפיין בלי תאריך יקבל עדיפות");
});

test("יש כותרות חודש", () => {
  assert.ok(picker.includes("const grouped"), "אין חלוקה לחודשים");
  assert.ok(picker.includes("monthKey"), "אין חישוב חודש");
});

/* ============================================================
 *  2. הארכיון
 * ========================================================= */
console.log("\nהארכיון");

test("**ההסתרה כותבת לשדה הקיים, ולא יוצרת מנגנון שני**", () => {
  /**
   * לקמפיין כבר היה שדה "פעיל" שלא היה בשימוש במסך הזה.
   * טבלה חדשה לארכיון הייתה שתי אמיתות לאותו דבר.
   */
  const schema = read("../prisma/schema.prisma");
  assert.ok(
    !/model\s+ArchivedCampaign|archivedAt/.test(schema),
    "נוצר מנגנון ארכיון נפרד"
  );
  assert.ok(
    api.includes("data: { active: body.active }"),
    "ההסתרה לא כותבת לשדה הקיים"
  );
});

test("**אפשר להסתיר קמפיין שלא רשום בטבלה**", () => {
  /**
   * רוב השמות ברשימת הלידים מגיעים מפייסבוק כטקסט חופשי
   * ואין להם שורה בטבלה. בלי זה אי אפשר היה להסתיר
   * בדיוק את מה שעמוס.
   */
  const at = api.indexOf("if (!id) {");
  const block = api.slice(at, at + 900);

  assert.ok(/db\.campaign\s*\n?\s*\.findUnique/.test(block), "לא מחפש לפי שם");
  assert.ok(/db\.campaign\s*\n?\s*\.create/.test(block), "לא יוצר שורה חסרה");
});

test("קמפיין שהוסתר בזמן שהוא מסונן - הסינון מתנקה", () => {
  /** אחרת הרשימה נשארת ריקה בלי שתבין למה */
  assert.ok(
    list.includes("if (hide && campaign === name) setCampaign(null)"),
    "תישאר עם סינון על קמפיין שהוסתר"
  );
});

test("ההסתרה נשמרת בשרת ולא בדפדפן", () => {
  /** אחרת היית מסתיר במחשב ורואה את זה שוב בטלפון */
  assert.ok(
    list.includes('fetch("/api/campaigns"'),
    "ההסתרה לא מגיעה לשרת"
  );
  assert.ok(
    !/localStorage[^\n]*archiv/i.test(list),
    "ההסתרה נשמרת מקומית בדפדפן"
  );
});

test("מצב עריכה - ה-✕ לא מופיע סתם", () => {
  assert.ok(
    picker.includes("editing || inArchive"),
    "כפתור ההסתרה גלוי תמיד, ואפשר ללחוץ עליו בטעות"
  );
});

/* ============================================================
 *  3. מסך המכירה
 * ========================================================= */
console.log("\nמסך המכירה");

test("**קמפיין שלא נרשם מופיע ברשימה**", () => {
  /** זה מה שחסם אותך מלסנן את הסטינג */
  const at = sales.indexOf("const pickerRows");
  const block = sales.slice(at, at + 1800);

  assert.ok(block.includes("for (const entry of entries)"), "הרשימה לא נבנית מהכניסות");
  assert.ok(block.includes('"לא רשום"'), "אין סימון לקמפיין שלא נרשם");
});

test("קמפיין רשום בלי לידים בטווח עדיין מוצג", () => {
  const at = sales.indexOf("const pickerRows");
  const block = sales.slice(at, at + 1800);
  assert.ok(
    block.includes("if (!map.has(c.name))"),
    "קמפיין רשום ייעלם מהרשימה בחודש שקט"
  );
});

test("**הקוביות עוקבות אחרי הקמפיין שנבחר**", () => {
  /**
   * קודם הרשימה הסתננה והמספרים למעלה המשיכו להראות את
   * החודש כולו. מספר שלא תואם את מה שמתחתיו גרוע ממספר
   * שלא קיים.
   */
  for (const expr of [
    "filter ? visible.length : totalMonth",
    "filter ? filteredRevenue : revenueMonth",
    "filter ? excludedCount : excludedTotal",
    "filter ? existingVisible : existingTotal",
  ]) {
    assert.ok(sales.includes(expr), `הקובייה לא עוקבת: ${expr}`);
  }
});

test("אחוז הלקוחות הקיימים מחושב על הנבחר", () => {
  const at = sales.indexOf("const existingVisible");
  const block = sales.slice(at, at + 420);
  assert.ok(block.includes("visible.filter"), "האחוז מחושב על כל החודש");
});

/* ============================================================
 *  4. רכיב אחד לשני המסכים
 * ========================================================= */
console.log("\nרכיב אחד");

test("**שני המסכים משתמשים באותו רכיב**", () => {
  /**
   * שתי רשימות נפרדות היו מתחילות זהות ונפרדות עם כל
   * עדכון - וזו הטעות שכבר עלתה כאן יותר מפעם אחת.
   */
  assert.ok(list.includes("<CampaignPicker"), "מסך הלידים לא משתמש ברכיב");
  assert.ok(sales.includes("<CampaignPicker"), "מסך המכירה לא משתמש ברכיב");
});

test("הארכיון מוצע רק איפה שיש בו משמעות", () => {
  /** במסך המכירה אין ארכיון - שם הרשימה קצרה וקשורה לכסף */
  assert.ok(
    picker.includes("onArchive?:"),
    "הארכיון חובה, גם איפה שהוא לא מתאים"
  );
  assert.ok(
    !/onArchive=\{/.test(sales),
    "הארכיון הופעל במסך המכירה"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
