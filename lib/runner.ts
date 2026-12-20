/**
 * ============================================================
 *  מריץ המשימות
 * ============================================================
 *
 *  רץ כל כמה דקות, לוקח את המשימות שהגיע זמנן ומבצע אותן.
 *  בנוי כך שגם אם ירוץ פעמיים במקביל - לא יישלחו הודעות כפולות.
 */

import { db } from "./db";
import { sendTemplate, shouldRetrySend } from "./texter";
import { judgeSend } from "./send-result";
import { syncTemplatesIfStale } from "./template-sync";
import { fillChannels } from "./channel-fill";
import { seedLostStatus } from "./status-seed";
import { repairSupplierField } from "./supplier-repair";
import { warnIfStuck } from "./sale-hold";
import { ensureLeadIndex } from "./lead-index";
import { findGap, importMissing, GAP_CHECK_EVERY_MINUTES } from "./facebook-gap";
/**
 * ============================================================
 *  למה הייבוא הזה דינמי
 * ============================================================
 *
 *  **זה היה מעגל, והוא הפיל את הבוט על כל הודעה.**
 *
 *  rules טוען את runner בזמן ריצה (כדי להריץ מיד משימה
 *  עם עיכוב 0), ו-runner ייבא את rules בראש הקובץ. בבנייה
 *  של Next שני הקבצים נדחסים לאותו חבילה, ואז אחד מהם
 *  מנסה להשתמש בשני לפני שהוא אותחל:
 *
 *    ReferenceError: Cannot access '_' before initialization
 *
 *  השגיאה הזו נזרקה בכל הודעה נכנסת, והבוט לא הספיק
 *  לעשות כלום - בזמן שהאבחון הראה שכל התנאים מתקיימים.
 *
 *  ייבוא דינמי כאן מנתק את הקשר בזמן האתחול. אין יותר
 *  תלות מעגלית בין השניים.
 */
async function applyStatusChange(
  ...args: Parameters<typeof import("./rules")["applyStatusChange"]>
) {
  const { applyStatusChange: run } = await import("./rules");
  return run(...args);
}
import { displayPhone } from "./phone";
import { sendEmail } from "./email";
import { sendPush } from "./push";
import { KIND_LEADS } from "./inbound-context";
import { decideReply, alertTitleFor } from "./reply-intent";
import { runCampaignChecks } from "./campaign-monitor";
import { isExistingCustomer, supplierAnswer } from "./existing-customer";
import { getSettings } from "./settings";
import { leadsForSlot, markSent, type Slot } from "./callback-list";
import { israelParts, shiftToWorkingHours } from "./working-hours";
import { runDeliveries } from "./delivery";
import { backfillFirstStage, runCapiEvents } from "./capi-queue";
import { syncAdSpendDaily } from "./ad-spend";
import {
  buildLookup,
  identifiersOf,
  planEntries,
} from "./campaign-match";

export type RunSummary = {
  picked: number;
  taskReminders: number;
  sent: number;
  notified: number;
  statusChanged: number;
  failed: number;
  skipped: number;
  details: string[];
};

