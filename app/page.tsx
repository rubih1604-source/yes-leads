import { db } from "@/lib/db";
import LeadList, { type LeadRow } from "@/components/LeadList";
import AutoRefresh from "@/components/AutoRefresh";
import { getStatuses } from "@/lib/status-store";
import { getSubStatusMap } from "@/lib/substatus";
import { getRevenue } from "@/lib/revenue";
import { getSettings } from "@/lib/settings";
import { isExistingCustomer } from "@/lib/existing-customer";
import { formAnswersLine } from "@/lib/form-answers";
import { MY_LEADS_WHERE, leadsWhere } from "@/lib/channel";
import {
  viewWhere,
  describeView,
  spellingsOf,
  type ViewDef,
} from "@/lib/lead-views";
import RevenueBar from "@/components/RevenueBar";
import ViewPicker from "@/components/ViewPicker";
import AddLeadForm from "@/components/AddLeadForm";
import SaleHoldBar from "@/components/SaleHoldBar";
import { holdState } from "@/lib/sale-hold";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams?: { view?: string };
}) {
  const [statuses, subStatuses, revenue, templates, settings, hold] =
    await Promise.all([
      getStatuses(),
      getSubStatusMap(),
      getRevenue("month"),
      db.template.findMany({
        where: { approved: true },
        orderBy: { name: "asc" },
        select: { name: true, displayName: true },
      }),
      getSettings(),
      /** מצב עצירת ההעברות - נקרא פעם אחת עם כל השאר */
      holdState().catch(() => ({
        on: false,
        since: null,
        waiting: 0,
        leads: 0,
        mine: 0,
      })),
    ]);

  /**
   * תצוגות שמורות.
   *
   * ברירת המחדל היא הרשימה הרגילה. תצוגה שנבחרה מצמצמת
   * לקמפיינים ולערוצים שבה, וממשיכה לעבוד על לידים שייכנסו
   * בעתיד - כי היא מתארת ערוצים ולא רשימת לידים.
   */
  const [views, channelRefs, campaignTree] = await Promise.all([
    db.leadView
      .findMany({ orderBy: [{ position: "asc" }, { name: "asc" }] })
      .catch(() => []),
    db.channel
      .findMany({ select: { id: true, campaignId: true, isSale: true } })
      .catch(() => []),
    db.campaign
      .findMany({
        where: { active: true },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        include: {
          channels: {
            where: { active: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true, isSale: true },
          },
        },
      })
      .catch(() => []),
  ]);

  const activeView =
    (searchParams?.view
      ? views.find((v) => v.id === searchParams.view)
      : null) ?? null;

  /**
   * ============================================================
   *  הכתיבים האמיתיים של הקמפיינים שנבחרו
   * ============================================================
   *
   *  הסינון לא מסתמך יותר על `channelId` בלבד - ראה את
   *  ההסבר המלא ב-lib/lead-views.ts. כדי להשוות לפי שם
   *  צריך לדעת **באילו כתיבים** השם הזה באמת שמור, כי
   *  פייסבוק מעבירה אותו קצת אחרת בכל פעם.
   */
  const wantedCampaignNames = activeView
    ? campaignTree
        .filter((c) => (activeView as ViewDef).campaignIds.includes(c.id))
        .map((c) => c.name)
    : [];

  const seenCampaigns = wantedCampaignNames.length
    ? await db.leadEntry
        .findMany({
          where: { campaign: { not: null } },
          select: { campaign: true },
          distinct: ["campaign"],
          take: 500,
        })
        .catch(() => [])
    : [];

  /**
   * ============================================================
   *  אילו קמפיינים עוד חיים
   * ============================================================
   *
   *  רשימת הקמפיינים צוברת כל קמפיין שאי פעם רץ, ואחרי
   *  שנה אי אפשר למצוא בה כלום. סופרים כניסות מ-60 הימים
   *  האחרונים לפי הערוצים של כל קמפיין, והבוחר מציג כברירת
   *  מחדל רק את מי שחי.
   */
  const since60 = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);

  const recentEntries = await db.leadEntry
    .groupBy({
      by: ["channelId"],
      where: { channelId: { not: null }, at: { gte: since60 } },
      _count: { _all: true },
    })
    .catch(() => [] as Array<{ channelId: string | null; _count: { _all: number } }>);

  const byChannel = new Map(
    recentEntries.map((r) => [r.channelId ?? "", r._count._all])
  );

  const recentByCampaign = new Map<string, number>();

  for (const campaign of campaignTree) {
    let total = 0;
    for (const channel of campaign.channels) {
      total += byChannel.get(channel.id) ?? 0;
    }
    recentByCampaign.set(campaign.id, total);
  }

  const narrowed = viewWhere(
    activeView as ViewDef | null,
    channelRefs,
    spellingsOf(wantedCampaignNames, seenCampaigns)
  );

  const leads = await db.lead.findMany({
    // סדר קבוע: הליד האחרון שנכנס תמיד למעלה.
    // ההתכתבויות יושבות במסך נפרד ולא משנות את הסדר כאן.
    // רק לידים אמיתיים. מי שכתב בוואטסאפ בלי להיות ליד
    // יושב במסך השיחות בלבד.
    /**
     * ההגדרה של "ליד שלי" יושבת במקום אחד - lib/channel.ts -
     * ומשמשת גם כאן וגם בייצוא. וואטסאפ אף פעם לא נכנס.
     */
    /**
     * תצוגה שנבחרה מצמצמת **בתוך** הרשימה שלך ולא במקומה,
     * כדי שהפרדת הערוצים לא תישבר בגלל בחירת תצוגה.
     */
    /**
     * התצוגה קובעת גם אם לידים של מכירה נכללים.
     *
     * קודם התצוגה הרחיבה את עצמה והכלל הכללי סינן אותם
     * מיד אחר כך - ולכן "כולל מכירה" לא עשה כלום, וקמפיין
     * עם 24 הגעות הציג 8.
     */
    where: narrowed
      ? { AND: [leadsWhere(activeView?.includeSale === true), narrowed] }
      : MY_LEADS_WHERE,
    /**
     * הליד האחרון שנכנס תמיד בראש.
     * createdAt כגיבוי, כדי שליד עם תאריך כניסה חריג
     * מקובץ לא ייעלם בתחתית הרשימה.
     */
    /**
     * ============================================================
     *  ממיינים לפי אותו תאריך שמוצג
     * ============================================================
     *
     *  **כאן נולדה תחושת "הליד נעלם".**
     *
     *  הרשימה מיינה לפי intakeAt, אבל הציגה את תאריך
     *  הכניסה האחרונה שלך. כשהשניים לא זהים - ליד הציג
     *  תאריך של היום וישב באמצע הרשימה לפי תאריך ישן, או
     *  להפך.
     *
     *  intakeAt מתעדכן בכל הגעה אמיתית, ולכן הוא התאריך
     *  הנכון למיון וגם לתצוגה. השניים מיושרים עכשיו למטה.
     */
    orderBy: [{ intakeAt: "desc" }, { createdAt: "desc" }],
    /**
     * החיפוש ברשימה עובד על מה שנטען.
     *
     * ב-500 בלבד, ליד מלפני כמה חודשים פשוט לא היה בזיכרון
     * ולכן חיפוש לפי טלפון לא מצא אותו - ונראה כאילו הוא
     * לא קיים במערכת בכלל.
     */
    take: 3000,
    select: {
      id: true,
      phone: true,
      firstName: true,
      lastName: true,
      status: true,
      origin: true,
      source: true,
      subStatus: true,
      duplicateOf: true,
      intakeAt: true,
      extra: true,

      /** רק כדי לדעת אם יש הערה - התוכן עצמו לא נדרש ברשימה */
      notes: true,

      /**
       * נספרות רק הכניסות של הערוץ שלך.
       *
       * זו התווית "כפול·N", וזו בדיוק הסיבה שהיא הופיעה
       * בטעות: היא ספרה גם את הכניסה של אלעד. רינת נכנסה
       * פעם אחת אצלך ופעם אחת אצלו - שתי מערכות שונות,
       * לא כפילות.
       */
      _count: { select: { entries: { where: { isSale: false } } } },

      /**
       * הכניסה האחרונה שלך, לקביעת מקום הליד ברשימה.
       * כניסה אצל אלעד לא מקפיצה ליד לראש הרשימה שלך.
       */
      entries: {
        where: { isSale: false },
        orderBy: { at: "desc" },
        take: 1,
        select: { at: true },
      },
    },
  });

  /**
   * ============================================================
   *  כמה פעמים כבר נכנס כל מספר
   * ============================================================
   *
   *  נספר פעם אחת לכל הרשימה ולא בשאילתה לכל ליד.
   *
   *  הסדר הוא מהישן לחדש, ולכן ההגעה הראשונה מקבלת 1
   *  והשנייה 2 - "כפול · 2" אומר "זו ההגעה השנייה שלו",
   *  וזה בדיוק מה שצריך לדעת כשמסתכלים על השורה.
   */
  const arrivalNo = new Map<string, number>();

  for (const l of [...leads].sort(
    (a, b) => a.intakeAt.getTime() - b.intakeAt.getTime()
  )) {
    arrivalNo.set(l.phone, (arrivalNo.get(l.phone) ?? 0) + 1);
  }

  const rows: LeadRow[] = leads.map((l) => {
    const extra =
      l.extra && typeof l.extra === "object" && !Array.isArray(l.extra)
        ? (l.extra as Record<string, string>)
        : {};

    /**
     * התאריך שמוצג ושלפיו הרשימה מסודרת הוא תאריך הכניסה
     * **שלך**. אם אין כניסה רשומה (ליד ותיק) - התאריך
     * הכללי של הליד.
     */
    /**
     * התאריך שמוצג הוא **אותו תאריך שהרשימה ממוינת לפיו**.
     *
     * קודם הוצגה הכניסה האחרונה שלך בזמן שהמיון היה לפי
     * intakeAt, ושני אלה יכלו להיות שונים - מה שגרם לליד
     * להציג תאריך חדש ולשבת למטה, או להפך.
     */
    const mineAt = l.intakeAt;

    return {
      id: l.id,
      phone: l.phone,
      firstName: l.firstName,
      lastName: l.lastName,
      status: l.status,
      subStatus: l.subStatus,
      duplicateOf: l.duplicateOf,

      /**
       * הבעלות עוברת לשורה כדי שליד שעבר לאלעד יסומן.
       *
       * הוא מופיע ברשימה רק בתצוגה שסימנת בה "כולל
       * מכירה" - ושם חובה להבדיל אותו, אחרת תתקשר ללקוח
       * של אלעד בלי לדעת.
       */
      origin: l.origin,
      /**
       * ============================================================
       *  "כפול · N" = ההגעה הכמה-שלו של המספר הזה
       * ============================================================
       *
       *  קודם זה ספר **כניסות על אותה שורה**, כי הגעה
       *  חוזרת עדכנה את השורה הקיימת. היום כל הגעה היא
       *  שורה בפני עצמה, ולכן הספירה היא על **כמה שורות**
       *  יש לאותו מספר - וזה מה שהמספר הזה באמת אומר.
       */
      entryCount: arrivalNo.get(l.phone) ?? 1,

      /**
       * יש הערה שכתבת על הלקוח.
       *
       * מועבר כסימן ולא כתוכן: הרשימה צריכה רק לדעת
       * שצריך להציג תווית, והטקסט עצמו נקרא בכרטיס.
       */
      hasNote: Boolean(l.notes && l.notes.trim()),
      intakeAt: mineAt.toISOString(),
      campaign: extra.fb_campaign || extra.campaign || null,
      supplier: formAnswersLine(extra) || extra.supplier_question || null,
      existingCustomer: isExistingCustomer(l.extra, l.status),

      /**
       * אין תווית "מכירה" ברשימה שלך.
       *
       * הרשימה הזו מציגה את הערוץ שלך בלבד, ולכן כל מה
       * שמופיע בה הוא ליד שלך - אין מה לתייג. לידי המכירה
       * נמצאים במסך שלהם.
       */
      isSale: false,
      source: l.source,
      package: extra.package || null,
      price: extra.price || null,
      email: extra.email || null,
      address: extra.address || null,
    };
  });

  /**
   * סידור סופי לפי **תאריך הכניסה שלך**.
   *
   * המסד מסדר לפי intakeAt הכללי, ובלידים ותיקים התאריך
   * הזה הוקפץ בעבר בגלל כניסה של אלעד. מיון כאן מבטיח
   * שסדר הרשימה שלך נקבע רק לפי מה שקרה אצלך.
   * ISO נשמר כמחרוזת, ולכן השוואת מחרוזות היא גם השוואת זמן.
   */
  rows.sort((a, b) => (a.intakeAt < b.intakeAt ? 1 : a.intakeAt > b.intakeAt ? -1 : 0));

  return (
    <div className="app">
      <AutoRefresh seconds={15} />
      <RevenueBar data={revenue} />

      {/*
        עצירת העברות לקונה - לידים של שבת.
        כבוי: שורה שקטה. דלוק: כרטיס אדום עם מספר הממתינים.
      */}
      <SaleHoldBar
        on={hold.on}
        waiting={hold.waiting}
        leads={hold.leads}
        mine={hold.mine}
        since={
          hold.since
            ? hold.since.toLocaleString("he-IL", {
                timeZone: "Asia/Jerusalem",
                weekday: "short",
                hour: "2-digit",
                minute: "2-digit",
              })
            : null
        }
      />

      {/* ליד ידני לרשימה האישית - בלי בחירת ערוץ */}
      <AddLeadForm mode="mine" channels={[]} />

      {(views.length > 0 || campaignTree.length > 0) && (
        <ViewPicker
          activeId={activeView?.id ?? null}
          views={views.map((v) => ({
            id: v.id,
            name: v.name,
            summary: describeView(
              v as ViewDef,
              campaignTree.map((c) => ({ id: c.id, name: c.name })),
              campaignTree.flatMap((c) => c.channels)
            ),
          }))}
          campaigns={campaignTree.map((c) => ({
            id: c.id,
            name: c.name,
            channels: c.channels,
            /** כמה לידים נכנסו ממנו לאחרונה - מה שמבדיל חי מגמור */
            recent: recentByCampaign.get(c.id) ?? 0,
          }))}
        />
      )}

      <LeadList
        leads={rows}
        statuses={statuses}
        subStatuses={subStatuses}
        templates={templates}
        rowFields={settings.leadRowFields}
        dialerMobile={settings.dialerMobile}
        dialerDesktop={settings.dialerDesktop}
      />
    </div>
  );
}
