/**
 * ============================================================
 *  התור של ההחזרה לפייסבוק
 * ============================================================
 *
 *  **מה שזה פותר, ולמה זה לא `fetch` ישיר בתוך שינוי
 *  הסטטוס.**
 *
 *  שליחה ישירה בתוך שינוי הסטטוס נראית פשוטה יותר, והיא
 *  בדיוק הצורה שכבר כאבה כאן: שרת שלא עונה לשנייה אחת
 *  מוחק סגירה מהלמידה של מטא **לתמיד**, בלי שום סימן.
 *  לא נרשם כלום, אין מה לנסות שוב, ואין איך לגלות.
 *
 *  לכן כל אירוע נרשם קודם כשורה, ורק אחר כך נשלח. אם
 *  השליחה נכשלה - השורה נשארת, המנוע מנסה שוב, והמסך
 *  מראה את הכישלון עם הסיבה.
 *
 *  ============================================================
 *   למה המטען נבנה כאן ולא ברגע השליחה
 *  ============================================================
 *
 *  `event_time` הוא **מתי השלב השתנה**, לא מתי הצלחנו
 *  לשלוח. אירוע שנכשל ויצא שעה אחר כך חייב לשאת את הזמן
 *  המקורי, אחרת מטא לומדת שסגירה קורית שעה אחרי שהיא
 *  קרתה.
 */

import { db } from "./db";
import { getStatuses } from "./status-store";
import { isBadPhone } from "./phone-valid";
import { MAX_ATTEMPTS, retryDelayMinutes } from "./job-recovery";
import {
  buildCapiEvent,
  capiConfig,
  isPermanentCapiError,
  leadIdFromExtra,
  sendCapiBatch,
  shouldSend,
  stageOf,
  tooOld,
  type CapiEventBody,
} from "./capi";

export type QueueVerdict = {
  queued: boolean;
  /** תמיד מלא. גם כשלא נשלח, ובעיקר אז. */
  reason: string;
  eventName?: string;
};

/**
 * ============================================================
 *  רושם את השלב של הליד, אם יש מה לרשום
 * ============================================================
 *
 *  נקרא מתוך `applyStatusChange`, ולכן עובד מכל מקום שבו
 *  סטטוס משתנה: כרטיס הליד, הבוט, המנוע וקליטה חיצונית.
 *  **נקודת כניסה אחת, בדיוק כמו הוובוק היוצא וההעברה
 *  לקונה** - שלוש דרכים לשנות סטטוס היו שלוש הזדמנויות
 *  לשכוח אחת מהן.
 */
