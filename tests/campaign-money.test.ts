/**
 * ============================================================
 *  הכסף של כל קמפיין
 * ============================================================
 *
 *  **המספר שנבדק כאן הוא המספר שלפיו תחליט לכבות קמפיין
 *  או להגדיל לו תקציב.** טעות בו לא נראית כמו באג - היא
 *  נראית כמו החלטה עסקית.
 *
 *  שתי הטעויות שהכי קל ליפול אליהן, ושתיהן נבדקות:
 *  קמפיין בלי נתוני הוצאה שמוצג כרווח מושלם, ועמלה
 *  שנלקחת מהסטטוס כשלתת-הסטטוס יש ערך משלו.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildLeadRows,
  moneyByCampaign,
  moneyTotals,
  type MoneyEntry,
  type SubDef,
} from "../lib/campaign-money";
import type { SpendRow } from "../lib/campaign-performance";
import { CAT_CLOSED, type StatusDef } from "../lib/statuses";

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

const STATUSES: StatusDef[] = [
  { name: "חדש", color: "#000" },
  { name: "לא מעוניין", color: "#000" },
  {
    name: "נסגר רק יס",
    color: "#000",
    won: true,
    category: CAT_CLOSED,
    commission: 300,
  },
];

const SUBS: SubDef[] = [
  { name: "ממיר אחד", commission: 350 },
  { name: "2 ממירים", commission: 500 },
  { name: "בלי ערך", commission: 0 },
];

const entry = (over: Partial<MoneyEntry> = {}): MoneyEntry => ({
  campaign: "קמפיין א",
  isSale: false,
  price: null,
  billable: true,
  lead: { status: "חדש", subStatus: null },
  ...over,
});

/* ============================================================
 *  1. העמלה
 * ========================================================= */
console.log("\nאיזו עמלה נלקחת");

test("סגירה בלי תת-סטטוס מקבלת את עמלת הסטטוס", () => {
  const rows = buildLeadRows(
    [entry({ lead: { status: "נסגר רק יס", subStatus: null } })],
    STATUSES,
    SUBS
  );

  assert.equal(rows[0].closed, true);
  assert.equal(rows[0].revenue, 300);
});

test("**עמלת תת-הסטטוס גוברת על עמלת הסטטוס**", () => {
  /**
   * זה כל הטעם בתתי-הסטטוסים של מספר הממירים. בלי
   * הגבירה הזו כל סגירה הייתה שווה אותו דבר, ושתי
   * עסקאות שונות לגמרי היו נראות זהות בדוח.
   */
  const one = buildLeadRows(
    [entry({ lead: { status: "נסגר רק יס", subStatus: "ממיר אחד" } })],
    STATUSES,
    SUBS
  );

  const two = buildLeadRows(
    [entry({ lead: { status: "נסגר רק יס", subStatus: "2 ממירים" } })],
    STATUSES,
    SUBS
  );

  assert.equal(one[0].revenue, 350);
  assert.equal(two[0].revenue, 500);
});

test("תת-סטטוס בלי ערך נופל לעמלת הסטטוס, ולא מאפס אותה", () => {
  /**
   * אחרת מי שלא מילא עמלה לתת-סטטוס אחד היה מגלה שכל
   * הסגירות שלו שוות אפס, בלי שום סימן.
   */
  const rows = buildLeadRows(
    [entry({ lead: { status: "נסגר רק יס", subStatus: "בלי ערך" } })],
    STATUSES,
    SUBS
  );

  assert.equal(rows[0].revenue, 300);
});

test("ליד שלא נסגר לא מכניס כלום", () => {
  const rows = buildLeadRows([entry()], STATUSES, SUBS);
  assert.equal(rows[0].closed, false);
  assert.equal(rows[0].revenue, 0);
});

/* ============================================================
 *  2. לידים שנמכרו
 * ========================================================= */
console.log("\nלידים שנמכרו לקונה");

