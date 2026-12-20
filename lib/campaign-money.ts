/**
 * ============================================================
 *  כמה כל קמפיין הוציא, הכניס, והשאיר
 * ============================================================
 *
 *  **למה הקובץ הזה נולד.**
 *
 *  החישוב הזה כבר היה קיים - בתוך מסך ביצועי הקמפיינים,
 *  כתוב ישירות בעמוד. ברגע שהמספרים האלה נדרשו גם ברשימת
 *  הקמפיינים, היו שתי אפשרויות: להעתיק אותו, או להוציא
 *  אותו החוצה.
 *
 *  **העתקה הייתה אומרת ששני מסכים מראים שני רווחים שונים
 *  על אותו חודש** - לא מיד, אלא בעוד חודשיים, כששדה אחד
 *  ישתנה במקום אחד בלבד. אין דרך לגלות את זה חוץ מלשים
 *  לב שהמספרים לא מסתדרים, וזה מאוחר מדי.
 *
 *  לכן העמוד קורא לפונקציות כאן, והממשק החדש קורא לאותן
 *  פונקציות בדיוק.
 *
 *  ============================================================
 *   "אין נתונים" אינו אפס
 *  ============================================================
 *
 *  קמפיין שלא הגיע מפייסבוק - ליד מנגר, הוספה ידנית -
 *  אין לו הוצאה **ידועה**, וזה לא אותו דבר כמו הוצאה של
 *  אפס. אפס נראה כמו פרסום בחינם ורווח מושלם, וזה הרווח
 *  הכי מטעה שיש.
 *
 *  לכן `spend` ו-`profit` הם `null` כשאין שורת הוצאה, ולא 0.
 */

import { normalize, type LeadRow, type SpendRow } from "./campaign-performance";
import type { StatusDef } from "./statuses";

/** שורת הגעה כפי שהיא נטענת מהמסד */
export type MoneyEntry = {
  campaign: string | null;
  isSale: boolean;
  price: number | null;
  billable: boolean;
  lead: { status: string; subStatus: string | null };
};

export type SubDef = { name: string; commission?: number | null };

/**
 * ============================================================
 *  מהגעה לשורת כסף
 * ============================================================
 *
 *  **הועתק מילה במילה ממסך ביצועי הקמפיינים**, ועכשיו
 *  שניהם קוראים אותו מכאן.
 *
 *  שני כללים חיים בתוכה, ושניהם כבר נקבעו במקום אחר
 *  במערכת:
 *
 *  1. **ליד שנמכר מחזיר כסף בעצם ההגעה**, בלי קשר לסגירה -
 *     ולכן הוא נחשב סגור לצורך החישוב, אלא אם סומן כלא
 *     לחיוב.
 *  2. **עמלת תת-הסטטוס גוברת** על עמלת הסטטוס, ואם אין
 *     לה ערך נופלים לעמלת הסטטוס. ככה "ממיר אחד" ו"שני
 *     ממירים" מקבלים ערכים שונים בלי להכפיל סטטוסים.
 */
export function buildLeadRows(
  entries: MoneyEntry[],
  statuses: StatusDef[],
  subStatuses: SubDef[]
): LeadRow[] {
  /**
   * סגירה נקבעת לפי אותו סימון שמסך ההכנסות משתמש בו.
   * שני מסכים שמחליטים "מה נחשב סגירה" בדרכים שונות
   * יראו לך שתי הכנסות שונות על אותו חודש.
   */
  const closingStatuses = new Set(
    statuses.filter((s) => s.won).map((s) => s.name)
  );

  const commissionByStatus = new Map(
    statuses.map((s) => [s.name, Number(s.commission ?? 0)])
  );

  const commissionBySub = new Map(
    subStatuses.map((s) => [s.name, Number(s.commission ?? 0)])
  );

  return entries.map((entry) => {
    if (entry.isSale) {
      const paid = entry.billable ? Number(entry.price ?? 0) : 0;
      return { campaign: entry.campaign, closed: paid > 0, revenue: paid };
    }

    const closed = closingStatuses.has(entry.lead.status);

    const subValue = entry.lead.subStatus
      ? commissionBySub.get(entry.lead.subStatus) ?? 0
      : 0;

    const commission =
      subValue > 0 ? subValue : commissionByStatus.get(entry.lead.status) ?? 0;

    return {
      campaign: entry.campaign,
      closed,
      revenue: closed ? commission : 0,
    };
  });
}

/* ============================================================
 *  השורה שמוצגת ליד שם הקמפיין
 * ========================================================= */

export type MoneyRow = {
  name: string;
  /** ריק = אין נתוני הוצאה מפייסבוק. **לא** אפס. */
  spend: number | null;
  revenue: number;
  /** ריק כשאין הוצאה ידועה - אי אפשר לחשב רווח בלי לדעת כמה שולם */
  profit: number | null;
  leads: number;
  closed: number;
};

export type MoneyTotals = {
  spend: number;
  revenue: number;
  profit: number;
  /** ריק כשאין לידים, ולא 0 */
  costPerLead: number | null;
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * מצליב הוצאה והכנסה לפי **שם** הקמפיין, כי זה מה שנשמר
 * על ההגעה. ההשוואה סלחנית כמו בכל שאר המערכת.
 */
export function moneyByCampaign(
  spendRows: SpendRow[],
  leadRows: LeadRow[]
): MoneyRow[] {
  const spendByName = new Map<string, number>();

  for (const row of spendRows) {
    const key = normalize(row.campaignName ?? "");
    if (!key) continue;
    spendByName.set(key, (spendByName.get(key) ?? 0) + Number(row.spend ?? 0));
  }

  const leadByName = new Map<
    string,
    { name: string; leads: number; closed: number; revenue: number }
  >();

  for (const row of leadRows) {
    const key = normalize(row.campaign ?? "");
    if (!key) continue;

    const current = leadByName.get(key) ?? {
      name: row.campaign ?? "",
      leads: 0,
      closed: 0,
      revenue: 0,
    };

    current.leads++;
    if (row.closed) current.closed++;
    current.revenue += Number(row.revenue ?? 0);

    leadByName.set(key, current);
  }

  const keys = new Set([...spendByName.keys(), ...leadByName.keys()]);
  const out: MoneyRow[] = [];

  for (const key of keys) {
    const leadSide = leadByName.get(key);
    const spend = spendByName.has(key) ? round(spendByName.get(key) as number) : null;
    const revenue = round(leadSide?.revenue ?? 0);

    out.push({
      name: leadSide?.name ?? key,
      spend,
      revenue,
      profit: spend === null ? null : round(revenue - spend),
      leads: leadSide?.leads ?? 0,
      closed: leadSide?.closed ?? 0,
    });
  }

  return out;
}

export function moneyTotals(rows: MoneyRow[]): MoneyTotals {
  let spend = 0;
  let revenue = 0;
  let leads = 0;

  for (const row of rows) {
    spend += row.spend ?? 0;
    revenue += row.revenue;
    leads += row.leads;
  }

  return {
    spend: round(spend),
    revenue: round(revenue),
    profit: round(revenue - spend),
    costPerLead: leads > 0 ? round(spend / leads) : null,
  };
}
