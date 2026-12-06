/**
 * ============================================================
 *  ניתוב לידים מאתר חיצוני
 * ============================================================
 *
 *  **מה שזה פותר.** אתר השוואה שולח ליד עם שתי תשובות:
 *  באיזו קטגוריה הוא מתעניין (סלולר, אינטרנט, טלוויזיה,
 *  טריפל) ובאיזו חברה הוא נמצא היום. כל שילוב כזה הולך
 *  לספק אחר.
 *
 *  ============================================================
 *   למה ההתאמה סלחנית
 *  ============================================================
 *
 *  **האתר לא מדבר בדיוק באותה שפה כמו המערכת.** הוא יכול
 *  לשלוח "mobile", "סלולר", "Mobile" או "סלולאר"; "הוט",
 *  "HOT" או "hot mobile". התאמה מדויקת הייתה מפילה לידים
 *  על הבדל של רווח או אות - והליד היה נכנס בלי יעד, בלי
 *  שאף אחד יידע למה.
 *
 *  לכן ההשוואה מתעלמת מרישיות, מרווחים כפולים, ממקפים
 *  ומגרשיים, ולכל חברה אפשר להגדיר שמות נוספים.
 *
 *  **ומה שלא התאים לא נזרק.** ליד שלא נמצא לו יעד נשאר
 *  אצלך עם סיבה כתובה, ולא נעלם.
 */

/**
 * צורת ההשוואה של שם.
 *
 * מורידה רישיות, מאחדת רווחים, ומסירה תווים שהם רק
 * קישוט: מקפים, גרשיים, סוגריים ונקודות. "הוט מובייל",
 * "הוט-מובייל" ו-"HOT Mobile " הופכים לאותו דבר.
 */
export function siteKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    /**
     * כולל את המקף העברי (־) ואת המקפים הארוכים.
     *
     * **"הוט־מובייל" נכתב עם מקף עברי ולא עם מקף רגיל**,
     * והוא נראה זהה על המסך. בלי השורה הזו הוא לא היה
     * מותאם, והליד היה נשאר בלי יעד בלי סיבה נראית
     * לעין.
     */
    .replace(/["'`״׳().,_/\\\-־–—]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type SiteCompanyLike = {
  id: string;
  name: string;
  aliases?: string | null;
  active?: boolean;
  buyerId?: string | null;
};

export type SiteCategoryLike = {
  id: string;
  name: string;
  slug: string;
  active?: boolean;
  companies: SiteCompanyLike[];
};

/** כל השמות שחברה עונה להם */
export function namesOf(company: SiteCompanyLike): string[] {
  const extra = (company.aliases ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  return [company.name, ...extra].map(siteKey).filter(Boolean);
}

/** כל השמות שקטגוריה עונה להם */
export function categoryNames(category: SiteCategoryLike): string[] {
  return [category.name, category.slug].map(siteKey).filter(Boolean);
}

export type RouteMatch = {
  category: SiteCategoryLike | null;
  company: SiteCompanyLike | null;
  /** למה לא נמצאה התאמה - נרשם על הליד כדי שלא תחפש בעיניים */
  reason: string | null;
};

/**
 * מוצא את הקטגוריה והחברה לפי מה שהאתר שלח.
 *
 * **מחזיר סיבה ולא רק null.** ליד שנכנס בלי יעד הוא ליד
 * שאתה צריך להבין מה קרה לו, ו"לא נמצאה התאמה" בלי לומר
 * איזה ערך הגיע הוא בדיוק סוג השקט שגרם כאן לכל הבעיות.
 */
export function matchRoute(
  categories: SiteCategoryLike[],
  input: { category?: string | null; company?: string | null }
): RouteMatch {
  const wantedCategory = siteKey(input.category ?? "");
  const wantedCompany = siteKey(input.company ?? "");

  if (!wantedCategory) {
    return { category: null, company: null, reason: "האתר לא שלח קטגוריה" };
  }

  const category =
    categories.find(
      (c) => c.active !== false && categoryNames(c).includes(wantedCategory)
    ) ?? null;

  if (!category) {
    return {
      category: null,
      company: null,
      reason: `הקטגוריה "${input.category}" לא מוגדרת במערכת`,
    };
  }

  if (!wantedCompany) {
    return {
      category,
      company: null,
      reason: `האתר לא שלח חברה בקטגוריה "${category.name}"`,
    };
  }

  const company =
    category.companies.find(
      (c) => c.active !== false && namesOf(c).includes(wantedCompany)
    ) ?? null;

  if (!company) {
    return {
      category,
      company: null,
      reason: `החברה "${input.company}" לא מוגדרת תחת "${category.name}"`,
    };
  }

  if (!company.buyerId) {
    return {
      category,
      company,
      reason: `ל"${company.name}" אין יעד - הליד נשאר אצלך`,
    };
  }

  return { category, company, reason: null };
}

/**
 * ============================================================
 *  הקטגוריות והחברות שהמערכת מתחילה איתן
 * ============================================================
 *
 *  **ברירת מחדל, לא קוד קשיח.** הן נזרעות פעם אחת ואז
 *  ניתנות לעריכה, מחיקה והוספה מהמסך. מי שיקבל את המערכת
 *  יכול למחוק הכל ולבנות את הרשימה שלו.
 */
export const DEFAULT_SITE_TREE: Array<{
  name: string;
  slug: string;
  companies: string[];
}> = [
  {
    name: "סלולר",
    slug: "mobile",
    companies: [
      "פלאפון",
      "סלקום",
      "פרטנר",
      "הוט מובייל",
      "גולן טלקום",
      "רמי לוי",
      "We4G",
      "019",
    ],
  },
  {
    name: "אינטרנט",
    slug: "internet",
    companies: ["בזק", "הוט", "פרטנר", "סלקום", "יס", "אורנג׳ פייבר"],
  },
  {
    name: "טלוויזיה",
    slug: "tv",
    companies: ["yes", "הוט", "סלקום TV", "פרטנר TV", "סטינג", "Free TV"],
  },
  {
    name: "טריפל",
    slug: "triple",
    companies: ["בזק", "הוט", "פרטנר", "סלקום", "yes"],
  },
];
