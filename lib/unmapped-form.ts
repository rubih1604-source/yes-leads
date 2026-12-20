/**
 * ============================================================
 *  טופס שאף אחד לא שייך
 * ============================================================
 *
 *  **מה שזה פותר, בדיוק כפי שזה קרה.**
 *
 *  נפתח טופס חדש בפייסבוק, ושכחת לשייך אותו לערוץ של
 *  הקונה. הליד נכנס, אף מנגנון לא תפס אותו, וברירת המחדל
 *  שלחה אותו אליך.
 *
 *  **ברירת המחדל עצמה נכונה** - ליד שלא שויך צריך להישאר
 *  אצלך ולא להימכר בטעות. מה שלא היה בסדר הוא שהיא קרתה
 *  **בשקט**: שום סימן, שום הודעה, ואתה מגלה את זה במקרה
 *  בעין, כשאתה רואה ליד זר ברשימה. בינתיים כל הלידים
 *  מהטופס החדש ממשיכים לזרום למקום הלא נכון.
 *
 *  ============================================================
 *   התראה אחת לטופס, לא אחת לליד
 *  ============================================================
 *
 *  טופס שלא שויך מייצר עשרות לידים ביום. עשרות התראות
 *  זהות היו הופכות את מרכז ההתראות לרעש שמתרגלים לדלג
 *  עליו - וזה גרוע יותר מאפס התראות, כי זה נראה כאילו
 *  יש כיסוי.
 *
 *  לכן: התראה אחת לכל מפתח, כל עוד קיימת כבר אחת כזו
 *  שלא נקראה. ברגע שתסמן אותה כנקראה ותתקן - היא לא
 *  תחזור. אם לא תיקנת, היא תחזור בפעם הבאה.
 */

export type UnmappedInput = {
  leadId: string;
  /** ההסבר שהקליטה רשמה. ריק = אף אחד לא תפס */
  matchedOn: string | null;
  formId?: string | null;
  formName?: string | null;
  campaign?: string | null;
  leadName?: string | null;
};

/** הכותרת קבועה, כדי שאפשר יהיה למצוא התראה קודמת */
export const UNMAPPED_TITLE = "טופס חדש שלא שויך לאף ערוץ";

/**
 * המפתח שמזהה את הטופס. מזהה עדיף על שם, ושם עדיף על
 * כלום - בדיוק כמו בשרשרת ההכרעה עצמה.
 */
export function mappingKey(input: UnmappedInput): string | null {
  const formId = input.formId?.trim();
  if (formId) return formId;

  const formName = input.formName?.trim();
  if (formName) return formName;

  const campaign = input.campaign?.trim();
  if (campaign) return campaign;

  return null;
}

/**
 * האם יש כאן בכלל מה להתריע עליו.
 *
 * `matchedOn` מלא = מישהו תפס את הליד, והכל כשורה.
 * בלי שום מזהה אין על מה להצביע, ו"טופס לא ידוע" בלי שם
 * הוא התראה שאי אפשר לפעול לפיה.
 */
export function shouldWarn(input: UnmappedInput): boolean {
  if (input.matchedOn) return false;
  return mappingKey(input) !== null;
}

export async function warnUnmappedForm(
  input: UnmappedInput
): Promise<{ warned: boolean; reason: string }> {
  if (!shouldWarn(input)) {
    return { warned: false, reason: "הליד שויך, או שאין מזהה להצביע עליו" };
  }

  const key = mappingKey(input) as string;
  const { db } = await import("./db");

  /**
   * התראה קיימת שלא נקראה על אותו מפתח - לא מתריעים שוב.
   * החיפוש לפי הכותרת הקבועה ולפי המפתח שמופיע בגוף.
   */
  const existing = await db.alert
    .findFirst({
      where: { title: UNMAPPED_TITLE, read: false, body: { contains: key } },
      select: { id: true },
    })
    .catch(() => null);

  if (existing) {
    return { warned: false, reason: "כבר יש התראה פתוחה על הטופס הזה" };
  }

  const what = input.formName?.trim()
    ? `"${input.formName.trim()}"`
    : input.campaign?.trim()
      ? `קמפיין "${input.campaign.trim()}"`
      : `מזהה ${key}`;

  await db.alert
    .create({
      data: {
        leadId: input.leadId,
        title: UNMAPPED_TITLE,
        body:
          `${what} (${key}) לא משויך לאף ערוץ, ולכן הליד${
            input.leadName?.trim() ? ` של ${input.leadName.trim()}` : ""
          } נשאר אצלך. ` +
          `אם הוא אמור לעבור לקונה - לשייך את הטופס בהתממשקות, ואז להעביר ידנית את מה שכבר נכנס.`,
      },
    })
    .catch(() => null);

  /**
   * מסומן גם על הליד עצמו. ההתראה נקראת ונעלמת, והסימון
   * נשאר - כדי שאפשר יהיה למצוא בדיעבד את כל מי שנכנס
   * בזמן שהטופס לא היה משויך.
   */
  await db.lead
    .update({ where: { id: input.leadId }, data: { needsMapping: true } })
    .catch(() => null);

  return { warned: true, reason: `הותרע על ${key}` };
}
