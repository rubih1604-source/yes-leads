import { DEFAULT_STATUSES, CAT_OUT, CAT_CLOSED, type StatusDef } from "./statuses";

/**
 * ============================================================
 *  רלוונטי, בטיפול, לא רלוונטי, סגירה
 * ============================================================
 *
 *  **מה שזה עונה עליו בשורה אחת:** מתוך הלידים שנכנסו,
 *  כמה באמת היה איתם מה לעשות.
 *
 *  ============================================================
 *   למה זה לא נגזר מהקטגוריות לבד
 *  ============================================================
 *
 *  הקטגוריות הקיימות כמעט מתאימות, אבל לא בדיוק:
 *  **"אין מענה" הוא רלוונטי ו"אין מענה 2" כבר לא**, למרות
 *  ששניהם באותה קטגוריה. זו החלטה עסקית שלך - אחרי
 *  ניסיון שני בלי מענה הליד כבר לא שווה את הזמן - ולא
 *  משהו שנובע מהמבנה.
 *
 *  לכן יש כאן רשימת חריגים מפורשת. **עדיף חריג שכתוב
 *  בשם** מאשר קטגוריה שמישהו ישנה בעתיד ויזיז בלי
 *  לשים לב את כל המספרים.
 *
 *  ============================================================
 *   מספר לא תקין
 *  ============================================================
 *
 *  ליד עם מספר פסול אינו רלוונטי בלי קשר לסטטוס שלו -
 *  אי אפשר להתקשר אליו. הוא נספר כלא רלוונטי גם אם
 *  הסטטוס שלו עדיין "חדש".
 */

export type Bucket = "relevant" | "working" | "out" | "won";

/**
 * סטטוסים שלא רלוונטיים למרות הקטגוריה שלהם.
 *
 * כרגע אחד: ניסיון שני בלי מענה.
 */
const OUT_OVERRIDE = new Set(["אין מענה 2"]);

/** הסטטוסים שנחשבים "בטיפול" - עבודה פעילה מול הלקוח */
const WORKING = new Set([
  "קיבל הצעה/פולואפ",
  "נשלחה הצעת מחיר",
  "שיחת המשך",
  "מבצע חדש",
]);

export type LeadLike = {
  status: string;
  /** האם המספר פסול. ליד כזה אינו רלוונטי בלי קשר לסטטוס */
  badPhone?: boolean;
};

/**
 * לאיזו קבוצה שייך הליד.
 *
 * **"סגירה" היא תת-קבוצה של "רלוונטי" ולא קבוצה נפרדת** -
 * עסקה שנסגרה הייתה בוודאי רלוונטית. לכן אחוז הסגירות
 * נמדד מתוך הרלוונטיים, וזה המספר שמעיד על העבודה שלך:
 * אי אפשר לסגור לקוח קיים או מספר שגוי, ואין סיבה
 * שהם יורידו לך את האחוז.
 */
export function bucketOf(
  lead: LeadLike,
  statuses: StatusDef[] = DEFAULT_STATUSES
): Bucket {
  if (lead.badPhone) return "out";
  if (OUT_OVERRIDE.has(lead.status)) return "out";

  const def = statuses.find((s) => s.name === lead.status);

  /**
   * ============================================================
   *  הקטגוריה קובעת סגירה, לא רק הסימון
   * ============================================================
   *
   *  **מה שזה מתקן.** סגירה אינה רק שלוש השורות שנולדו
   *  עם המערכת. כשנוסף סטטוס סגירה חדש - ממיר אחד, שני
   *  ממירים, כל וריאציה עתידית - הוא נכנס לקטגוריית
   *  "סגירות" באופן טבעי, אבל הסימון `won` הוא תיבה
   *  נפרדת שצריך לזכור לסמן.
   *
   *  מי ששכח לסמן אותה גילה סגירה שלא נספרה בשום מקום:
   *  לא בקוביות, לא באחוז הסגירה, ומהיום גם לא הייתה
   *  נשלחת למטא כהמרה - כלומר פייסבוק הייתה לומדת
   *  שהליד הזה לא שווה כלום.
   *
   *  **הקטגוריה היא ההחלטה, והסימון הוא קיצור דרך נוסף.**
   *  מספיק אחד מהם.
   */
  if (def?.won || def?.category === CAT_CLOSED) return "won";
  if (def?.category === CAT_OUT) return "out";
  if (WORKING.has(lead.status)) return "working";

  /**
   * סטטוס שלא מוכר נספר כרלוונטי.
   *
   * **בכוונה.** סטטוס שהוספת ועוד לא סווג - עדיף שייספר
   * כליד שצריך טיפול מאשר שייעלם מהמספרים בשקט.
   */
  return "relevant";
}

export type BucketSummary = {
  total: number;
  /** כולל את הסגירות ואת מי שבטיפול */
  relevant: number;
  working: number;
  out: number;
  won: number;
  /** אחוזים מעוגלים, מוכנים לתצוגה */
  relevantPct: number;
  outPct: number;
  workingPct: number;
  /** סגירות מתוך הרלוונטיים - זה המספר שמעיד על העבודה */
  wonOfRelevantPct: number;
  /** וגם מתוך הכל, למי שרגיל למדוד ככה */
  wonOfTotalPct: number;
};

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

export function summarize(
  leads: LeadLike[],
  statuses: StatusDef[] = DEFAULT_STATUSES
): BucketSummary {
  let working = 0;
  let out = 0;
  let won = 0;

  for (const lead of leads) {
    const bucket = bucketOf(lead, statuses);

    if (bucket === "working") working++;
    else if (bucket === "out") out++;
    else if (bucket === "won") won++;
  }

  const total = leads.length;
  const relevant = total - out;

  return {
    total,
    relevant,
    working,
    out,
    won,
    relevantPct: pct(relevant, total),
    outPct: pct(out, total),
    workingPct: pct(working, total),
    wonOfRelevantPct: pct(won, relevant),
    wonOfTotalPct: pct(won, total),
  };
}

/** האם הליד שייך לקובייה שנבחרה */
export function inBucket(
  lead: LeadLike,
  bucket: Bucket | null,
  statuses: StatusDef[] = DEFAULT_STATUSES
): boolean {
  if (!bucket) return true;

  const actual = bucketOf(lead, statuses);

  /**
   * "רלוונטיים" כוללת גם את מי שבטיפול וגם את הסגירות,
   * בדיוק כמו המספר שמוצג על הקובייה. אחרת לחיצה על
   * קובייה שכתוב עליה 44 הייתה מציגה 20 לידים.
   */
  if (bucket === "relevant") return actual !== "out";

  return actual === bucket;
}

export const BUCKET_LABEL: Record<Bucket, string> = {
  relevant: "רלוונטיים",
  working: "בטיפול",
  out: "לא רלוונטיים",
  won: "סגירות",
};
