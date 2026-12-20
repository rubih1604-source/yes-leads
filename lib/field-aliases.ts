/**
 * ============================================================
 *  זיהוי שדות מטפסים בעברית
 * ============================================================
 *
 *  **הבאג שזה מתקן.**
 *
 *  טופס שנבנה בעברית בפייסבוק מחזיר שמות שדות בעברית:
 *
 *      "שם_מלא": "שרה פרידמן"
 *      "דוא\"ל": "sorele1916@gmail.com"
 *
 *  המערכת חיפשה שמות באנגלית בלבד, ולכן ליד כזה נכנס **בלי
 *  שם ובלי מייל** - והקונה קיבל שורה ריקה. הטלפון כן עבר,
 *  כי פייסבוק שולחת אותו תמיד כ-phone_number.
 *
 *  הפתרון לא יכול להיות רשימה ארוכה של כל הצורות האפשריות:
 *  בכל טופס חדש שתבנה יופיע נוסח קצת אחר. לכן ההשוואה
 *  מנורמלת - מורידים ניקוד, קו תחתון, רווחים, מרכאות
 *  וסימני שאלה - ואז משווים.
 *
 *  הקובץ טהור כדי שהזיהוי יהיה מכוסה בבדיקות. שדה שלא
 *  מזוהה פירושו ליד שנמכר ריק.
 */

import { splitName } from "./person-name";

export type CanonicalField =
  | "full_name"
  | "first_name"
  | "last_name"
  | "email"
  | "phone"
  | "address"
  | "supplier_question";

/**
 * מנרמל שם שדה להשוואה.
 *
 * "שם_מלא" · "שם מלא" · "שם-מלא" · "שם מלא?" → "שםמלא"
 */
