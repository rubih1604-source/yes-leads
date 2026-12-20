import { db } from "@/lib/db";
import BackLink from "@/components/BackLink";
import AdPerformanceScreen from "@/components/AdPerformanceScreen";
import { combine, totalsOf, type SpendRow, type LeadRow } from "@/lib/campaign-performance";
import { resolveRange } from "@/lib/periods";
import { getSubStatuses } from "@/lib/substatus";
import { getStatuses } from "@/lib/status-store";
import {
  buildLeadRows,
  type MoneyEntry,
  type SubDef,
} from "@/lib/campaign-money";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  האם הקמפיין משתלם
 * ============================================================
 *
 *  מחבר שלושה דברים שעד היום ישבו בנפרד: כמה שילמת לפייסבוק,
 *  כמה לידים נכנסו, וכמה מהם החזירו כסף.
 *
 *  ההכנסה מחושבת לכל הגעה לפי הערוץ שלה: ליד של מכירה שווה
 *  את המחיר שהקונה משלם, וליד שלך שווה את העמלה - אבל רק אם
 *  הוא נסגר.
 */

export default async function AdPerformancePage() {
  const range = resolveRange("this_month");

  const [spendRows, entries, statuses, subStatuses] = await Promise.all([
    db.adSpend
      .findMany({ where: { date: { gte: range.from, lt: range.to } } })
      .catch(() => []),
    db.leadEntry
      .findMany({
        where: { at: { gte: range.from, lt: range.to } },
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

  /**
   * ============================================================
   *  החישוב יושב ב-lib, ולא כאן
   * ============================================================
   *
   *  **הוא היה כתוב כאן, מילה במילה.** ברגע שאותם מספרים
   *  נדרשו גם ברשימת הקמפיינים, העתקה שנייה הייתה אומרת
   *  ששני מסכים מראים שני רווחים שונים על אותו חודש -
   *  לא מיד, אלא בעוד חודשיים, כששדה אחד ישתנה במקום
   *  אחד בלבד.
   *
   *  סגירה ועמלה נלקחות מאותן הגדרות שמסך ההכנסות משתמש
   *  בהן, ועמלת תת-הסטטוס גוברת על עמלת הסטטוס - הכל
   *  בתוך `buildLeadRows`.
   */
  const leads: LeadRow[] = buildLeadRows(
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

  const rows = combine(spend, leads);
  const totals = totalsOf(rows);

  const lastSync = spendRows.reduce<Date | null>(
    (latest, row) =>
      !latest || row.syncedAt > latest ? row.syncedAt : latest,
    null
  );

  return (
    <div className="app">
      <div className="topbar">
        <BackLink fallback="/more" label="חזרה" />
        <h1>
          ביצועי קמפיינים
          <span className="count">החודש</span>
        </h1>
      </div>

      <AdPerformanceScreen
        rows={rows}
        totals={totals}
        hasSpend={spendRows.length > 0}
        lastSync={lastSync ? lastSync.toISOString() : null}
      />
    </div>
  );
}
