/**
 * ============================================================
 *  התשובות שהלקוח מילא בטופס
 * ============================================================
 *
 *  **הכלל כאן הפוך מהכלל של זיהוי הספק, וזה מכוון.**
 *
 *  קודם השורה הציגה שדה אחד בלבד - זה שזוהה כשאלת הספק -
 *  ולכן טופס שניסח את השאלה אחרת הציג שורה ריקה, למרות
 *  שהתשובה הייתה שמורה.
 *
 *  לתצוגה אין שום סיבה לנחש איזו שאלה "חשובה". כל שאלה
 *  שהוספת לטופס היא שאלה ששאלת בכוונה, והתשובה עליה שווה
 *  הצגה. לכן כאן **אין רשימת שמות מוכרים** - יש רשימת
 *  שדות שהם *לא* שאלות: שם, טלפון, מייל, וכל מה שפייסבוק
 *  מצרפת בעצמה.
 *
 *  ------------------------------------------------------------
 *  אזהרה למי שיערוך בעתיד:
 *
 *  **אסור להשתמש בקובץ הזה כדי להחליט מיהו לקוח קיים.**
 *  שם רוחב כזה הוא בדיוק מה ששבר את המערכת בעבר: שמות
 *  הקמפיינים והטפסים מכילים "yes" כמעט תמיד, וסריקה רחבה
 *  סימנה כמעט כל ליד כלקוח קיים.
 *
 *  ההחלטה הזו חיה ב-`existing-customer`, והיא מכוונת
 *  וצרה. כאן זו תצוגה בלבד.
 *  ------------------------------------------------------------
 */

import { canonicalFieldOf } from "./field-aliases";

/**
 * שדות שאינם שאלות שהלקוח ענה עליהן.
 *
 * חלקם נוספים על ידי פייסבוק, חלקם על ידי המערכת, וחלקם
 * שדות הזיהוי הרגילים שכבר מוצגים במקום אחר בשורה.
 */
const NOT_A_QUESTION =
  /^(id|lead_?id|fb_|campaign|adset|ad_|adname|form|page|platform|created|is_organic|source|utm|inbox_url|notify|consent|retailer|partner_name|vehicle|custom_disclaimer)/i;

const NOT_A_QUESTION_EXACT = new Set([
  "full_name",
  "first_name",
  "last_name",
  "phone_number",
  "email",
  "address",
  "supplier_question",
  "שם_מלא",
  "שם מלא",
  'דוא"ל',
  "טלפון",
  "notify",
]);

export type FormAnswer = {
  /** השאלה כפי שהיא נשלחה, מנוקה לקריאה */
  question: string;
  value: string;
};

/** "מי_חברת_התקשורת_שלכם_היום?" -> "מי חברת התקשורת שלכם היום" */
export function prettyQuestion(name: string): string {
  return name
    .replace(/_/g, " ")
    .replace(/\s*\?\s*$/, "")
    .trim();
}

/**
 * כל מה שהלקוח ענה בטופס, מלבד שדות הזיהוי הרגילים.
 *
 * הסדר נשמר כפי שהגיע, כי זה הסדר שבו הלקוח ראה את
 * השאלות.
 */
export function formAnswers(extra: unknown, limit = 3): FormAnswer[] {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return [];

  const record = extra as Record<string, unknown>;
  const out: FormAnswer[] = [];
  const seen = new Set<string>();

  for (const [name, raw] of Object.entries(record)) {
    if (out.length >= limit) break;

    if (typeof raw !== "string") continue;

    const value = raw.trim();
    if (!value) continue;

    if (NOT_A_QUESTION.test(name)) continue;
    if (NOT_A_QUESTION_EXACT.has(name)) continue;

    /**
     * שדה שזוהה כשם, טלפון, מייל או כתובת כבר מוצג
     * במקומו בשורה. הספק הוא היוצא מן הכלל: הוא שאלה
     * לכל דבר, ולכן הוא כן נכלל.
     */
    const canonical = canonicalFieldOf(name);
    if (canonical && canonical !== "supplier_question") continue;

    /** אותה תשובה פעמיים (השדה המקורי והעותק המזוהה) */
    if (seen.has(value)) continue;
    seen.add(value);

    out.push({ question: prettyQuestion(name), value });
  }

  return out;
}

/**
 * מה שמוצג בשורת הליד: הערכים בלבד.
 *
 * **בלי שם השאלה**, כי שאלה בעברית היא משפט שלם ("מי
 * חברת התקשורת שלכם היום?") והיא הייתה דוחקת את כל שאר
 * השורה. אתה יודע מה שאלת בטופס שלך.
 */
export function formAnswersLine(extra: unknown, limit = 3): string | null {
  const answers = formAnswers(extra, limit);
  if (answers.length === 0) return null;

  return answers.map((a) => a.value).join(" · ");
}