test("ליד שנמכר מחזיר את המחיר, בלי קשר לסגירה", () => {
  const rows = buildLeadRows(
    [entry({ isSale: true, price: 45, lead: { status: "חדש", subStatus: null } })],
    STATUSES,
    SUBS
  );

  assert.equal(rows[0].revenue, 45);
  assert.equal(rows[0].closed, true);
});

test("**ליד שסומן כלא לחיוב לא מכניס כלום**", () => {
  const rows = buildLeadRows(
    [entry({ isSale: true, price: 45, billable: false })],
    STATUSES,
    SUBS
  );

  assert.equal(rows[0].revenue, 0);
  assert.equal(rows[0].closed, false, "נספר כסגירה למרות שלא שולם עליו");
});

/* ============================================================
 *  3. אין הוצאה אינו אפס הוצאה
 * ========================================================= */
console.log("\nקמפיין בלי נתוני הוצאה");

const spend = (name: string, amount: number): SpendRow => ({
  campaignId: null,
  campaignName: name,
  spend: amount,
  impressions: null,
  clicks: null,
  fbLeads: null,
});

test("**קמפיין בלי שורת הוצאה מקבל null, ולא 0**", () => {
  /**
   * ============================================================
   *  הטעות שהייתה הופכת את המסך למזיק
   * ============================================================
   *
   *  ליד מנגר והוספה ידנית לא עלו כלום בפרסום. אילו
   *  ההוצאה הייתה 0, הרווח היה שווה להכנסה המלאה -
   *  והקמפיין הזה היה מוצג כרווחי ביותר שיש לך, בראש
   *  הרשימה, בלי שהוציא שקל על פרסום.
   */
  const rows = moneyByCampaign(
    [],
    buildLeadRows(
      [
        entry({
          campaign: "ליד מנגר",
          lead: { status: "נסגר רק יס", subStatus: null },
        }),
      ],
      STATUSES,
      SUBS
    )
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].spend, null, "הוצאה לא ידועה הוצגה כאפס");
  assert.equal(rows[0].profit, null, "חושב רווח בלי לדעת כמה שולם");
  assert.equal(rows[0].revenue, 300);
});

test("קמפיין עם הוצאה ובלי לידים כן מופיע", () => {
  /** זו הדרך היחידה לראות כסף שנשרף בלי להחזיר כלום */
  const rows = moneyByCampaign([spend("קמפיין מת", 320)], []);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].spend, 320);
  assert.equal(rows[0].revenue, 0);
  assert.equal(rows[0].profit, -320);
  assert.equal(rows[0].leads, 0);
});

test("רווח מחושב נכון בשני הכיוונים", () => {
  const leads = buildLeadRows(
    [
      entry({ lead: { status: "נסגר רק יס", subStatus: "2 ממירים" } }),
      entry({ lead: { status: "נסגר רק יס", subStatus: null } }),
      entry(),
    ],
    STATUSES,
    SUBS
  );

  const rows = moneyByCampaign([spend("קמפיין א", 400)], leads);

  assert.equal(rows[0].leads, 3);
  assert.equal(rows[0].closed, 2);
  assert.equal(rows[0].revenue, 800);
  assert.equal(rows[0].profit, 400);
});

test("**ההצלבה סלחנית לרווחים ולאותיות גדולות**", () => {
  /**
   * שם הקמפיין מגיע מפייסבוק בצד אחד ומהליד בצד השני.
   * רווח כפול באמצע היה מפצל קמפיין אחד לשתי שורות -
   * אחת עם כל ההוצאה ואחת עם כל ההכנסה.
   */
  const rows = moneyByCampaign(
    [spend("  Campaign  A ", 100)],
    buildLeadRows(
      [
        entry({
          campaign: "campaign a",
          lead: { status: "נסגר רק יס", subStatus: null },
        }),
      ],
      STATUSES,
      SUBS
    )
  );

  assert.equal(rows.length, 1, "אותו קמפיין התפצל לשתי שורות");
  assert.equal(rows[0].spend, 100);
  assert.equal(rows[0].revenue, 300);
});

