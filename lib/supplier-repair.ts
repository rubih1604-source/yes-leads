/**
 * ============================================================
 *  השלמת שאלת הספק ללידים שכבר נכנסו
 * ============================================================
 *
 *  **מה שזה מתקן, וכמה זה עלה.**
 *
 *  טופס חדש ניסח את השאלה "מי חברת התקשורת שלכם היום?" -
 *  בלי המילה "ספק". הזיהוי חיפש את המילה הזו, לא מצא,
 *  והשדה נשמר בכרטיס תחת השם המקורי בלבד.
 *
 *  התוצאה לא הייתה רק שהשורה נראתה ריקה:
 *
 *  - **לקוח קיים של יס מהטופס החדש לא סומן כלקוח קיים.**
 *    התקשרת אליו, ופייסבוק קיבלה עליו אות הפוך מהאמת.
 *  - הפילוח לפי ספק החסיר את כל הלידים מהטופס.
 *
 *  הזיהוי תוקן, אבל לידים שכבר נכנסו שמורים כמו שהם.
 *  **תיקון הזיהוי לבדו לא מחזיר אותם** - הם ימשיכו
 *  להיראות ריקים לנצח. לכן התיקון הזה.
 *
 *  ============================================================
 *   רץ פעם אחת, ולא בכל דקה
 *  ============================================================
 *
 *  רוב הלידים באמת אין להם שאלת ספק, ולכן סריקה חוזרת
 *  הייתה עוברת על אותם לידים לנצח בלי למצוא כלום. תאריך
 *  ב-`Settings` חותם שזה כבר קרה.
 *
 *  לידים חדשים לא צריכים את זה: הם נקלטים דרך הזיהוי
 *  המתוקן מלכתחילה.
 */

import { supplierFieldOf } from "./field-aliases";

/** עד כמה אחורה. מעבר לזה אין טעם מעשי. */
const DAYS_BACK = 90;

export type RepairResult = {
  scanned: number;
  fixed: number;
  reason: string;
};

export async function repairSupplierField(
  force = false
): Promise<RepairResult> {
  const { db } = await import("./db");

  const settings = await db.settings
    .upsert({
      where: { id: "main" },
      create: { id: "main" },
      update: {},
      select: { supplierFixedAt: true },
    })
    .catch(() => null);

  if (!settings) {
    return { scanned: 0, fixed: 0, reason: "אין גישה להגדרות" };
  }

  if (!force && settings.supplierFixedAt) {
    return { scanned: 0, fixed: 0, reason: "כבר רץ" };
  }

  const since = new Date(Date.now() - DAYS_BACK * 24 * 60 * 60 * 1000);

  const leads = await db.lead
    .findMany({
      where: { intakeAt: { gte: since } },
      select: { id: true, extra: true },
    })
    .catch(() => []);

  let fixed = 0;

  for (const lead of leads) {
    const extra = lead.extra;
    if (!extra || typeof extra !== "object" || Array.isArray(extra)) continue;

    const record = extra as Record<string, unknown>;

    /** כבר יש ערך - לא נוגעים. ערך קיים תמיד גובר. */
    const current = record.supplier_question;
    if (typeof current === "string" && current.trim()) continue;

    const found = supplierFieldOf(record);
    if (!found) continue;

    const ok = await db.lead
      .update({
        where: { id: lead.id },
        data: { extra: { ...record, supplier_question: found.value } as never },
      })
      .then(() => true)
      .catch(() => false);

    if (ok) fixed++;
  }

  await db.settings
    .update({ where: { id: "main" }, data: { supplierFixedAt: new Date() } })
    .catch(() => null);

  /**
   * התראה רק כשבאמת תוקן משהו. "0 לידים תוקנו" היא
   * התראה שאומרת כלום, ומלמדת לדלג על התראות.
   */
  if (fixed > 0) {
    await db.alert
      .create({
        data: {
          title: "הושלמה שאלת הספק ללידים ישנים",
          body: `${fixed} לידים נקלטו עם ניסוח שאלה שלא זוהה, והשדה הושלם להם. מעכשיו הם מוצגים בשורה ונבדקים מול לקוח קיים.`,
        },
      })
      .catch(() => null);
  }

  return {
    scanned: leads.length,
    fixed,
    reason: fixed > 0 ? `הושלמו ${fixed} לידים` : "לא נמצא מה להשלים",
  };
}