async function runOne(jobId: string, summary: RunSummary) {
  // תופסים את המשימה: רק מי שמצליח לשנות מ-pending ל-running מבצע אותה.
  // זה מה שמונע ביצוע כפול אם המריץ רץ פעמיים במקביל.
  const claimed = await db.scheduledJob.updateMany({
    where: { id: jobId, state: "pending" },
    /**
     * זמן ההתחלה נרשם יחד עם התפיסה.
     *
     * בלעדיו, שחזור משימות תקועות לא יכול להבדיל בין
     * משימה שרצה חמש דקות לבין משימה שתוזמנה לפני שש
     * שעות והתחילה ברגע זה.
     */
    data: { state: "running", startedAt: new Date() },
  });
  if (claimed.count === 0) return;

  const job = await db.scheduledJob.findUnique({
    where: { id: jobId },
    include: { lead: true },
  });
  if (!job || !job.lead) return;

  const lead = job.lead;

  /**
   * מעקה אחרון: גם אם משימה נוצרה איכשהו לליד מכירה -
   * היא לא תצא. הלקוחות של הקונה לא מקבלים מאיתנו הודעות.
   */
  if (job.lead?.origin === "sale") {
    await db.scheduledJob.update({
      where: { id: job.id },
      data: { state: "cancelled", lastError: "ליד מכירה - אין אוטומציה" },
    });
    summary.skipped++;
    return;
  }

  async function finish(state: string, error?: string) {
    await db.scheduledJob.update({
      where: { id: jobId },
      data: {
        state,
        lastError: error ?? null,
        attempts: { increment: 1 },
        /**
         * מתי המשימה באמת רצה. ההפרש מול runAt הוא
         * האיחור - וזה המספר שהיה חסר כדי לענות על
         * "הגדרתי דקה וזה הגיע אחרי שבע".
         */
        ranAt: new Date(),
      },
    });
  }

  // מעקה: אם הלקוח ביקש להסיר אותו - לא עושים כלום
  if (lead.doNotContact) {
    summary.skipped++;
    summary.details.push(`${lead.phone}: ברשימת אי-פנייה, דולג`);
    await finish("cancelled", "ליד ברשימת אי-פנייה");
    return;
  }

  /**
   * ============================================================
   *  קוראים את השיחה לפני ששולחים
   * ============================================================
   *
   *  **מה היה כאן קודם.** כל תגובה של הלקוח ביטלה את
   *  המשימה, וזהו. "תדבר איתי מחר" ו"לא מעוניין" קיבלו
   *  בדיוק אותו טיפול - שתיקה. אחד מהם היה עסקה.
   *
   *  עכשיו קוראים מה הוא כתב ומנווטים: מעבירים סטטוס,
   *  פותחים תזכורת למועד שביקש, או מתריעים לך להתקשר.
   *  רק כשאין שום דבר חדש - התבנית יוצאת כמתוכנן.
   *
   *  זו לא שכבה נוספת מעל הביטול; זו **ההחלטה עצמה**,
   *  במקום שבו היא תמיד הייתה.
   */
  const replied = await db.message.findFirst({
    where: {
      leadId: lead.id,
      direction: "in",
      /**
       * **מתי תוזמנה המשימה, ולא מתי נוצרה השורה.**
       *
       * השורה נוצרת פעם אחת לכל (ליד, חוק, שלב) ומאז רק
       * מתעדכנת, ולכן `createdAt` שלה יכול להיות מלפני
       * חודש. כששאלנו לפיו, הודעה ישנה של הלקוח ביטלה
       * הודעה חדשה - והליד נראה תקין לגמרי.
       */
      createdAt: { gte: job.scheduledAt ?? job.createdAt },
    },
    orderBy: { createdAt: "desc" },
    select: { bodyText: true },
  });

  if (replied) {
    const decision = decideReply({
      text: replied.bodyText,
      now: new Date(),
    });

    /**
     * ההעברה עוברת דרך applyStatusChange ולא דרך עדכון
     * ישיר: שם נמצאים התיעוד, ביטול המשימות הישנות
     * ותזמון החוקים של הסטטוס החדש. עדכון ישיר היה
     * משאיר את הליד בלי כל אלה.
     */
    if (decision.action === "set_status" && decision.status) {
      await applyStatusChange({
        leadId: lead.id,
        toStatus: decision.status,
        actor: "bot",
        note: decision.reason,
      }).catch(() => null);

      /** חסימה היא החלטה נפרדת מהסטטוס, והיא מגיעה מההכרעה */
      if (decision.blacklist) {
        await db.lead
          .update({ where: { id: lead.id }, data: { doNotContact: true } })
          .catch(() => null);
      }

      summary.skipped++;
      summary.details.push(
        `${lead.phone}: ${decision.reason} · הועבר ל"${decision.status}"`
      );
      await finish("cancelled", decision.reason);
      return;
    }

    if (decision.action === "remind" && decision.remindAt) {
      /**
       * התזכורת נשמרת כמשימת התראה של הליד, באותו מנוע
       * שמריץ את כל השאר. אין תור שני ואין שעון נפרד.
       */
      await db.scheduledJob
        .create({
          data: {
            leadId: lead.id,
            action: "notify",
            runAt: shiftToWorkingHours(decision.remindAt),
            note: decision.reason,
          },
        })
        .catch(() => null);

      await db.leadEvent
        .create({
          data: {
            leadId: lead.id,
            type: "reply_routed",
            actor: "bot",
            payload: {
              intent: decision.intent,
              remindAt: decision.remindAt.toISOString(),
              reason: decision.reason,
            },
          },
        })
        .catch(() => null);

      summary.skipped++;
      summary.details.push(`${lead.phone}: ${decision.reason}`);
      await finish("cancelled", decision.reason);
      return;
    }

    /* עניין מפורש או תגובה שלא זוהתה - אתה מטפל, לא הבוט */
    await db.alert
      .create({
        data: {
          leadId: lead.id,
          title: alertTitleFor(decision),
          body: `${lead.firstName ?? ""} ${displayPhone(lead.phone)} · ${decision.reason}`.trim(),
        },
      })
      .catch(() => null);

    summary.skipped++;
    summary.details.push(`${lead.phone}: ${decision.reason}`);
    await finish("cancelled", decision.reason);
    return;
  }

  try {
    if (job.action === "send_template" && job.templateName) {
      const template = await db.template.findUnique({
        where: { name: job.templateName },
      });

      // תבנית שלא קיימת אצלנו - לא שולחים ומסמנים
      if (!template) {
        summary.failed++;
        summary.details.push(
          `${lead.phone}: התבנית ${job.templateName} לא נמצאה`
        );
        await finish("failed", `התבנית ${job.templateName} לא קיימת`);
        return;
      }

      const firstName = (lead.firstName || "").trim().split(/\s+/)[0] || "";
      const readTemplateText = Boolean(template.bodyText);
      const sendName =
        firstName !== "" && (!readTemplateText || template.variables > 0);

      let result = await sendTemplate({
        templateName: job.templateName,
        to: lead.phone,
        body: sendName ? [firstName] : undefined,
      });

      /**
       * ניסיון שני רק כששגיאת טקסטר מוכיחה שההודעה לא יצאה.
       *
       * פסק זמן (504) לא מוכיח את זה: ההודעה יכולה הייתה
       * להישלח בפועל, ושליחה חוזרת הייתה מגיעה ללקוח
       * פעמיים.
       */
      if (!result.ok && shouldRetrySend(result.status)) {
        const retry = await sendTemplate({
          templateName: job.templateName,
          to: lead.phone,
          body: sendName ? undefined : firstName ? [firstName] : undefined,
        });
        if (retry.ok) result = retry;
      }

      const data = (result.data ?? {}) as { text?: string; messageId?: string };

      /**
       * **ההכרעה אינה קוד ה-HTTP.** 200 מטקסטר אומר
       * "קיבלתי את הבקשה", לא "הלקוח קיבל". הגוף מחזיק
       * success, וקודם הוא לא נקרא בכלל.
       */
      const verdict = judgeSend(result);
      const accepted = verdict.state === "accepted";

      await db.message.create({
        data: {
          leadId: lead.id,
          direction: "out",
          /**
           * דיוור מרשימת הלידים ודיוור מבצע מגיעים לכאן
           * כמשימה מתוזמנת רגילה, והטקסט שלהם הוא התבנית
           * עצמה. בלי הסימון הזה הם לא נספרו כדיוור, ומי
           * שענה להם לא הופיע במסך ההתעניינות.
           */
          broadcast: (job.note ?? "").startsWith("דיוור"),

          /**
           * **דיוור ללידים שלך, לא לדאטה.**
           *
           * האנשים האלה כבר מוכרים לך - יש להם סטטוס,
           * היסטוריה, וחלקם קיבלו הצעת מחיר. שאלת הסינון
           * לא נשאלת כאן, והסימון הזה הוא מה שמונע את זה.
           */
          broadcastKind: (job.note ?? "").startsWith("דיוור")
            ? KIND_LEADS
            : null,
          templateName: job.templateName,
          bodyText: data.text ?? template.bodyText ?? null,
          texterMessageId: data.messageId ?? null,
          status: verdict.state,
          error: verdict.reason,
        },
      });

      await db.leadEvent.create({
        data: {
          leadId: lead.id,
          type: accepted ? "message_sent" : "message_failed",
          actor: "system",
          payload: { templateName: job.templateName, automatic: true },
        },
      });

      if (accepted) {
        summary.sent++;
        summary.details.push(`${lead.phone}: יצאה ${job.templateName}`);
        await finish("done");
      } else {
        summary.failed++;
        summary.details.push(
          `${lead.phone}: שליחת ${job.templateName} נכשלה`
        );
        await db.alert.create({
          data: {
            leadId: lead.id,
            title: "שליחה אוטומטית נכשלה",
            body: `${lead.firstName ?? displayPhone(lead.phone)} · ${job.templateName} · ${verdict.reason ?? "שגיאה"}`,
          },
        });
        await finish("failed", verdict.reason ?? "שליחה נכשלה");
      }
      return;
    }

    if (job.action === "notify") {
      /**
       * ============================================================
       *  ההתראה אומרת מה לעשות, לא מה קרה
       * ============================================================
       *
       *  "נסה להשיג את הלקוח שוב" היה אותו משפט לכל
       *  סטטוס, ולכן לא עזר להחליט למי להתקשר קודם.
       *  הכותרת מגיעה עכשיו ממי שיצר את המשימה -
       *  "להתקשר שוב · ניסיון 2", "קיבל הצעת מחיר היום",
       *  או "ביקש שתחזור אליו" - כך שהרשימה עצמה מדרגת
       *  לך את היום.
       *
       *  תזכורת שנולדה מתגובה של לקוח נושאת את הסיבה על
       *  המשימה עצמה, כי אין מאחוריה חוק.
       */
      const rule = job.ruleId
        ? await db.rule
            .findUnique({
              where: { id: job.ruleId },
              select: { note: true },
            })
            .catch(() => null)
        : null;

      const who = `${lead.firstName ?? ""} ${displayPhone(lead.phone)}`.trim();

      await db.alert.create({
        data: {
          leadId: lead.id,
          title:
            rule?.note?.trim() ||
            job.note?.trim() ||
            "נסה להשיג את הלקוח שוב",
          body: `${who} · בסטטוס "${lead.status}" ואין תגובה`,
        },
      });
      await db.leadEvent.create({
        data: {
          leadId: lead.id,
          type: "alert_created",
          actor: "system",
        },
      });
      summary.notified++;
      summary.details.push(`${lead.phone}: נוצרה התראה`);
      await finish("done");
      return;
    }

    if (job.action === "set_status" && job.targetStatus) {
      await applyStatusChange({
        leadId: lead.id,
        toStatus: job.targetStatus,
        actor: "system",
        note: "שונה אוטומטית על ידי מנוע החוקים",
      });
      await db.alert.create({
        data: {
          leadId: lead.id,
          title: "סטטוס שונה אוטומטית",
          body: `${lead.firstName ?? displayPhone(lead.phone)} הועבר ל"${job.targetStatus}"`,
        },
      });
      summary.statusChanged++;
      summary.details.push(`${lead.phone}: סטטוס -> ${job.targetStatus}`);
      // applyStatusChange כבר ביטל את המשימות, כולל זו
      await db.scheduledJob
        .update({ where: { id: jobId }, data: { state: "done" } })
        .catch(() => null);
      return;
    }

    summary.failed++;
    await finish("failed", `פעולה לא מוכרת: ${job.action}`);
  } catch (err) {
    summary.failed++;
    const message = err instanceof Error ? err.message : String(err);
    summary.details.push(`${lead.phone}: שגיאה - ${message}`);
    await finish("failed", message);
  }
}

