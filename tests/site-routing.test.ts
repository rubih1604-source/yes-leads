/**
 * ============================================================
 *  לידים מהאתר
 * ============================================================
 *
 *  **שתי שאלות נבדקות כאן, ושתיהן עולות כסף אם הן שגויות:**
 *
 *   1. **האם הליד הגיע לספק הנכון.** קטגוריה או חברה
 *      שלא הותאמו פירושן ליד שנשאר אצלך בלי שאף אחד
 *      יידע.
 *
 *   2. **האם זה מנגנון שני.** אם הקובץ הזה יוצר לידים
 *      או שולח לקונים בעצמו, הוא יתחיל זהה למסלול
 *      הקיים וייפרד ממנו עם כל עדכון. זו הטעות שכבר
 *      עלתה כאן ביוקר יותר מפעם אחת.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  siteKey,
  matchRoute,
  namesOf,
  DEFAULT_SITE_TREE,
  type SiteCategoryLike,
} from "../lib/site-routing";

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
const hook = read("../app/api/webhooks/site/route.ts");
const api = read("../app/api/site/route.ts");
const screen = read("../components/SiteScreen.tsx");
const schema = read("../prisma/schema.prisma");

const tree: SiteCategoryLike[] = [
  {
    id: "c1",
    name: "סלולר",
    slug: "mobile",
    companies: [
      { id: "p1", name: "פלאפון", buyerId: "b1" },
      { id: "p2", name: "הוט מובייל", aliases: "HOT, hot mobile", buyerId: "b2" },
      { id: "p3", name: "סלקום", buyerId: null },
      { id: "p4", name: "019", buyerId: "b1", active: false },
    ],
  },
  {
    id: "c2",
    name: "טלוויזיה",
    slug: "tv",
    companies: [{ id: "t1", name: "yes", buyerId: "b3" }],
  },
];

/* ============================================================
 *  1. ההתאמה
 * ========================================================= */
console.log("\nההתאמה בין מה שהאתר שולח למה שמוגדר");

test("**התאמה לפי slug ולפי שם, שניהם**", () => {
  assert.equal(matchRoute(tree, { category: "mobile", company: "פלאפון" }).company?.id, "p1");
  assert.equal(matchRoute(tree, { category: "סלולר", company: "פלאפון" }).company?.id, "p1");
});

test("**רישיות, רווחים ומקפים לא מפילים ליד**", () => {
  /**
   * האתר לא מדבר בדיוק באותה שפה. התאמה מדויקת הייתה
   * מפילה לידים על הבדל של רווח - והם היו נשארים בלי
   * יעד בלי שאף אחד יידע למה.
   */
  for (const v of ["HOT", "hot mobile", "  Hot Mobile  ", "הוט־מובייל", "הוט מובייל"]) {
    const m = matchRoute(tree, { category: "Mobile", company: v });
    assert.equal(m.company?.id, "p2", `"${v}" לא הותאם`);
  }
});

test("siteKey מנקה את מה שצריך ולא יותר", () => {
  assert.equal(siteKey("  HOT-Mobile  "), "hot mobile");
  assert.equal(siteKey('סלקום TV'), "סלקום tv");
  assert.equal(siteKey("אורנג׳"), "אורנג");
});

test("חברה כבויה לא נבחרת", () => {
  const m = matchRoute(tree, { category: "mobile", company: "019" });
  assert.equal(m.company, null);
  assert.ok(m.reason?.includes("019"), "הסיבה לא מזכירה מה הגיע");
});

/* ============================================================
 *  2. מה שלא הותאם
 * ========================================================= */
console.log("\nליד בלי יעד לא נעלם");

test("**כל כישלון מחזיר סיבה שאומרת מה הגיע**", () => {
  const cases: Array<[Record<string, string>, string]> = [
    [{ category: "", company: "פלאפון" }, "לא שלח קטגוריה"],
    [{ category: "גז", company: "פלאפון" }, "גז"],
    [{ category: "mobile", company: "" }, "לא שלח חברה"],
    [{ category: "mobile", company: "חברה שלא קיימת" }, "חברה שלא קיימת"],
  ];

  for (const [input, expect] of cases) {
    const m = matchRoute(tree, input);
    assert.ok(m.reason, `אין סיבה עבור ${JSON.stringify(input)}`);
    assert.ok(
      m.reason!.includes(expect),
      `הסיבה "${m.reason}" לא מזכירה "${expect}"`
    );
  }
});

test("חברה בלי יעד מוחזרת עם סיבה, ולא כ'לא נמצאה'", () => {
  /** ההבדל חשוב: אחד אומר "תוסיף חברה", השני "תחבר ספק" */
  const m = matchRoute(tree, { category: "mobile", company: "סלקום" });
  assert.equal(m.company?.id, "p3", "החברה לא זוהתה בכלל");
  assert.ok(m.reason?.includes("אין יעד"));
});

test("התאמה מלאה מחזירה בלי סיבה", () => {
  const m = matchRoute(tree, { category: "tv", company: "yes" });
  assert.equal(m.reason, null);
  assert.equal(m.company?.buyerId, "b3");
});

test("שמות נוספים נקראים נכון", () => {
  assert.deepEqual(namesOf({ id: "x", name: "הוט", aliases: "HOT , hot " }), [
    "הוט",
    "hot",
    "hot",
  ]);
});

/* ============================================================
 *  3. אין מנגנון שני
 * ========================================================= */
console.log("\nאותה דלת, לא דלת שנייה");