export function normalizeFieldName(name: string): string {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/["'`״׳]/g, "")
    .replace(/[\s_\-.?:]/g, "")
    .replace(/[֑-ׇ]/g, ""); // ניקוד
}

/**
 * הצורות המוכרות לכל שדה.
 *
 * מספיק שאחת מהן תתאים אחרי נרמול. הסדר לא משנה כי ההשוואה
 * מדויקת, לא חלקית - התאמה חלקית הייתה גורמת ל"שם החברה"
 * להיקלט כשם הלקוח.
 */
const ALIASES: Record<CanonicalField, string[]> = {
  full_name: [
    "full_name",
    "fullname",
    "name",
    "שם מלא",
    "שם_מלא",
    "שםמלא",
    "שם",
    "השם שלך",
    "מה השם שלך",
  ],
  first_name: ["first_name", "firstname", "fname", "שם פרטי", "שם_פרטי"],
  last_name: ["last_name", "lastname", "lname", "surname", "שם משפחה", "שם_משפחה"],
  email: [
    "email",
    "e_mail",
    "email_address",
    "mail",
    'דוא"ל',
    "דואל",
    "דואר אלקטרוני",
    "אימייל",
    "מייל",
    "כתובת מייל",
    "כתובת אימייל",
  ],
  phone: [
    "phone",
    "phone_number",
    "phonenumber",
    "mobile",
    "mobile_number",
    "telephone",
    "tel",
    "טלפון",
    "מספר טלפון",
    "נייד",
    "מספר נייד",
    "טלפון נייד",
  ],
  address: ["address", "street_address", "city", "כתובת", "עיר", "ישוב", "יישוב"],
  supplier_question: [
    "supplier",
    "provider",
    "supplier_question",
    "ספק",
    "ספק נוכחי",
    "מי ספק התקשורת שלכם",
    "מי הספק שלך",
    "חברת הכבלים",
  ],
};

/** טבלת חיפוש מנורמלת, נבנית פעם אחת */
const LOOKUP = new Map<string, CanonicalField>();

for (const [canonical, names] of Object.entries(ALIASES)) {
  for (const name of names) {
    LOOKUP.set(normalizeFieldName(name), canonical as CanonicalField);
  }
}

/**
 * לאיזה שדה מוכר שם השדה הזה מתאים, אם בכלל.
 *
 * מחזיר null לשדה שלא מזוהה - והוא נשמר כמו שהוא בפרטי
 * הליד, כדי שלא יאבד.
 */
export function canonicalFieldOf(name: string): CanonicalField | null {
  const key = normalizeFieldName(name);
  if (!key) return null;

  const exact = LOOKUP.get(key);
  if (exact) return exact;

  /**
   * שאלת הספק היא היחידה שמזוהה גם בהתאמה חלקית.
   *
   * היא מנוסחת אחרת בכל טופס ("מי ספק התקשורת שלכם?",
   * "איזה ספק יש לכם היום?"), ולכן רשימה סגורה לא תחזיק.
   * שאר השדות נשארים בהתאמה מדויקת בכוונה: "שם החברה" לא
   * אמור להיקלט כשם הלקוח.
   */
  if (SUPPLIER_NAME.test(key)) return "supplier_question";

  return null;
}

/**
 * ============================================================
 *  איך מנוסחת שאלת הספק
 * ============================================================
 *
 *  **הרשימה הזו גדלה אחרי שטופס חדש שבר אותה בשקט.**
 *
 *  הניסוח היה "מי חברת התקשורת שלכם היום?" - בלי המילה
 *  "ספק" באף מקום. השאלה נשלחה, התשובה נשמרה, והשדה פשוט
 *  לא זוהה: לא הוצג בשורה, **ולא נבדק מול לקוח קיים**.
 *
 *  לכן יש כאן שתי שכבות, ולא רשימה אחת שתישבר שוב:
 *  הניסוחים המוכרים כאן, והתשובה עצמה למטה.
 */
/**
 * **נכתב בלי רווחים בכוונה.** הבדיקה רצה על השם אחרי
 * נרמול, ו-`normalizeFieldName` מוחק רווחים, קווים תחתונים
 * וסימני פיסוק. דפוס עם רווח פשוט לא יתאים לעולם - וזו
 * בדיוק הטעות שהכנסתי כאן ברגע הראשון, ושהבדיקות תפסו.
 */
const SUPPLIER_NAME =
  /ספק|supplier|provider|חברתהתקשורת|חברתהכבלים|חברתהטלוויזיה|חברתטלוויזיה|איפהאתםהיום|מימספק|currentcompany/;

/**
 * ============================================================
 *  השכבה השנייה: מזהים לפי התשובה
 * ============================================================
 *
 *  **זו השכבה שלא תישבר בטופס הבא.** לא משנה איך תנסח את
 *  השאלה - אם התשובה היא שם של חברת תקשורת, זו שאלת הספק.
 *
 *  הרשימה סגורה בכוונה, וההשוואה מדויקת ולא חלקית. סריקה
 *  רחבה של ערכים כבר שברה כאן דברים בעבר: שמות הקמפיינים
 *  והטפסים מכילים "yes" כמעט תמיד, והכל סומן כלקוח קיים.
 */
const SUPPLIER_VALUES = [
  "הוט",
  "hot",
  "נקסט",
  "next",
  "הוט / נקסט",
  "יס",
  "yes",
  "סטינג",
  "sting",
  "יס\\סטינג",
  "יס/סטינג",
  "פרטנר",
  "partner",
  "סלקום",
  "cellcom",
  "בזק",
  "bezeq",
  "free tv",
  "פרי טיוי",
  "רשת 13",
  "אחר",
  "ללא ספק",
  "אחר / ללא ספק",
  "אין",
];

const SUPPLIER_VALUE_SET = new Set(
  SUPPLIER_VALUES.map((v) => normalizeFieldName(v))
);

/**
 * שדות שלעולם אינם שאלת הספק, גם אם ערכם נראה כמו אחד.
 *
 * **בלי החריגה הזו הכל נשבר**: שמות הקמפיינים, העמודים
 * והטפסים של העסק מכילים "yes" כמעט תמיד, וסריקה לפי ערך
 * הייתה מסמנת כמעט כל ליד כלקוח קיים. זה כבר קרה.
 */
const NEVER_SUPPLIER = /campaign|adset|ad_|form|page|url|id$|_id|source|utm/i;

export function isSupplierValue(value: string): boolean {
  const key = normalizeFieldName(value);
  if (!key) return false;
  return SUPPLIER_VALUE_SET.has(key);
}

/**
 * מוצא את שאלת הספק ברשומה שלמה: קודם לפי שם השדה, ואם
 * אף שם לא זוהה - לפי התשובה.
 *
 * **נקודת האמת היחידה במערכת לשאלה הזו.** קודם היו שתי
 * רשימות נפרדות - אחת כאן ואחת בזיהוי לקוח קיים - ושתיהן
 * פספסו את אותו טופס חדש, כל אחת בדרכה.
 */
export function supplierFieldOf(
  record: Record<string, unknown>
): { key: string; value: string } | null {
  const direct = record.supplier_question;
  if (typeof direct === "string" && direct.trim()) {
    return { key: "supplier_question", value: direct.trim() };
  }

  for (const [name, value] of Object.entries(record)) {
    if (typeof value !== "string" || !value.trim()) continue;
    if (canonicalFieldOf(name) === "supplier_question") {
      return { key: name, value: value.trim() };
    }
  }

  for (const [name, value] of Object.entries(record)) {
    if (typeof value !== "string" || !value.trim()) continue;
    if (NEVER_SUPPLIER.test(name)) continue;
    if (canonicalFieldOf(name)) continue;
    if (isSupplierValue(value)) return { key: name, value: value.trim() };
  }

  return null;
}

/**
 * מוסיף לרשומה את השמות המוכרים, בלי למחוק כלום.
 *
 * השדה המקורי נשאר - גם כדי שתראה בכרטיס בדיוק מה פייסבוק
 * שלחה, וגם כדי שזיהוי שגוי לא ימחק מידע.
 *
 * שדה שכבר קיים בשם המוכר לא נדרס: ערך מפורש תמיד גובר על
 * ערך שנגזר מזיהוי.
 */
export function withCanonicalFields(
  record: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = { ...record };

  for (const [name, value] of Object.entries(record)) {
    if (!value?.trim()) continue;

    const canonical = canonicalFieldOf(name);
    if (!canonical) continue;
    if (out[canonical]?.trim()) continue;

    out[canonical] = value.trim();
  }

  /**
   * ============================================================
   *  שאלת הספק, גם כשאיש לא קרא לה כך
   * ============================================================
   *
   *  רץ אחרי הלולאה: אם שום שם שדה לא זוהה כשאלת ספק,
   *  התשובה עצמה מכריעה. ככה טופס עם ניסוח חדש עובד בלי
   *  שאף אחד יצטרך לשים לב ולעדכן רשימה.
   */
  if (!out.supplier_question?.trim()) {
    const found = supplierFieldOf(out);
    if (found) out.supplier_question = found.value;
  }

  /**
   * שם מלא שמפוצל לשם פרטי ומשפחה.
   *
   * טופס בעברית מחזיר בדרך כלל שדה אחד "שם מלא", והמערכת
   * שומרת שם פרטי ומשפחה בנפרד. בלי הפיצול, השם המלא היה
   * נכנס כשם פרטי והשדה השני היה נשאר ריק.
   *
   * הפיצול עצמו חי ב-person-name, כדי שלא יהיו שני כללי
   * פיצול שונים במערכת.
   */
  const { firstName, lastName } = splitName({
    full: out.full_name,
    first: out.first_name,
    last: out.last_name,
  });

  if (firstName) out.first_name = firstName;
  if (lastName) out.last_name = lastName;

  return out;
}