/** מריץ את כל המשימות שהגיע זמנן */
/**
 * ============================================================
 *  הרצה אחת בכל רגע נתון
 * ============================================================
 *
 *  **מה זה מונע.**
 *
 *  שינוי סטטוס עם עיכוב 0 מריץ את המנוע מיד. משימה שהמנוע
 *  מריץ יכולה בעצמה לשנות סטטוס, שיתזמן משימה מיידית
 *  נוספת, שתריץ את המנוע שוב - ומכאן לולאה אינסופית
 *  שתשלח ללקוח הודעות בלולאה.
 *
 *  השומר הזה אומר: אם המנוע כבר רץ, הקריאה הנוספת חוזרת
 *  ריקה. המשימות נשארות ממתינות והסבב הנוכחי או הטיימר
 *  יטפלו בהן. אף משימה לא אובדת - היא רק לא רצה פעמיים
 *  במקביל.
 */
/**
 * ============================================================
 *  נעילת המנוע - ולמה היא מחזיקה גם זמן
 * ============================================================
 *
 *  **הכשל שזה סוגר.** הנעילה הייתה `boolean` בלבד, והיא
 *  יורדת ב-`finally`. אם סבב נתקע על קריאת רשת שלא
 *  נגמרת, ה-`finally` לא מגיע לעולם - והנעילה נשארת
 *  דלוקה **לנצח**. מאותו רגע כל סבב חדש ראה "כבר רץ"
 *  ודילג, ושום אוטומציה במערכת לא יצאה יותר.
 *
 *  בלי שום שגיאה. המערכת נראתה תקינה לגמרי; היא פשוט
 *  הפסיקה לעשות דברים.
 *
 *  עכשיו הנעילה מחזיקה גם **מתי** היא נלקחה. סבב שמחזיק
 *  אותה יותר מהתקרה נחשב מת, והסבב הבא לוקח אותה ממנו
 *  וממשיך. תקרת הזמן על כל קריאה החוצה אמורה למנוע את
 *  המצב הזה מראש - וזו הרשת השנייה, כי שקט זה הדבר
 *  היקר ביותר שיכול לקרות כאן.
 */
let engineRunning = false;
let engineStartedAt = 0;

/** סבב שמחזיק את הנעילה יותר מזה נחשב מת */
export const ENGINE_STUCK_MINUTES = 5;

/**
 * ============================================================
 *  ליד שקיים בפייסבוק ולא אצלנו - נתפס לבד
 * ============================================================
 *
 *  **למה זה רץ מהמנוע ולא מחכה לך.** כל שאר ההגנות
 *  מניחות שההתראה מפייסבוק הגיעה. אם מטא לא שלחה אותה,
 *  או שהשרת היה למטה באותו רגע, אין שום סימן שליד קיים -
 *  והוא מתגלה רק בהשוואה ידנית, ימים אחרי, אחרי שהכסף
 *  כבר אבד.
 *
 *  **ומייבא, לא רק מתריע.** ליד חסר הוא כסף על הרצפה;
 *  אין שום סיבה לחכות ללחיצה. ההכנסה עוברת דרך מסלול
 *  הקליטה הרגיל, ולכן הוא מקבל את כל מה שליד רגיל מקבל.
 */
async function checkFacebookGap(): Promise<void> {
  const settings = await db.settings.findFirst({
    select: { gapCheckedAt: true },
  });

  if (settings?.gapCheckedAt) {
    const minutes = (Date.now() - settings.gapCheckedAt.getTime()) / 60000;
    if (minutes < GAP_CHECK_EVERY_MINUTES) return;
  }

  await db.settings.updateMany({ data: { gapCheckedAt: new Date() } });

  const gap = await findGap(3);

  if (gap.missing.length === 0) return;

  const result = await importMissing(gap.missing);

  await db.alert
    .create({
      data: {
        title: `${gap.missing.length} לידים חסרו מפייסבוק`,
        body:
          `הושלמו אוטומטית: ${result.imported}.` +
          (result.failed > 0
            ? ` ${result.failed} עדיין חסרים: ${result.problems.slice(0, 3).join(" · ")}`
            : "") +
          " ההתראה מפייסבוק עליהם מעולם לא הגיעה.",
      },
    })
    .catch(() => null);
}

