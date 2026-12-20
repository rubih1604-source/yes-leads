import { db } from "@/lib/db";
import { getStatuses } from "@/lib/status-store";
import FollowupsScreen from "@/components/FollowupsScreen";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  הודעות אוטומטיות ללקוח
 * ============================================================
 *
 *  **זה לא מנגנון חדש - זו תצוגה חדשה לאותם חוקים.**
 *
 *  מסך החוקים הישן מערבב שלושה דברים שונים: הודעות
 *  ללקוח, התראות אליך, והעברות סטטוס אוטומטיות. כשהכל
 *  נראה אותו דבר, אי אפשר לדעת מה באמת יישלח ללקוח -
 *  וזה בדיוק מה שקרה: "אחרי 5 שעות" התברר כהתראה אליך
 *  ולא כהודעה, ושלושה חוקים היו כבויים בלי שאיש שם לב.
 *
 *  כאן מוצגות **רק ההודעות**, ורק הן ניתנות לעריכה.
 *  ההתראות וההעברות נשארות במסך החוקים, ולא נגענו בהן.
 *
 *  אותה טבלה, אותו מנוע, אותן משימות. מה שהשתנה הוא
 *  שאי אפשר יותר להגדיר משהו שלא קיים.
 */
export default async function FollowupsPage() {
  const [statuses, templates, rules] = await Promise.all([
    getStatuses().catch(() => []),

    db.template
      .findMany({
        where: { approved: true },
        orderBy: { name: "asc" },
        select: { name: true, displayName: true, bodyText: true },
      })
      .catch(() => []),

    db.rule
      .findMany({
        where: { action: "send_template" },
        orderBy: { delayMinutes: "asc" },
      })
      .catch(() => []),
  ]);

  /**
   * שמות התבניות שהחוקים מצביעים עליהן בפועל, כדי שאפשר
   * יהיה לסמן באדום תבנית שכבר לא קיימת.
   *
   * **בלי זה `FOLLOWUP_2_TBD` נראה בדיוק כמו תבנית תקינה**,
   * וזה מה שקרה: חוק שהצביע על שם שלא קיים, ואיש לא ידע.
   */
  const known = new Set(templates.map((t) => t.name));

  return (
    <FollowupsScreen
      statuses={statuses.map((s) => ({
        name: s.name,
        color: s.color,
        category: s.category ?? null,
      }))}
      templates={templates.map((t) => ({
        name: t.name,
        label: t.displayName?.trim() || t.name,
        preview: (t.bodyText ?? "").slice(0, 120),
      }))}
      steps={rules.map((r) => ({
        id: r.id,
        status: r.triggerStatus,
        stepIndex: r.stepIndex,
        delayMinutes: r.delayMinutes,
        templateName: r.templateName ?? "",
        pool: r.templatePool ?? "",
        active: r.active,
        missing: Boolean(r.templateName) && !known.has(r.templateName as string),
      }))}
    />
  );
}