export async function queueCapiEvent(leadId: string): Promise<QueueVerdict> {
  const config = capiConfig();

  /**
   * לא מוגדר = לא נרשמת שורה בכלל.
   *
   * שורות "לא מוגדר" על כל ליד היו מציפות את המסך ברעש
   * שעונה על שאלה שהבאנר בראש המסך כבר עונה עליה.
   */
  if (!config.configured) {
    return { queued: false, reason: "החיבור לפייסבוק לא מוגדר" };
  }

  const lead = await db.lead
    .findUnique({
      where: { id: leadId },
      select: {
        id: true,
        status: true,
        phone: true,
        firstName: true,
        lastName: true,
        extra: true,
        createdAt: true,
        intakeAt: true,
      },
    })
    .catch(() => null);

  if (!lead) return { queued: false, reason: "הליד לא נמצא" };

  const fbLeadId = leadIdFromExtra(lead.extra);

  /**
   * ליד שלא הגיע מפייסבוק - אתר, ליד מנגר, הוספה ידנית -
   * אין לו מזהה אצלה, ואין למי לשייך את האירוע.
   *
   * **נרשמת שורה אחת בלבד לכל ליד כזה**, לא אחת לכל שינוי
   * סטטוס: השאלה "למה הליד הזה לא נשלח" נשאלת פעם אחת,
   * והתשובה לא משתנה.
   */
  if (!fbLeadId) {
    const already = await db.capiEvent
      .findFirst({ where: { leadId, state: "skipped" }, select: { id: true } })
      .catch(() => null);

    if (!already) {
      await db.capiEvent
        .create({
          data: {
            leadId,
            eventName: "-",
            status: lead.status,
            state: "skipped",
            reason: "הליד לא הגיע מפייסבוק, אין לו מזהה ליד של מטא",
          },
        })
        .catch(() => null);
    }

    return { queued: false, reason: "אין מזהה ליד של פייסבוק" };
  }

  const statuses = await getStatuses().catch(() => undefined);
  const stage = stageOf(
    { status: lead.status, badPhone: isBadPhone(lead.phone) },
    statuses
  );

  /**
   * השלב האחרון שמטא **קיבלה בפועל**, ולא האחרון שניסינו.
   * אירוע שנכשל ולא הגיע אליה חייב להישלח שוב כשהשלב
   * נשאר אותו שלב - אחרת כישלון אחד מוחק את השלב לתמיד.
   */
  const last = await db.capiEvent
    .findFirst({
      where: { leadId, state: "sent", test: false },
      orderBy: { createdAt: "desc" },
      select: { eventName: true },
    })
    .catch(() => null);

  const verdict = shouldSend(stage.event, last?.eventName ?? null);

  if (!verdict.send) {
    return { queued: false, reason: verdict.reason, eventName: stage.event };
  }

  /**
   * שורה ממתינה שכבר נושאת את אותו שלב - לא נוצרת שנייה.
   * שתי לחיצות רצופות על אותו סטטוס היו שולחות שני
   * אירועים זהים למטא.
   */
  const pending = await db.capiEvent
    .findFirst({
      where: { leadId, state: "pending", eventName: stage.event },
      select: { id: true },
    })
    .catch(() => null);

  if (pending) {
    return {
      queued: false,
      reason: "כבר ממתין בתור אירוע זהה",
      eventName: stage.event,
    };
  }

  const at = new Date();

  const payload = await buildCapiEvent({
    eventName: stage.event,
    at,
    leadCreatedAt: lead.intakeAt ?? lead.createdAt,
    person: {
      fbLeadId,
      phone: lead.phone,
      email: emailOf(lead.extra),
      firstName: lead.firstName,
      lastName: lead.lastName,
    },
  });

  await db.capiEvent
    .create({
      data: {
        leadId,
        fbLeadId,
        eventName: stage.event,
        bucket: stage.bucket,
        status: lead.status,
        state: "pending",
        reason: verdict.reason,
        payload: payload as never,
      },
    })
    .catch(() => null);

  return { queued: true, reason: verdict.reason, eventName: stage.event };
}

/** המייל מתוך השדות הנוספים, בכל אחד מהשמות שנפגשו */
function emailOf(extra: unknown): string | null {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;
  const fields = extra as Record<string, unknown>;

  for (const key of ["email", "מייל", "אימייל", "דוא\"ל", "e-mail"]) {
    const value = fields[key];
    if (typeof value === "string" && value.includes("@")) return value.trim();
  }

  return null;
}

/* ============================================================
 *  השליחה בפועל
 * ========================================================= */

export async function sendCapiRow(id: string): Promise<boolean> {
  const row = await db.capiEvent.findUnique({ where: { id } }).catch(() => null);
  if (!row || row.state !== "pending") return false;

  const payload = row.payload as unknown as CapiEventBody | null;

  if (!payload || typeof payload.event_name !== "string") {
    await fail(row.id, row.attempts, "המטען חסר או פגום", 0, "");
    return false;
  }

  /**
   * אירוע שהתיישן מעבר לחלון של מטא לא נשלח בכלל.
   *
   * שליחה שלו הייתה חוזרת כשגיאה כללית שקשה לפענח, אחרי
   * ארבעה ניסיונות. עדיף להגיד את הסיבה האמיתית מיד.
   */
  if (tooOld(row.createdAt)) {
    await db.capiEvent
      .update({
        where: { id: row.id },
        data: {
          state: "failed",
          error: "האירוע ישן מ-7 ימים, ומטא לא מקבלת אירוע כזה",
          nextTryAt: null,
        },
      })
      .catch(() => null);
    return false;
  }

  const attempts = row.attempts + 1;

  const result = await sendCapiBatch([payload]).catch(() => null);

  if (result?.ok) {
    await db.capiEvent
      .update({
        where: { id: row.id },
        data: {
          state: "sent",
          attempts,
          sentAt: new Date(),
          httpStatus: result.httpStatus,
          error: null,
          response: result.response,
          nextTryAt: null,
        },
      })
      .catch(() => null);

    return true;
  }

  await fail(
    row.id,
    attempts,
    result?.error ?? "לא התקבלה תשובה ממטא",
    result?.httpStatus ?? 0,
    result?.response ?? ""
  );

  return false;
}