export async function runDueJobs(limit = 50): Promise<RunSummary> {
  const heldFor = engineRunning
    ? (Date.now() - engineStartedAt) / 60000
    : 0;

  if (engineRunning && heldFor < ENGINE_STUCK_MINUTES) {
    return {
      picked: 0,
      taskReminders: 0,
      sent: 0,
      notified: 0,
      statusChanged: 0,
      failed: 0,
      skipped: 0,
      details: ["המנוע כבר רץ - הקריאה הזו דילגה"],
    };
  }

  /**
   * הסבב הקודם מחזיק את הנעילה יותר מדי זמן - הוא מת.
   * לוקחים ממנו ומתריעים, כדי שזה לא יהיה שקט.
   */
  const tookOver = engineRunning;

  engineRunning = true;
  engineStartedAt = Date.now();

  if (tookOver) {
    await db.alert
      .create({
        data: {
          title: "המנוע נתקע והופעל מחדש",
          body: `סבב קודם נתקע ${Math.round(heldFor)} דקות ולא שחרר. המשימות שחיכו רצות עכשיו.`,
        },
      })
      .catch(() => null);
  }

  try {
    /**
     * ============================================================
     *  **המשימות קודם. תמיד.**
     * ============================================================
     *
     *  כאן רצה קודם כל התחזוקה - סנכרון תבניות מטקסטר
     *  ובדיקת פערים מול פייסבוק - ורק אחריה המשימות.
     *  כלומר כל הודעה שאמורה לצאת חיכתה לשתי מערכות
     *  חיצוניות שאין לנו שליטה עליהן.
     *
     *  איטיות שם = איחור בשליחה. תקיעה שם = שום דבר לא
     *  נשלח בכלל, לנצח.
     *
     *  שליחת ההודעות היא העבודה. התחזוקה היא תחזוקה.
     *  הסדר הזה הוא ההבדל.
     */
    const summary = await runDueJobsInner(limit);

    /**
     * התחזוקה, אחרי העבודה. כל אחת עטופה בנפרד כדי
     * שכישלון של אחת לא יבלע את השאר.
     */
    await fillChannels().catch(() => null);
    await seedLostStatus().catch(() => null);
    await repairSupplierField().catch(() => null);
    await ensureLeadIndex().catch(() => null);
    await warnIfStuck().catch(() => null);
    await syncTemplatesIfStale().catch(() => null);
    await checkFacebookGap().catch(() => null);

    return summary;
  } finally {
    engineRunning = false;
    engineStartedAt = 0;
  }
}

/**
 * ============================================================
 *  שחזור משימות שנתקעו או נכשלו
 * ============================================================
 *
 *  **זו התשובה ל"שולח ל-5 ואז 2 לא".**
 *
 *  שתי דרכים שבהן הודעה נעלמה בלי שתדע:
 *
 *   1. **משימה שנתקעה ב-"רץ"**. לפני ריצה המשימה נתפסת,
 *      וזה מה שמונע שליחה כפולה. אבל אם התהליך מת באמצע -
 *      רנדר מפעיל מחדש את השרת, בקשה נחתכת - היא נשארת
 *      "רץ" לנצח: לא ממתינה ולכן לא תיבחר שוב, ולא
 *      נכשלה ולכן אין התראה.
 *
 *   2. **שליחה שנכשלה פעם אחת**. סומנה "נכשלה" וזהו.
 *      תקלת רשת של שנייה הפילה הודעה לתמיד.
 *
 *  שתיהן תלויות בתזמון, ולכן פגעו בחלק מההודעות ולא
 *  באחרות - בדיוק האקראיות שתיארת.
 */
async function recoverJobs(summary: RunSummary) {
  const {
    decideStuck,
    isPermanentFailure,
    retryDelayMinutes,
    STUCK_MINUTES,
  } = await import("./job-recovery");

  const now = new Date();

  /* ---------- 1. משימות שנתקעו ב-"רץ" ---------- */
  const stuck = await db.scheduledJob
    .findMany({
      where: {
        state: "running",
        startedAt: { lt: new Date(now.getTime() - STUCK_MINUTES * 60_000) },
      },
      take: 50,
    })
    .catch(() => []);

  for (const job of stuck) {
    /**
     * **השאלה היחידה שמונעת שליחה כפולה.**
     *
     * המשימה יכלה להספיק לשלוח לפני שהתהליך מת. אם
     * נרשמה הודעה יוצאת לאותו ליד עם אותה תבנית מאז
     * התזמון - היא יצאה, ואין מה לשלוח שוב.
     */
    const already =
      job.action === "send_template" && job.templateName
        ? await db.message
            .findFirst({
              where: {
                leadId: job.leadId,
                direction: "out",
                templateName: job.templateName,
                createdAt: { gte: job.scheduledAt ?? job.createdAt },
              },
              select: { id: true },
            })
            .catch(() => null)
        : null;

    const verdict = decideStuck({
      startedAt: job.startedAt,
      now,
      hasOutboundMessage: Boolean(already),
    });

    if (verdict === "leave") continue;

    if (verdict === "mark_done") {
      await db.scheduledJob
        .update({
          where: { id: job.id },
          data: { state: "done", lastError: "ההודעה יצאה, הסבב נקטע אחריה" },
        })
        .catch(() => null);
      continue;
    }

    await db.scheduledJob
      .updateMany({
        where: { id: job.id, state: "running" },
        data: {
          state: "pending",
          runAt: now,
          startedAt: null,
          lastError: "הסבב נקטע באמצע - הוחזרה לתור",
        },
      })
      .catch(() => null);

    summary.details.push(`משימה ${job.id} נתקעה והוחזרה לתור`);
  }

  /* ---------- 2. שליחות שנכשלו ---------- */
  const failed = await db.scheduledJob
    .findMany({
      where: { state: "failed", action: "send_template" },
      orderBy: { runAt: "desc" },
      take: 50,
    })
    .catch(() => []);

  for (const job of failed) {
    /** תבנית שלא קיימת לא תיפתר בניסיון חוזר */
    if (isPermanentFailure(job.lastError)) continue;

    const delay = retryDelayMinutes(job.attempts);

    if (delay === null) {
      /**
       * נגמרו הניסיונות. **מתריעים פעם אחת** ומפסיקים -
       * הודעה שנכשלת שוב ושוב צריכה את העיניים שלך, לא
       * לולאה שתנסה לנצח.
       */
      if (!(job.lastError ?? "").includes("נגמרו הניסיונות")) {
        await db.alert
          .create({
            data: {
              leadId: job.leadId,
              title: "הודעה לא יצאה אחרי כל הניסיונות",
              body: `${job.templateName ?? "תבנית"} · ${job.attempts} ניסיונות · ${job.lastError ?? "שגיאה"}`,
            },
          })
          .catch(() => null);

        await db.scheduledJob
          .update({
            where: { id: job.id },
            data: { lastError: `${job.lastError ?? "שגיאה"} · נגמרו הניסיונות` },
          })
          .catch(() => null);
      }
      continue;
    }

    /** אם ההודעה בכל זאת יצאה - לא מנסים שוב */
    const already = job.templateName
      ? await db.message
          .findFirst({
            where: {
              leadId: job.leadId,
              direction: "out",
              templateName: job.templateName,
              status: "accepted",
              createdAt: { gte: job.scheduledAt ?? job.createdAt },
            },
            select: { id: true },
          })
          .catch(() => null)
      : null;

    if (already) {
      await db.scheduledJob
        .update({ where: { id: job.id }, data: { state: "done" } })
        .catch(() => null);
      continue;
    }

    await db.scheduledJob
      .updateMany({
        where: { id: job.id, state: "failed" },
        data: {
          state: "pending",
          runAt: new Date(now.getTime() + delay * 60_000),
          startedAt: null,
        },
      })
      .catch(() => null);

    summary.details.push(
      `${job.templateName ?? "תבנית"}: ניסיון ${job.attempts + 1} בעוד ${delay} דק׳`
    );
  }
}

