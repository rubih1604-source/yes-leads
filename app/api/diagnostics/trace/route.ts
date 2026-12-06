import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import { normalizePhone, displayPhone, phoneDigits } from "@/lib/phone";
import { explainVisibility } from "@/lib/channel";

export const dynamic = "force-dynamic";

/**
 * עוקב אחרי ליד בודד לאורך כל המסלול.
 *
 * שאלה נפוצה: "בליד מנגר נכנסו 3, אצלנו 2 - איפה השלישי?"
 * כאן רואים לכל אדם: האם בכלל הגיעה בקשה, מה היה בה, האם
 * נוצר ליד או שהוא עודכן כי כבר היה קיים, ומה קרה מאז.
 *
 * חיפוש לפי טלפון או לפי שם.
 */
export async function GET(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();

  if (!q) {
    return NextResponse.json(
      { error: "צריך טלפון או שם לחיפוש" },
      { status: 400 }
    );
  }

  const digits = phoneDigits(q);
  const phone = digits.length >= 7 ? normalizePhone(q) : null;

  // ---- מה הגיע מליד מנגר ----
  const logs = await db.webhookLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 400,
  });

  const matching = logs.filter((log) => {
    /**
     * השדה במסד נקרא rawPayload.
     *
     * כאן היה כתוב log.payload - שדה שלא קיים - ולכן
     * המעקב תמיד החזיר "לא נמצאה אף בקשה", גם כשהליד
     * היה ביומן. אותו באג בדיוק תוקן ב"יומן קליטה"
     * ולא תוקן כאן, כי החיפוש נכתב פעמיים.
     */
    const raw = JSON.stringify(log.rawPayload ?? {});
    if (digits.length >= 4 && raw.replace(/\D/g, "").includes(digits)) {
      return true;
    }
    return raw.includes(q);
  });

  // ---- האם קיים ליד ----
  const lead = phone
    ? await db.lead.findFirst({
        /**
         * באבחון מעדיפים את הליד **שלך** ונופלים לשל
         * המכירה רק אם אין. אחרת חיפוש של מספר שקיים
         * בשני הערוצים היה מחזיר תשובה אקראית.
         */
        where: { phone },
        orderBy: { channel: "asc" },
        include: {
          events: { orderBy: { createdAt: "desc" }, take: 20 },
          /**
           * ============================================================
           *  גם המשימות, וגם אלה שבוטלו
           * ============================================================
           *
           *  **זה מה שהיה חסר כדי לענות על "למה לא נשלח".**
           *
           *  הסיבה תמיד הייתה כתובה בשורת המשימה, בשדה
           *  `lastError` - "הלקוח ענה", "ליד ברשימת
           *  אי-פנייה", "ליד מכירה". אבל אף מסך לא הציג
           *  אותה, ולכן מבחוץ זה נראה כאילו שום דבר לא
           *  קרה.
           */
          jobs: {
            orderBy: { runAt: "desc" },
            take: 12,
          },
          entries: {
            orderBy: { at: "desc" },
            take: 10,
            include: { channelRef: { select: { name: true } } },
          },
        },
      })
    : await db.lead.findFirst({
        where: {
          OR: [
            { firstName: { contains: q } },
            { lastName: { contains: q } },
          ],
        },
        include: {
          events: { orderBy: { createdAt: "desc" }, take: 20 },
          /**
           * ============================================================
           *  גם המשימות, וגם אלה שבוטלו
           * ============================================================
           *
           *  **זה מה שהיה חסר כדי לענות על "למה לא נשלח".**
           *
           *  הסיבה תמיד הייתה כתובה בשורת המשימה, בשדה
           *  `lastError` - "הלקוח ענה", "ליד ברשימת
           *  אי-פנייה", "ליד מכירה". אבל אף מסך לא הציג
           *  אותה, ולכן מבחוץ זה נראה כאילו שום דבר לא
           *  קרה.
           */
          jobs: {
            orderBy: { runAt: "desc" },
            take: 12,
          },
          entries: {
            orderBy: { at: "desc" },
            take: 10,
            include: { channelRef: { select: { name: true } } },
          },
        },
      });

  return NextResponse.json({
    ok: true,
    query: q,
    arrivals: matching.map((log) => ({
      at: log.createdAt.toISOString(),
      processed: log.processed,
      error: log.error,
      payload: log.rawPayload,
    })),
    lead: lead
      ? {
          id: lead.id,
          name: `${lead.firstName ?? ""} ${lead.lastName ?? ""}`.trim(),
          phone: displayPhone(lead.phone),
          status: lead.status,
          origin: lead.origin,
          intakeAt: lead.intakeAt.toISOString(),
          createdAt: lead.createdAt.toISOString(),
          entries: lead.entries.map((e) => ({
            campaign: e.campaign,
            isSale: e.isSale,
            ערוץ: e.channelRef?.name ?? null,
            at: e.at.toISOString(),
          })),
          /**
           * ההודעות שהיו אמורות לצאת, ומה קרה להן בפועל.
           */
          משימות: lead.jobs.map((j) => ({
            פעולה:
              j.action === "send_template"
                ? `שליחת ${j.templateName ?? "תבנית"}`
                : j.action === "set_status"
                  ? `מעבר ל"${j.targetStatus}"`
                  : j.action,
            מצב:
              j.state === "done"
                ? "בוצע"
                : j.state === "pending"
                  ? "ממתין"
                  : j.state === "cancelled"
                    ? "בוטל"
                    : j.state === "running"
                      ? "רץ עכשיו"
                      : "נכשל",
            מתוזמן_ל: j.runAt.toISOString(),
            תוזמן_ב: (j.scheduledAt ?? j.createdAt).toISOString(),
            רץ_ב: j.ranAt?.toISOString() ?? null,
            ...(j.lastError ? { הסיבה: j.lastError } : {}),
          })),

          events: lead.events.map((e) => {
            /**
             * המסקנה של מנוע החוקים, אם יש.
             *
             * בלי זה הטיימליין היה אומר "הסטטוס השתנה"
             * ולא "ולכן לא נשלח כלום, כי X" - וזו בדיוק
             * השאלה שבגללה פותחים את המסך הזה.
             */
            const payload =
              e.payload && typeof e.payload === "object" && !Array.isArray(e.payload)
                ? (e.payload as Record<string, unknown>)
                : null;

            const conclusion =
              typeof payload?.conclusion === "string" ? payload.conclusion : null;

            const decisions = Array.isArray(payload?.decisions)
              ? (payload.decisions as unknown[]).map(String)
              : [];

            return {
              type: e.type,
              from: e.fromStatus,
              to: e.toStatus,
              at: e.createdAt.toISOString(),
              ...(conclusion ? { מסקנה: conclusion } : {}),
              ...(decisions.length > 0 ? { פירוט: decisions } : {}),
            };
          }),
        }
      : null,
    /**
     * התשובה לשאלה שבגללה נכנסת לכאן.
     *
     * הכלל עצמו חי ב-channel.ts ליד MY_LEADS_WHERE, ולא
     * משוכפל כאן - אחרת ההסבר היה יכול להגיד דבר אחד
     * בזמן שהרשימה עושה אחר.
     */
    ברשימה_שלך: lead
      ? explainVisibility({
          origin: lead.origin,
          entries: lead.entries.map((e) => ({
            isSale: e.isSale,
            campaign: e.campaign,
            channelName: e.channelRef?.name ?? null,
          })),
        })
      : null,

    summary: lead
      ? matching.length > 1
        ? `הגיעו ${matching.length} בקשות לאותו מספר. הראשונה יצרה את הליד, השאר עדכנו אותו - לכן הוא נספר פעם אחת ברשימה.`
        : "הליד קיים במערכת."
      : matching.length > 0
      ? "הגיעה בקשה אבל לא נוצר ליד. בדוק את השדה error בבקשה."
      : "לא הגיעה שום בקשה עם הפרטים האלה. הבעיה בצד של ליד מנגר.",
  });
}
