/**
 * ============================================================
 *  התקנת הסטטוס "נסגר אצל משווק אחר"
 * ============================================================
 *
 *  **למה צריך בכלל קובץ בשביל להוסיף סטטוס.**
 *
 *  רשימת ברירת המחדל ב-`statuses.ts` נטענת למסד **רק
 *  כשטבלת הסטטוסים ריקה לגמרי** - כלומר פעם אחת, ביום
 *  שהמערכת עלתה. סטטוס שנולד בקוד אחרי זה פשוט לא יופיע,
 *  ואין שום סימן לכך: פותחים את רשימת הסטטוסים, והוא לא
 *  שם.
 *
 *  ============================================================
 *   למה זה רץ מעצמו, ולא כפתור תחזוקה
 *  ============================================================
 *
 *  **כי כפתור שצריך לזכור ללחוץ עליו הוא תכונה שלא
 *  קיימת.** זה כבר קרה כאן: אחרי עדכון קודם נשארו שלושה
 *  כפתורי תחזוקה, ומי שלא לחץ עליהם לא קיבל כלום ולא ידע.
 *
 *  ============================================================
 *   ולמה זה רץ פעם אחת בלבד
 *  ============================================================
 *
 *  אם תמחק את הסטטוס הזה בכוונה, המערכת לא תחזיר אותו
 *  בסבב הבא. תאריך ב-`Settings` חותם שההתקנה כבר קרתה.
 *  בלעדיו המערכת הייתה מתווכחת איתך בכל דקה.
 */

import { CAT_LOST, DEFAULT_STATUSES } from "./statuses";

/** השם היחיד שהקובץ הזה אחראי עליו */
export const LOST_STATUS = "נסגר אצל משווק אחר";

export type SeedResult = {
  created: boolean;
  reason: string;
};

export async function seedLostStatus(force = false): Promise<SeedResult> {
  const { db } = await import("./db");

  const settings = await db.settings
    .upsert({
      where: { id: "main" },
      create: { id: "main" },
      update: {},
      select: { id: true, lostStatusSeededAt: true },
    })
    .catch(() => null);

  if (!settings) return { created: false, reason: "אין גישה להגדרות" };

  if (!force && settings.lostStatusSeededAt) {
    return { created: false, reason: "כבר הותקן" };
  }

  /**
   * קיים כבר? מסמנים ויוצאים. יכול לקרות אם המערכת עלתה
   * מאפס אחרי העדכון, ואז הוא נטען עם ברירת המחדל.
   */
  const existing = await db.status
    .findUnique({ where: { name: LOST_STATUS }, select: { name: true } })
    .catch(() => null);

  const stamp = () =>
    db.settings
      .update({
        where: { id: "main" },
        data: { lostStatusSeededAt: new Date() },
      })
      .catch(() => null);

  if (existing) {
    await stamp();
    return { created: false, reason: "הסטטוס כבר קיים" };
  }

  const def = DEFAULT_STATUSES.find((s) => s.name === LOST_STATUS);

  /**
   * המיקום ברשימה: אחרי הסגירות, לפני כל מה שאין לו
   * קטגוריה. נגזר מהסטטוס האחרון שקיים כדי שלא ייפול
   * לראש הרשימה ויסיט את כל מה שהתרגלת אליו.
   */
  const last = await db.status
    .findFirst({ orderBy: { position: "desc" }, select: { position: true } })
    .catch(() => null);

  const created = await db.status
    .create({
      data: {
        name: LOST_STATUS,
        color: def?.color ?? "#a855f7",
        position: (last?.position ?? 100) + 1,
        terminal: true,
        /**
         * **לא** `won`. זה לא כסף שלך, ואסור שזה ייספר
         * בקוביות כסגירה - מטא מקבלת על זה המרה דרך
         * `lib/capi.ts`, וזה מקום אחר לגמרי.
         */
        won: false,
        category: CAT_LOST,
        builtin: true,
      },
    })
    .catch(() => null);

  await stamp();

  /** המטמון מחזיק 15 שניות, ובלי ניקוי הסטטוס לא יופיע מיד */
  const { clearStatusCache } = await import("./status-store");
  clearStatusCache();

  return created
    ? { created: true, reason: "הסטטוס נוסף" }
    : { created: false, reason: "היצירה נכשלה" };
}