async function runDueJobsInner(limit = 50): Promise<RunSummary> {
  const summary: RunSummary = {
    picked: 0,
    taskReminders: 0,
    sent: 0,
    notified: 0,
    statusChanged: 0,
    failed: 0,
    skipped: 0,
    details: [],
  };

  /**
   * ============================================================
   *  שחזור רץ לפני הבחירה, לא אחריה
   * ============================================================
   *
   *  משימה שנתקעה או נכשלה חוזרת לתור **לפני** שבוחרים
   *  את המשימות של הסבב הזה, ולכן היא נתפסת כבר עכשיו
   *  ולא בעוד דקה.
   */
  await recoverJobs(summary).catch(() => null);

  const due = await db.scheduledJob.findMany({
    where: { state: "pending", runAt: { lte: new Date() } },
    orderBy: { runAt: "asc" },
    take: limit,
    select: { id: true },
  });

  summary.picked = due.length;

  /**
   * כל משימה בנפרד.
   *
   * קודם כל הלולאה הייתה חשופה: משימה אחת שנפלה עצרה את
   * כל מה שאחריה - כולל תזכורות המשימות. תקלה בשליחה
   * אחת גרמה לכך שלא קיבלת תזכורות בכלל, ימים.
   */
  for (const job of due) {
    try {
      await runOne(job.id, summary);
    } catch (err) {
      summary.failed++;
      console.error("[מנוע] משימה נכשלה:", job.id, err);

      await db.scheduledJob
        .updateMany({
          where: { id: job.id, state: "running" },
          data: {
            state: "failed",
            lastError: err instanceof Error ? err.message.slice(0, 300) : "שגיאה",
          },
        })
        .catch(() => null);
    }
  }

  /**
   * כל שלב עומד בפני עצמו. נפילה באחד לא מונעת מהשאר לרוץ,
   * ובעיקר לא מונעת תזכורות.
   */
  const steps: Array<[string, () => Promise<unknown>]> = [
    ["דחיפה לפני שיחה", () => sendPreCallNudges()],
    ["תזכורות משימות", () => sendTaskReminders(summary)],
    ["סימון לקוחות קיימים", () => enforceExistingCustomer()],
    ["רשימת חזרה", () => sendCallbackList()],
    ["סנכרון לידי מכירה", () => syncSaleLeads()],
    ["שליחת לידים לקונים", () => runDeliveries()],
    ["החזרת תוצאות לפייסבוק", () => runCapiEvents()],
    ["השלמת שלב ראשון לפייסבוק", () => backfillFirstStage()],
    ["בדיקת קמפיינים", () => checkCampaigns()],
    ["הוצאת פרסום מפייסבוק", () => syncAdSpendDaily()],
    ["לידים חוזרים", () => bumpReturningLeads()],
  ];

  for (const [name, run] of steps) {
    try {
      await run();
    } catch (err) {
      console.error(`[מנוע] ${name} נכשל:`, err);
    }
  }

  // חותמת ריצה - ככה רואים במסך החוקים אם המנוע חי
  await db.settings
    .upsert({
      where: { id: "main" },
      create: { id: "main", lastRunAt: new Date() },
      update: { lastRunAt: new Date() },
    })
    .catch(() => null);

  return summary;
}

/**
 * תזכורות למשימות שהגיע זמנן.
 * אתה פותח משימה ל-17:00, ובשעה 17:00 מגיע לך מייל.
 * כל משימה מקבלת תזכורת אחת בלבד.
 */
/**
 * ============================================================
 *  הדחיפה שלפני השיחה
 * ============================================================
 *
 *  **מה שזה פותר:** "לקוח אומר לי תתקשר ב-10, אני מתקשר
 *  בדיוק ב-10 - ותמיד מישהו כמה דקות לפניי סוגר אותו."
 *
 *  רבע שעה עד חצי שעה לפני כל תזכורת יוצאת התראה לנייד
 *  שאומרת: עכשיו, לפניו. התזכורת עצמה **לא זזה** - היא
 *  הזמן שסיכמת עם הלקוח, והיא צריכה להישאר נכונה.
 *
 *  ------------------------------------------------------------
 *   למה זה רץ לפני תזכורות ולא אחריהן
 *  ------------------------------------------------------------
 *
 *  אם תזכורת שהגיע זמנה הייתה מסומנת קודם, הדחיפה שלה
 *  הייתה יוצאת באותו סיבוב - שתי התראות על אותה שיחה,
 *  בפער של שנייה. הסדר כאן הוא חלק מההתנהגות, לא עניין
 *  של נוחות.
 */