async function fail(
  id: string,
  attempts: number,
  error: string,
  httpStatus: number,
  response: string
) {
  const permanent = isPermanentCapiError(error, httpStatus);
  const delay = permanent ? null : retryDelayMinutes(attempts);

  await db.capiEvent
    .update({
      where: { id },
      data: {
        state: delay === null ? "failed" : "pending",
        attempts,
        httpStatus,
        error: error.slice(0, 300),
        response: response.slice(0, 400),
        nextTryAt: delay === null ? null : new Date(Date.now() + delay * 60_000),
      },
    })
    .catch(() => null);

  /**
   * כישלון סופי יוצר התראה. סגירה שלא הגיעה למטא היא
   * כסף: הקמפיין ימשיך לחפש את האנשים הלא נכונים.
   */
  if (delay === null) {
    await db.alert
      .create({
        data: {
          title: "אירוע לפייסבוק נכשל סופית",
          body: `אחרי ${attempts} ניסיונות · ${error.slice(0, 160)}`,
        },
      })
      .catch(() => null);
  }
}

/**
 * כל מה שממתין לשליחה ברגע זה. נקרא מהמנוע, כל דקה.
 */
export async function runCapiEvents(limit = 25): Promise<number> {
  if (!capiConfig().configured) return 0;

  const due = await db.capiEvent
    .findMany({
      where: {
        state: "pending",
        OR: [{ nextTryAt: null }, { nextTryAt: { lte: new Date() } }],
      },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    })
    .catch(() => []);

  let sent = 0;
  for (const row of due) {
    const ok = await sendCapiRow(row.id).catch(() => false);
    if (ok) sent++;
  }

  return sent;
}

/* ============================================================
 *  השלב הראשון, בלי לגעת בקליטה
 * ========================================================= */

/**
 * ============================================================
 *  למה ההשלמה רצה מהמנוע ולא מתוך קליטת הליד
 * ============================================================
 *
 *  השלב `Lead` צריך להישלח על כל ליד שנכנס מפייסבוק, גם
 *  אם הסטטוס שלו עוד לא השתנה אף פעם.
 *
 *  הדרך המתבקשת הייתה להוסיף שורה לקליטת הליד. **זו
 *  בדיוק הנקודה שכבר עלתה כאן ביוקר** - לידים שלא הופיעו
 *  בכלל - ולכן היא לא נוגעים בה. דקה של פיגור לא משנה
 *  למטא כלום.
 *
 *  רק לידים מהשבוע האחרון: אירוע ישן יותר נדחה בלאו הכי.
 */
export async function backfillFirstStage(limit = 40): Promise<number> {
  if (!capiConfig().configured) return 0;

  const since = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);

  const candidates = await db.lead
    .findMany({
      /**
       * **בלי סינון לפי מקור הליד, בכוונה.** ליד מפייסבוק
       * יכול להגיע גם דרך ליד מנגר, ואז `origin` שלו אינו
       * "facebook" אבל מזהה הליד של מטא כן נמצא אצלו.
       * סינון לפי המקור היה מפספס בדיוק אותם.
       *
       * ליד בלי מזהה מקבל שורת "לא נשלח" אחת עם הסיבה,
       * ולא נבדק שוב.
       */
      where: {
        intakeAt: { gte: since },
        capiEvents: { none: {} },
      },
      orderBy: { intakeAt: "asc" },
      take: limit,
      select: { id: true },
    })
    .catch(() => []);

  let queued = 0;
  for (const lead of candidates) {
    const verdict = await queueCapiEvent(lead.id).catch(() => null);
    if (verdict?.queued) queued++;
  }

  return queued;
}