/* ============================================================
 *  4. הסיכום
 * ========================================================= */
console.log("\nהסיכום למעלה");

test("הסיכום מחבר הכל", () => {
  const rows = moneyByCampaign(
    [spend("א", 100), spend("ב", 200)],
    buildLeadRows(
      [
        entry({ campaign: "א", lead: { status: "נסגר רק יס", subStatus: null } }),
        entry({ campaign: "ב" }),
      ],
      STATUSES,
      SUBS
    )
  );

  const totals = moneyTotals(rows);

  assert.equal(totals.spend, 300);
  assert.equal(totals.revenue, 300);
  assert.equal(totals.profit, 0);
  assert.equal(totals.costPerLead, 150);
});

test("**עלות לליד ריקה כשאין לידים, ולא אפס**", () => {
  const totals = moneyTotals(moneyByCampaign([spend("א", 100)], []));
  assert.equal(totals.costPerLead, null, "אפס כאן נראה כמו לידים בחינם");
});

test("קמפיין בלי הוצאה ידועה לא נספר כאפס בסיכום", () => {
  /**
   * ההכנסה שלו כן נספרת - הוא באמת הכניס. ההוצאה שלו
   * פשוט לא ידועה, ולכן היא לא מוסיפה אפס מדומה.
   */
  const rows = moneyByCampaign(
    [],
    buildLeadRows(
      [entry({ lead: { status: "נסגר רק יס", subStatus: null } })],
      STATUSES,
      SUBS
    )
  );

  const totals = moneyTotals(rows);

  assert.equal(totals.spend, 0);
  assert.equal(totals.revenue, 300);
  assert.equal(totals.profit, 300);
});

/* ============================================================
 *  5. נוסחה אחת בלבד
 * ========================================================= */
console.log("\nרק נוסחה אחת במערכת");

test("**מסך ביצועי הקמפיינים קורא לאותו חישוב, ולא למימוש משלו**", () => {
  /**
   * ============================================================
   *  למה זה נבדק
   * ============================================================
   *
   *  החישוב הזה היה כתוב בתוך העמוד. ברגע שנדרש גם
   *  ברשימת הקמפיינים, העתקה הייתה הדרך המהירה - ושני
   *  מסכים היו מראים שני רווחים שונים על אותו חודש,
   *  לא מיד אלא בעוד חודשיים, כששדה אחד ישתנה במקום
   *  אחד בלבד.
   */
  const page = read("../app/ad-performance/page.tsx");

  assert.ok(page.includes("buildLeadRows"), "העמוד לא משתמש בחישוב המשותף");
  assert.ok(
    !page.includes("commissionBySub"),
    "נשאר בעמוד מימוש שני של חישוב העמלה"
  );
});

test("גם הממשק של רשימת הקמפיינים קורא לאותו חישוב", () => {
  const api = read("../app/api/campaign-money/route.ts");

  assert.ok(api.includes("buildLeadRows"), "הממשק מחשב עמלה בעצמו");
  assert.ok(api.includes("moneyByCampaign"), "הממשק מצליב בעצמו");
});

test("**הטווח מגיע מהמסך ולא נקבע בשרת**", () => {
  /**
   * אחרת היינו מציגים הוצאה של חודש מול לידים של שנה -
   * רווח שנראה אמין לגמרי ואין לו שום משמעות.
   */
  const api = read("../app/api/campaign-money/route.ts");
  const list = read("../components/LeadList.tsx");

  assert.ok(api.includes('searchParams.get("from")') || api.includes('raw("from")'));
  assert.ok(
    list.includes("periodRange(period, rangeFrom, rangeTo)"),
    "המסך לא שולח את הטווח שהוא מציג"
  );
  assert.ok(
    list.includes("moneyLabel"),
    "המספרים מוצגים בלי לכתוב לאיזו תקופה הם שייכים"
  );
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