async function sendPreCallNudges() {
  const { shouldNudge, nudgeAt } = await import("./pre-call");

  const settings = await getSettings().catch(() => null);

  /** אותם ערוצים של התזכורות. כיבוי שלך מכובד גם כאן. */
  const toBanner = settings?.notifyBanner ?? true;
  const toPush = settings?.notifyPush ?? true;

  /** מתג משלה: אפשר לכבות דחיפות בלי לכבות תזכורות */
  if (settings && settings.preCallNudge === false) return;

  if (!toBanner && !toPush) return;

  const now = new Date();

  /**
   * רק תזכורות שעוד לא הגיע זמנן, ובטווח של חצי שעה
   * קדימה. חלון רחב יותר היה מושך מאות משימות עתידיות
   * בכל דקה בלי שום סיבה.
   */
  const soon = await db.task
    .findMany({
      where: {
        done: false,
        preNotifiedAt: null,
        dueAt: {
          gt: now,
          lte: new Date(now.getTime() + 31 * 60_000),
        },
      },
      include: { lead: true },
      take: 25,
    })
    .catch(() => []);

  if (soon.length === 0) return;

  /**
   * מונה הסבב נקרא ישירות מהשורה ולא דרך getSettings,
   * שמחזירה רק את השדות שהמסכים צריכים.
   *
   * הוא מתקדם **גם מקומית** בתוך הלולאה: שתי תזכורות
   * שנופלות באותה דקה היו מקבלות אחרת את אותו מלל בדיוק,
   * וזה נראה כמו תקלה.
   */
  const row = await db.settings
    .findUnique({ where: { id: "main" }, select: { nudgeCursor: true } })
    .catch(() => null);

  let cursor = row?.nudgeCursor ?? 0;
  let sentNow = 0;

  for (const task of soon) {
    if (!task.dueAt) continue;
    if (!shouldNudge({ taskId: task.id, dueAt: task.dueAt, now })) continue;

    /**
     * המלל מתקדם בסבב, ולכן כל התראה שונה מקודמתה.
     * הגרלה הייתה חוזרת על עצמה, וחזרה הופכת התראה לרעש.
     */
    const text = nudgeAt(cursor);
    cursor++;

    const who = task.lead
      ? `${task.lead.firstName ?? ""} ${displayPhone(task.lead.phone)}`.trim()
      : task.title;

    const minutes = Math.max(
      1,
      Math.round((task.dueAt.getTime() - now.getTime()) / 60_000)
    );

    let delivered = 0;

    if (toBanner) {
      const notice = await db.notice
        .create({
          data: {
            kind: "task",
            leadId: task.leadId,
            level: "bad",
            title: `⏰ עוד ${minutes} דק׳ — ${who}`,
            body: text,
            campaignName: null,
          },
        })
        .catch(() => null);

      if (notice) delivered++;
    }

    if (toPush) {
      const sent = await sendPush({
        title: `⏰ עוד ${minutes} דק׳ — ${who}`,
        body: text,
        url: task.leadId ? `/leads/${task.leadId}` : "/tasks",
        urgent: true,
        tag: `pre-${task.id}`,
      }).catch(() => 0);

      if (sent > 0) delivered++;
    }

    /**
     * מסומן רק אם משהו באמת יצא.
     *
     * סימון בלי שליחה היה אומר שדחיפה שנכשלה לא תנסה
     * שוב לעולם - וזו בדיוק השיחה שרצית לא לפספס.
     */
    if (delivered > 0) {
      sentNow++;
      await db.task
        .update({ where: { id: task.id }, data: { preNotifiedAt: now } })
        .catch(() => null);
    }
  }

  /**
   * המונה נשמר פעם אחת בסוף, ורק אם באמת יצא משהו.
   *
   * קידום לפני השליחה היה "שורף" מלל על התראה שנכשלה,
   * ואז חלק מהבנק לא היה יוצא לעולם.
   */
  if (sentNow > 0) {
    await db.settings
      .update({ where: { id: "main" }, data: { nudgeCursor: cursor } })
      .catch(() => null);
  }
}

async function sendTaskReminders(summary: RunSummary) {
  /**
   * לאן לשלוח - לפי מה שבחרת בהגדרות.
   * כל ערוץ עצמאי: כיבוי אחד לא משפיע על השאר.
   */
  const channels = await getSettings().catch(() => null);
  const toBanner = channels?.notifyBanner ?? true;
  const toPush = channels?.notifyPush ?? true;
  const toEmail = channels?.notifyEmail ?? true;

  const appUrl = process.env.APP_URL?.trim() || "";

  const dueTasks = await db.task.findMany({
    where: {
      done: false,
      notifiedAt: null,
      dueAt: { not: null, lte: new Date() },
    },
    include: { lead: true },
    take: 25,
  });

  for (const task of dueTasks) {
    const lines = [task.title];

    if (task.body) lines.push("", task.body);

    if (task.lead) {
      lines.push(
        "",
        `לקוח:  ${task.lead.firstName ?? displayPhone(task.lead.phone)}`,
        `טלפון: ${displayPhone(task.lead.phone)}`,
        `סטטוס: ${task.lead.status}`
      );
      if (appUrl) {
        lines.push("", `כרטיס הליד: ${appUrl}/leads/${task.lead.id}`);
        lines.push(`חיוג ישיר: tel:${displayPhone(task.lead.phone).replace(/\D/g, "")}`);
      }
    }

    lines.push("", "— העוזר של רובי");

    /**
     * ------------------------------------------------------------
     *  ההתראה לא תלויה במייל
     * ------------------------------------------------------------
     *
     *  עד היום התזכורת הייתה מייל בלבד. אם Resend נחסם, אם
     *  המפתח פג, אם המייל נחת בספאם - פשוט לא ידעת. וכשזה
     *  קורה אתה מפספס מכירה.
     *
     *  מעכשיו: הבאנר במערכת הוא ההתראה. הוא נוצר תמיד,
     *  נשאר על המסך עד שתסיר אותו, ולא תלוי באף שירות חיצוני.
     *  המייל הוא תוספת בלבד.
     */
    /**
     * נספר כמה ערוצים באמת הצליחו. משימה לא מסומנת
     * "הותרעה" עד שלפחות אחד מהם עבד - אחרת תזכורת
     * נעלמת בשקט ואתה מפספס לקוח.
     */
    let delivered = 0;

    if (toBanner) {
      const notice = await db.notice
        .create({
          data: {
            kind: "task",
            leadId: task.leadId,
            level: task.urgent ? "bad" : "good",
            title: task.urgent ? `🔥 ${task.title}` : task.title,
            body: task.lead
              ? `${task.lead.firstName ?? displayPhone(task.lead.phone)} · ${displayPhone(task.lead.phone)} · ${task.lead.status}`
              : task.body,
            campaignName: null,
          },
        })
        .catch(() => null);

      if (notice) delivered++;
    }

    /**
     * התראה לנייד. קופצת על המסך הנעול תוך שניות, ולכן
     * זו הדרך האמינה ביותר שלא תפספס תזכורת.
     */
    if (toPush) {
      const sent = await sendPush({
        title: task.urgent ? `🔥 ${task.title}` : task.title,
        body: task.lead
          ? `${task.lead.firstName ?? displayPhone(task.lead.phone)} · ${displayPhone(task.lead.phone)}`
          : task.body ?? "",
        url: task.leadId ? `/leads/${task.leadId}` : "/tasks",
        urgent: task.urgent,
        tag: `task-${task.id}`,
      }).catch(() => 0);

      if (sent > 0) delivered++;
    }

    // המייל נשלח בנוסף, ואם הוא נכשל זה כבר לא קריטי
    if (toEmail) {
      const emailed = await sendEmail({
        subject: task.urgent ? `🔥 ${task.title}` : `תזכורת: ${task.title}`,
        body: lines.join("\n"),
      }).catch(() => false);

      if (emailed) delivered++;
    }

    /**
     * ------------------------------------------------------------
     *  תזכורת לא נמחקת כשההתראה נכשלה
     * ------------------------------------------------------------
     *
     *  עד היום המשימה סומנה "הותרעה" תמיד - גם כשאף ערוץ
     *  לא הצליח. ואז היא לא ניסתה שוב לעולם, והתזכורת פשוט
     *  נעלמה בלי שידעת.
     *
     *  מעכשיו: מסמנים רק אם משהו באמת יצא. אם הכל נכשל,
     *  המשימה נשארת בתור והמנוע ינסה שוב בדקה הבאה.
     *
     *  המקרה היחיד שבו מסמנים בלי שליחה הוא כשכיבית את כל
     *  הערוצים בעצמך - אז אין למי לשלוח, וזו בחירה שלך.
     */
    const anyChannelOn = toBanner || toPush || toEmail;

    if (delivered > 0 || !anyChannelOn) {
      await db.task
        .update({ where: { id: task.id }, data: { notifiedAt: new Date() } })
        .catch(() => null);
    } else {
      console.error(
        "[מנוע] אף ערוץ לא הצליח, התזכורת תנסה שוב:",
        task.title
      );
    }

    if (task.leadId) {
      await db.alert
        .create({
          data: {
            leadId: task.leadId,
            title: "הגיע זמן המשימה",
            body: task.title,
          },
        })
        .catch(() => null);
    }

    summary.taskReminders++;
  }
}


