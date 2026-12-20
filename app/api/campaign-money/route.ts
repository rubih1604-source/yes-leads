import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import { getStatuses } from "@/lib/status-store";
import { getSubStatuses } from "@/lib/substatus";
import {
  buildLeadRows,
  moneyByCampaign,
  moneyTotals,
  type MoneyEntry,
  type SubDef,
} from "@/lib/campaign-money";
import type { SpendRow } from "@/lib/campaign-performance";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  הכסף של כל קמפיין, לתקופה שהמסך מציג
 * ============================================================
 *
 *  **הטווח מגיע מהלקוח ולא נקבע כאן, וזו הנקודה החשובה.**
 *
 *  ספירת הלידים ברשימת הקמפיינים נגזרת מהמסך עצמו. אילו
 *  השרת היה בוחר טווח משלו - "החודש", נניח - היינו מציגים
 *  הוצאה של חודש מול לידים של שנה, והרווח היה מספר חסר
 *  משמעות שנראה אמין לגמרי.
 *
 *  לכן הצד שקובע את התקופה הוא הצד שמציג אותה.
 */

/** בלי טווח: כל מה שנשלף אי פעם */
function rangeOf(url: URL): { from: Date | null; to: Date | null } {
  const raw = (key: string) => {
    const value = url.searchParams.get(key);
    if (!value) return null;

    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? null : at;
  };

  return { from: raw("from"), to: raw("to") };
}

export async function GET(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { from, to } = rangeOf(new URL(request.url));

  /**
   * ההוצאה נשמרת לפי יום, וההגעות לפי רגע. שניהם נחתכים
   * באותו טווח בדיוק - אחרת הרווח משקר.
   */
  const spendWhere =
    from || to
      ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
      : {};

  const entryWhere =
    from || to
      ? { at: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
      : {};

  const [spendRows, entries, statuses, subStatuses] = await Promise.all([
    db.adSpend.findMany({ where: spendWhere }).catch(() => []),

    db.leadEntry
      .findMany({
        where: entryWhere,
        select: {
          campaign: true,
          isSale: true,
          price: true,
          billable: true,
          lead: { select: { status: true, subStatus: true } },
        },
      })
      .catch(() => []),

    getStatuses().catch(() => []),
    getSubStatuses().catch(() => []),
  ]);

  const leadRows = buildLeadRows(
    entries as MoneyEntry[],
    statuses,
    subStatuses as unknown as SubDef[]
  );

  const spend: SpendRow[] = spendRows.map((row) => ({
    campaignId: row.campaignId,
    campaignName: row.campaignName,
    spend: Number(row.spend ?? 0),
    impressions: row.impressions,
    clicks: row.clicks,
    fbLeads: row.fbLeads,
  }));

  const rows = moneyByCampaign(spend, leadRows);

  /**
   * מתי נשלפה ההוצאה לאחרונה. מספר רווח שמבוסס על שליפה
   * מלפני שבוע הוא מספר ישן, ועדיף שזה יהיה כתוב.
   */
  const lastSync = spendRows.reduce<Date | null>(
    (latest, row) => (!latest || row.syncedAt > latest ? row.syncedAt : latest),
    null
  );

  return NextResponse.json({
    rows,
    totals: moneyTotals(rows),
    lastSync,
  });
}
