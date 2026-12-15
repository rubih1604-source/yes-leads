import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import {
  CAPI_VERSION,
  LEAD_EVENT_SOURCE,
  STAGES,
  STAGE_ORDER,
  buildCapiEvent,
  capiConfig,
  sendCapiBatch,
  stageLabel,
} from "@/lib/capi";
import { sendCapiRow } from "@/lib/capi-queue";
import { displayPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  מה נשלח לפייסבוק, ומתי
 * ============================================================
 *
 *  המסך הזה עונה על שאלה אחת: האם ההחזרה באמת עובדת.
 *  לכן הוא לא מציג רק הצלחות - הוא מציג גם את מה שנכשל,
 *  את מה שממתין ואת מה שלא נשלח בכלל ולמה.
 */

const DAY = 24 * 60 * 60 * 1000;

export async function GET() {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const config = capiConfig();
  const since30 = new Date(Date.now() - 30 * DAY);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [rows, sent30, pending, failed, skipped, lastSent, monthRows] =
    await Promise.all([
      db.capiEvent
        .findMany({
          orderBy: { createdAt: "desc" },
          take: 60,
          include: {
            lead: { select: { firstName: true, lastName: true, phone: true } },
          },
        })
        .catch(() => []),

      db.capiEvent
        .count({ where: { state: "sent", createdAt: { gte: since30 } } })
        .catch(() => 0),

      db.capiEvent.count({ where: { state: "pending" } }).catch(() => 0),
      db.capiEvent.count({ where: { state: "failed" } }).catch(() => 0),
      db.capiEvent.count({ where: { state: "skipped" } }).catch(() => 0),

      db.capiEvent
        .findFirst({
          where: { state: "sent" },
          orderBy: { sentAt: "desc" },
          select: { sentAt: true },
        })
        .catch(() => null),

      /**
       * הפאנל של החודש נספר על מה שמטא **קיבלה**, ולא על
       * מה שניסינו לשלוח. אחרת המספר היה מבטיח לך למידה
       * שלא קרתה.
       */
      db.capiEvent
        .groupBy({
          by: ["eventName"],
          where: { state: "sent", test: false, createdAt: { gte: monthStart } },
          _count: { _all: true },
        })
        .catch(() => [] as Array<{ eventName: string; _count: { _all: number } }>),
    ]);

  const byEvent = new Map<string, number>();
  for (const row of monthRows) {
    byEvent.set(row.eventName, row._count._all);
  }

  return NextResponse.json({
    configured: config.configured,
    pixelId: config.pixelId,
    apiVersion: CAPI_VERSION,
    crmName: LEAD_EVENT_SOURCE,
    lastSentAt: lastSent?.sentAt ?? null,

    counts: { sent30, pending, failed, skipped },

    funnel: STAGE_ORDER.map((bucket) => ({
      bucket,
      event: STAGES[bucket].event,
      label: STAGES[bucket].label,
      count: byEvent.get(STAGES[bucket].event) ?? 0,
    })),

    events: rows.map((row) => ({
      id: row.id,
      at: row.createdAt,
      sentAt: row.sentAt,
      state: row.state,
      eventName: row.eventName,
      stageLabel: row.eventName === "-" ? null : stageLabel(row.eventName),
      status: row.status,
      reason: row.reason,
      error: row.error,
      attempts: row.attempts,
      test: row.test,
      name:
        [row.lead?.firstName, row.lead?.lastName].filter(Boolean).join(" ") ||
        "ללא שם",
      phone: row.lead?.phone ? displayPhone(row.lead.phone) : "",
    })),
  });
}

/**
 * ============================================================
 *  אירוע בדיקה
 * ============================================================
 *
 *  **זה מה שמאפשר לדעת שהחיבור חי לפני שמסתמכים עליו.**
 *  האירוע נשלח עם קוד בדיקה, ולכן הוא מופיע במנהל
 *  האירועים תחת "אירועי בדיקה" ולא נכנס ללמידה.
 *
 *  המזהה שנשלח הוא מזהה אמיתי של ליד אמיתי מפייסבוק,
 *  כי מטא דוחה מזהה מומצא - וזו בדיוק הנקודה: אם היא
 *  קיבלה אותו, החיבור עובד מקצה לקצה.
 */
export async function POST(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    id?: string;
  };

  if (body.action === "retry" && body.id) {
    await db.capiEvent
      .update({
        where: { id: body.id },
        data: { state: "pending", nextTryAt: null, error: null },
      })
      .catch(() => null);

    const ok = await sendCapiRow(body.id).catch(() => false);

    return NextResponse.json({
      ok,
      note: ok ? "נשלח" : "הניסיון נכשל שוב, הסיבה רשומה בשורה",
    });
  }

  if (body.action === "test") {
    const config = capiConfig();

    if (!config.configured) {
      return NextResponse.json({
        ok: false,
        note: "חסרים FB_PIXEL_ID או FB_CAPI_TOKEN ברנדר",
      });
    }

    /**
     * ליד אמיתי אחרון שיש לו מזהה של מטא. בלי אחד כזה
     * אין על מה לבדוק, וזו תשובה בפני עצמה.
     *
     * **הסינון נעשה בקוד ולא בשאילתה בכוונה.** סינון לפי
     * שדה בתוך JSON בפריזמה נכתב בכמה צורות שנראות נכונות
     * ומחזירות ריק בשקט - וריק כאן היה נראה בדיוק כמו
     * "אין לך לידים מפייסבוק", כלומר תשובה שגויה.
     */
    const recent = await db.lead
      .findMany({
        orderBy: { intakeAt: "desc" },
        take: 200,
        select: {
          id: true,
          phone: true,
          firstName: true,
          lastName: true,
          extra: true,
          intakeAt: true,
        },
      })
      .catch(() => []);

    const { leadIdFromExtra } = await import("@/lib/capi");

    const lead = recent.find((row) => leadIdFromExtra(row.extra)) ?? null;
    const fbLeadId = lead ? leadIdFromExtra(lead.extra) : null;

    if (!lead || !fbLeadId) {
      return NextResponse.json({
        ok: false,
        note: "אין במערכת אף ליד עם מזהה ליד של פייסבוק, ולכן אין על מה לבדוק",
      });
    }

    const at = new Date();

    const payload = await buildCapiEvent({
      eventName: STAGES.relevant.event,
      at,
      leadCreatedAt: lead.intakeAt,
      person: {
        fbLeadId,
        phone: lead.phone,
        firstName: lead.firstName,
        lastName: lead.lastName,
      },
    });

    const result = await sendCapiBatch([payload], {
      testEventCode: "TEST_YES_LEADS",
      config,
    });

    /**
     * **"נשלח" נקבע לפי מה שמטא קלטה, לא לפי קוד HTTP.**
     *
     * מטא מחזירה 200 גם כשהיא זרקה את האירוע, ולכן המספר
     * `events_received` הוא התנאי. זו אותה מלכודת שכבר
     * עלתה כאן ביוקר בשליחת הודעות, ולכן היא נכתבת כאן
     * במפורש ולא נסמכת על שם השדה.
     */
    const accepted = result.ok && result.received > 0;

    await db.capiEvent
      .create({
        data: {
          leadId: lead.id,
          fbLeadId,
          eventName: STAGES.relevant.event,
          bucket: "relevant",
          state: accepted ? "sent" : "failed",
          test: true,
          reason: "אירוע בדיקה ידני",
          attempts: 1,
          httpStatus: result.httpStatus,
          error: result.error,
          response: result.response,
          payload: payload as never,
          sentAt: accepted ? new Date() : null,
        },
      })
      .catch(() => null);

    return NextResponse.json({
      ok: accepted,
      note: accepted
        ? `מטא קלטה ${result.received} אירוע בדיקה. החיבור עובד.`
        : `מטא דחתה: ${result.error ?? "לא התקבלה תשובה"}`,
    });
  }

  return NextResponse.json({ ok: false, note: "פעולה לא מוכרת" });
}