/**
 * רשימת החזרה, פעמיים ביום.
 *
 * רצה בתוך השעה שנקבעה בלבד, ומסמנת את מי שכבר נשלח -
 * ככה לא יוצאות שתי רשימות לאותם לידים.
 */
async function sendCallbackList() {
  const settings = await getSettings();
  if (!settings.callbackEnabled) return;

  const now = new Date();
  const p = israelParts(now);
  const hour = Math.floor(p.minutes / 60);

  let slot: Slot | null = null;
  if (hour === settings.callbackMorningHour) slot = "morning";
  else if (hour === settings.callbackAfternoonHour) slot = "afternoon";
  if (!slot) return;

  const leads = await leadsForSlot(slot, now);
  if (leads.length === 0) return;

  const appUrl = process.env.APP_URL?.trim() || "";
  const label = slot === "morning" ? "רשימת הבוקר" : "רשימת הצהריים";

  const lines = [
    `${leads.length} לידים לחזור אליהם`,
    "",
    ...leads.map(
      (l, i) => `${i + 1}. ${l.name} · ${l.phone} · ${l.status}`
    ),
  ];

  if (appUrl) lines.push("", `הרשימה במערכת: ${appUrl}/callbacks`);
  lines.push("", "— העוזר של רובי");

  await sendEmail({
    subject: `${label} · ${leads.length} לידים לחזור אליהם`,
    body: lines.join("\n"),
  });

  await db.task
    .create({
      data: {
        title: `${label} - ${leads.length} לידים`,
        body: leads
          .slice(0, 40)
          .map((l) => `${l.name} · ${l.phone} · ${l.status}`)
          .join("\n"),
        dueAt: now,
        urgent: false,
      },
    })
    .catch(() => null);

  await markSent(leads.map((l) => l.id));
}


/**
 * מחזיר למכירה לידים שדלפו לרשימה הרגילה.
 *
 * הקליטה מחזירה לפעמים ליד קיים ל-leadmanager גם אם הוא
 * שייך לקמפיין מכירה. במקום לגעת בקוד הקליטה, המנוע מיישר
 * את זה כל דקה - וגם מבטל להם משימות ממתינות, כך שלקוח
 * של הקונה לא יקבל מאיתנו הודעה.
 */