test("**הקליטה מהאתר לא יוצרת לידים בעצמה**", () => {
  assert.ok(
    !/db\.lead\.create|db\.leadEntry\.create/.test(hook),
    "האתר יוצר לידים ישירות - זה מסלול שני שייפרד עם כל עדכון"
  );
  assert.ok(hook.includes("intakeLead("), "לא עובר דרך דלת הקליטה הרגילה");
});

test("**ההעברה לספק עוברת בתור השליחות הקיים**", () => {
  assert.ok(
    hook.includes("queueDelivery("),
    "שליחה ישירה לקונה - בלי יומן, בלי ניסיונות חוזרים, בלי עצירת העברות"
  );
  assert.ok(
    !/fetch\(\s*buyer|webhookUrl/.test(hook),
    "הקובץ שולח בעצמו לכתובת של הקונה"
  );
});

test("**היעד לא משוכפל כהגדרה, אלא מוצבע**", () => {
  /**
   * העתקת כתובת וטוקן לכל חברה הייתה יוצרת עשרות עותקים
   * שמתחילים זהים ונפרדים עם כל עדכון.
   */
  const model = schema.slice(
    schema.indexOf("model SiteCompany"),
    schema.indexOf("model SiteCompany") + 900
  );
  assert.ok(model.includes("buyerId"), "אין הצבעה על קונה");
  assert.ok(
    !/webhookUrl|webhookSecret|fieldMap/.test(model),
    "הגדרות שליחה שוכפלו לתוך החברה - מנגנון שני"
  );

  const at = api.indexOf('case "duplicate"');
  const block = api.slice(at, at + 1400);
  assert.ok(
    block.includes("buyerId: source.buyerId"),
    "השכפול מעתיק הגדרות במקום להצביע"
  );
});

test("המסך לא מגדיר כתובת וטוקן בעצמו", () => {
  /**
   * הוא כן **מציג** אם לקונה חסרה כתובת, וזה בסדר -
   * האיסור הוא על הגדרה שנייה, לא על תצוגה.
   */
  assert.ok(
    !/webhookSecret|fieldMap|bodyTemplate/.test(screen),
    "המסך מגדיר שליחה בעצמו - יש שתי הגדרות לאותו דבר"
  );
  assert.ok(
    !/onChange[^}]*webhookUrl|value=\{[^}]*webhookUrl/.test(screen),
    "יש שדה עריכה לכתובת - זו הגדרה שנייה"
  );
});

test("**המקף העברי לא מפיל התאמה**", () => {
  /** "הוט־מובייל" נראה זהה ל"הוט-מובייל" אבל הוא תו אחר */
  assert.equal(siteKey("הוט־מובייל"), siteKey("הוט-מובייל"));
  assert.equal(siteKey("פרטנר–TV"), "פרטנר tv");
});

/* ============================================================
 *  4. ההגנות
 * ========================================================= */
console.log("\nההגנות של דלת ציבורית");

test("**בלי טוקן מוגדר הדלת סגורה**", () => {
  /**
   * ברירת מחדל פתוחה בכתובת ציבורית היא דרך בטוחה למלא
   * את הרשימה בזבל - ולהעביר אותו גם לספקים שלך.
   */
  assert.ok(
    hook.includes("!expected || token !== expected"),
    "אפשר לשלוח לידים בלי טוקן"
  );
});

test("הגשה כפולה לא נשלחת לספק פעמיים", () => {
  assert.ok(
    hook.includes("!outcome.entryId"),
    "אותה הגשה פעמיים תגיע לספק פעמיים"
  );
});

test("ליד בלי יעד מתריע ולא נופל בשקט", () => {
  assert.ok(
    hook.includes("נשאר אצלך"),
    "ליד בלי יעד ייעלם בלי שתדע"
  );
});

test("**הקליטה מחזירה מזהים, וזו תוספת ולא שינוי**", () => {
  const intake = read("../app/api/webhooks/leadmanager/route.ts");
  assert.ok(intake.includes("leadId: resultLeadId"), "אין מזהה בתשובה");
  assert.ok(intake.includes("entryId: resultEntryId"), "אין מזהה כניסה");
  assert.ok(
    intake.includes("ok: true,\n      leadId:"),
    "ok הוסר מהתשובה - מי שקרא אותו יישבר"
  );
});

/* ============================================================
 *  5. מוכן למכירה
 * ========================================================= */
console.log("\nנקי למכירה");

test("**שם האתר הוא הגדרה, לא קוד**", () => {
  /**
   * מי שיקבל את המערכת כותב את שם האתר שלו, והלשונית
   * נקראת בשמו. אין כאן שום אתר מסוים בקוד.
   */
  assert.ok(schema.includes("siteName"), "שם האתר לא ניתן להגדרה");
  assert.ok(
    !/easypeasy/i.test(hook) && !/easypeasy/i.test(screen),
    "שם אתר מסוים קשיח בקוד"
  );
  assert.ok(
    !/easypeasy/i.test(read("../lib/site-routing.ts")),
    "שם אתר מסוים קשיח בלוגיקה"
  );
});

test("הקטגוריות והחברות ניתנות לעריכה ולא קשיחות", () => {
  assert.ok(DEFAULT_SITE_TREE.length >= 4, "חסרות קטגוריות ברירת מחדל");
  assert.ok(
    api.includes('case "category"') && api.includes('case "company"'),
    "אי אפשר לערוך את הרשימה - היא קוד קשיח"
  );
  assert.ok(api.includes("seedOnce"), "הזריעה תרוץ שוב ותדרוס עריכות");
});

test("הזריעה קורית פעם אחת בלבד", () => {
  const at = api.indexOf("async function seedOnce");
  const body = api.slice(at, at + 400);
  assert.ok(body.includes("if (count > 0) return"), "הזריעה תכפיל קטגוריות");
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