async function syncSaleLeads() {
  const campaigns = await db.salesCampaign
    .findMany({
      where: { active: true },
      select: { id: true, name: true, pricePerLead: true, matchKeys: true },
    })
    .catch(() => []);

  if (campaigns.length === 0) return;

  /**
   * אותה טבלת זיהוי שהקליטה משתמשת בה - לפי מזהים ולא
   * רק לפי שם.
   *
   * כאן היה חצי מהבעיה: הסריקה הזו תיקנה רק כניסות שיש
   * להן שם קמפיין. כניסה שנרשמה בלי שם - וזה בדיוק מה
   * שקורה בליד מפייסבוק בלי הרשאה לחשבון המודעות - לא
   * נגעו בה לעולם. לכן הליד נשאר ברשימה שלך ושום דבר
   * לא תיקן את זה מעצמו.
   */
  const lookup = buildLookup(
    campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      pricePerLead: Number(c.pricePerLead ?? 0),
      matchKeys: c.matchKeys ?? [],
    }))
  );

  /**
   * סורקים רק את מה שנגע לאחרונה. סריקה מלאה כל דקה מיותרת,
   * והכפתור בהגדרות עושה מעבר על הכל כשצריך.
   */
  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

  /**
   * סורקים לפי **כניסות**, לא לפי הקמפיין שרשום על הליד.
   *
   * הקמפיין שעל הליד הוא תמיד האחרון שנכנס, ולכן ליד שחזר
   * אליך מקמפיין שלך עדיין נראה כאילו הוא של המכירה. הכניסות
   * הן מה שבאמת קרה, וכל אחת מהן שייכת לערוץ אחד בלבד.
   *
   * שולפים **את כל הכניסות**, גם בלי שם קמפיין, ואת השדות
   * הנוספים של הליד - שם שמורים מזהי הטופס והמודעה.
   */
  const leads = await db.lead
    .findMany({
      where: { updatedAt: { gte: since }, origin: { not: "whatsapp" } },
      select: {
        id: true,
        origin: true,
        extra: true,
        entries: {
          orderBy: { at: "desc" },
          select: { id: true, campaign: true, isSale: true },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 500,
    })
    .catch(() => []);

  for (const lead of leads) {
    if (lead.entries.length === 0) continue;

    /**
     * --- שלב א': לחתום ערוץ על כניסות שנרשמו בלי חותמת ---
     *
     * כאן היה הבאג שגרם ל"כפול 2": הוובוק רשם כניסה בלי
     * isSale, והקוד הזה יצר כניסה **שנייה** כדי לסמן שזו
     * מכירה. הגעה אחת של אלעד נספרה כשתי כניסות.
     *
     * עכשיו לא נוצרת שום כניסה חדשה - הכניסה הקיימת רק
     * מקבלת את החותמת הנכונה, פעם אחת.
     */
    let stampedAny = false;

    /**
     * המזהים של הליד: הטופס והמודעה שנשמרו בשדות הנוספים.
     * הם מה שמזהה ליד של קונה גם כשאין שם קמפיין.
     */
    const leadIds = identifiersOf(
      lead.extra && typeof lead.extra === "object" && !Array.isArray(lead.extra)
        ? (lead.extra as Record<string, unknown>)
        : null
    );

    const plan = planEntries(lead.entries, leadIds, lookup);

    for (const entry of plan.stamp) {
      await db.leadEntry
        .update({
          where: { id: entry.id },
          data: { isSale: true, price: entry.price },
        })
        .catch(() => null);

      stampedAny = true;
    }

    /**
     * --- שלב ב': למי הליד שייך ---
     *
     * ליד ששויך לקמפיין מכירה הוא של הקונה, ויוצא מהרשימה
     * שלך - גם אם הוא נכנס פעם גם מקמפיין שלך.
     *
     * **כניסה אחת של מכירה מעבירה את הליד לקונה**, גם אם
     * הוא נכנס פעם גם אצלך - "מה שקשור לאלעד שייך אך ורק
     * אליו". ההכרעה מגיעה מ-ownerOf, אותה פונקציה שהרשימה
     * שלך משתמשת בה.
     */
    const anySale =
      plan.stamp.length > 0 || lead.entries.some((e) => e.isSale);

    const shouldBe = anySale ? "sale" : "leadmanager";

    if (lead.origin !== shouldBe) {
      await db.lead
        .update({ where: { id: lead.id }, data: { origin: shouldBe } })
        .catch(() => null);
    }

    /**
     * ליד שאין לו שום נגיעה אצלך לא מקבל ממך הודעות.
     * רץ גם כשהבעלות לא השתנתה, כדי שמשימה שנוצרה לפני
     * שהקמפיין הוגדר כמכירה לא תישאר תלויה ותצא.
     */
    if (shouldBe === "sale" && (stampedAny || lead.origin !== shouldBe)) {
      await db.scheduledJob
        .updateMany({
          where: { leadId: lead.id, state: "pending" },
          data: { state: "cancelled", lastError: "ליד מכירה - הוחזר אוטומטית" },
        })
        .catch(() => null);
    }
  }
}


/**
 * בדיקת הקמפיינים, פעם ביום בשעת בוקר.
 *
 * לא בודקים כל דקה - אחוז סגירה לא משתנה בקצב הזה, וגם
 * לא רוצים להציף בהתראות.
 */
async function checkCampaigns() {
  const hour = Math.floor(israelParts(new Date()).minutes / 60);
  if (hour !== 9) return;

  const results = await runCampaignChecks().catch(() => []);
  if (results.length === 0) return;

  /**
   * במקום מייל - באנר שנשאר על המסך עד שמסירים אותו.
   *
   * ירוק לקמפיין שעומד ביעד, אדום למי שמתחת. באנר קודם
   * לאותו קמפיין מוסר, כדי שלא יצטברו שכבות של אותו מידע.
   */
  for (const c of results) {
    await db.notice
      .updateMany({
        where: { campaignName: c.name, dismissedAt: null },
        data: { dismissedAt: new Date() },
      })
      .catch(() => null);

    await db.notice
      .create({
        data: {
          kind: "campaign",
          level: c.passed ? "good" : "bad",
          campaignName: c.name,
          title: c.passed
            ? `${c.name} עומד על ${c.percent}% מכירה, מעל היעד של ${c.target}%`
            : `${c.name} עומד על ${c.percent}% מכירה, מתחת ליעד של ${c.target}%`,
          body: `${c.closes} סגירות מתוך ${c.leads} לידים · הקמפיין רץ ${c.ageDays} ימים`,
        },
      })
      .catch(() => null);
  }
}


/**
 * ליד שחזר קופץ לראש הרשימה.
 *
 * אדם שמילא טופס ב-1.1 ושוב היום הוא הליד הכי חם שיש -
 * אבל עד עכשיו הוא נשאר קבור בתחתית לפי התאריך הישן.
 *
 * מיישרים את תאריך הכניסה לכניסה האחרונה. התאריכים
 * המקוריים לא אובדים - כל כניסה שמורה בנפרד ומוצגת
 * בכרטיס הליד.
 */
async function bumpReturningLeads() {
  const leads = await db.lead
    .findMany({
      where: { origin: "leadmanager" },
      select: {
        id: true,
        intakeAt: true,
        entries: {
          orderBy: { at: "desc" },
          take: 1,
          select: { at: true },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 400,
    })
    .catch(() => []);

  for (const lead of leads) {
    const latest = lead.entries[0]?.at;
    if (!latest) continue;

    // הפרש של דקה כדי לא לעדכן על רעש
    if (latest.getTime() <= lead.intakeAt.getTime() + 60_000) continue;

    await db.lead
      .update({ where: { id: lead.id }, data: { intakeAt: latest } })
      .catch(() => null);
  }
}


/**
 * אוכף את הכלל: שאלת ספק עם yes/sting = לקוח קיים.
 *
 * למה כאן ולא רק בקליטה: הקליטה משתנה בין גרסאות, ויש
 * מסלולים שעוקפים אותה - ייבוא, דוח מכירות, עדכון ליד
 * קיים. השכבה הזו מבטיחה שהכלל תקף תמיד, בלי קשר לאיך
 * הליד נכנס.
 *
 * סורקים רק את הטרי. את הישן מתקנים פעם אחת מההגדרות,
 * כדי שלא ייווצרו מאות הודעות בבת אחת.
 */
async function enforceExistingCustomer() {
  const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  const leads = await db.lead
    .findMany({
      where: {
        status: { not: "לקוח קיים" },
        updatedAt: { gte: since },
      },
      select: { id: true, status: true, origin: true, extra: true },
      orderBy: { updatedAt: "desc" },
      take: 300,
    })
    .catch(() => []);

  for (const lead of leads) {
    const answer = supplierAnswer(lead.extra);
    if (!answer) continue;
    if (!isExistingCustomer(lead.extra, lead.status)) continue;

    if (lead.origin === "sale") {
      /**
       * ליד מכירה: משנים סטטוס בלבד, בלי מנוע החוקים.
       * אתה רוצה לראות את התמונה של הקמפיין - לא לשלוח
       * הודעות ללקוחות של הקונה.
       */
      await db.lead
        .update({ where: { id: lead.id }, data: { status: "לקוח קיים" } })
        .catch(() => null);

      await db.leadEvent
        .create({
          data: {
            leadId: lead.id,
            type: "status_changed",
            actor: "system",
            fromStatus: lead.status,
            toStatus: "לקוח קיים",
            payload: { note: `שאלת ספק: ${answer}` },
          },
        })
        .catch(() => null);
    } else {
      // ליד רגיל: דרך מנוע החוקים, כדי שהרצף שהגדרת יפעל
      await applyStatusChange({
        leadId: lead.id,
        toStatus: "לקוח קיים",
        actor: "system",
        note: `שאלת ספק: ${answer}`,
      }).catch(() => null);
    }
  }
}
