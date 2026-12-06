import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { matchRoute } from "@/lib/site-routing";
import { POST as intakeLead } from "@/app/api/webhooks/leadmanager/route";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  קליטת ליד מהאתר
 * ============================================================
 *
 *  **הכלל שקובע את כל המבנה כאן: אין מסלול שני.**
 *
 *  היה מפתה ליצור כאן ליד ישירות ולשלוח אותו לספק - זה
 *  קצר יותר. זו גם הטעות שכבר עלתה במערכת הזו ביוקר:
 *  שני מסלולים שיוצרים לידים, שמתחילים זהים ונפרדים עם
 *  כל עדכון.
 *
 *  לכן הקובץ הזה עושה שני דברים בלבד:
 *
 *   1. **דופק על אותה דלת** שפייסבוק והטופס דופקים עליה,
 *      ולכן ההפרדה, ההתראות, הבוט, החוקים ועצירת שבת
 *      עובדים עליו ביום הראשון בלי שורת קוד אחת.
 *
 *   2. **מעביר לספק דרך תור השליחות הקיים**, ולכן יומן
 *      השליחות, הניסיונות החוזרים ועצירת ההעברות חלים
 *      עליו כמו על כל קונה אחר.
 *
 *  ============================================================
 *   מה קורה כשאין יעד
 *  ============================================================
 *
 *  **הליד נשאר אצלך, עם סיבה כתובה.** חברה שלא הוגדרה,
 *  קטגוריה שלא מוכרת, או ספק שעוד לא חובר - בכל אלה
 *  הליד נכנס לרשימה שלך ואתה מקבל התראה שאומרת בדיוק
 *  איזה ערך הגיע מהאתר. ליד שנופל בשקט הוא כסף שהולך
 *  לאיבוד.
 */

export async function POST(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const expected = (process.env.SITE_WEBHOOK_TOKEN ?? "").trim();

  /**
   * בלי טוקן מוגדר הדלת סגורה.
   *
   * ברירת מחדל פתוחה בכתובת ציבורית היא דרך בטוחה למלא
   * את הרשימה בזבל, ולהעביר אותו גם לספקים שלך.
   */
  if (!expected || token !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    string
  >;

  const name = (body.full_name ?? body.name ?? "").trim();
  const phoneRaw = (body.phone ?? body.telephone ?? "").trim();
  const phone = normalizePhone(phoneRaw);

  if (!phone) {
    return NextResponse.json(
      { error: "חסר מספר טלפון" },
      { status: 400 }
    );
  }

  const categoryIn = body.category ?? body.service ?? "";
  const companyIn = body.company ?? body.current_provider ?? body.provider ?? "";

  const categories = await db.siteCategory
    .findMany({
      orderBy: { sortOrder: "asc" },
      include: { companies: { orderBy: { sortOrder: "asc" } } },
    })
    .catch(() => []);

  const route = matchRoute(categories, {
    category: categoryIn,
    company: companyIn,
  });

  const settings = await db.settings.findFirst().catch(() => null);
  const siteName = settings?.siteName?.trim() || "האתר";

  /**
   * המטען, בשמות שהקליטה כבר יודעת לקרוא.
   *
   * `fb_campaign` נשמר בשמו למרות שזה לא פייסבוק - זה
   * השדה שכל הסינון, הערוצים והדוחות קוראים, ושדה חדש
   * במקומו היה אומר שהלידים האלה לא מופיעים בשום דוח.
   */
  const payload: Record<string, string> = {
    full_name: name,
    phone,
    _source: "site",
    source: siteName,
    fb_campaign: route.category
      ? `${siteName} · ${route.category.name}`
      : siteName,
    site_category: route.category?.name ?? categoryIn,
    site_company: route.company?.name ?? companyIn,
  };

  if (body.email?.trim()) payload.email = body.email.trim();
  if (body.address?.trim()) payload.address = body.address.trim();

  /**
   * החברה שהלקוח נמצא בה היום היא גם התשובה לשאלת הספק.
   * ככה זיהוי לקוח קיים עובד עליו בלי קוד נוסף.
   */
  if (companyIn.trim()) payload.supplier_question = companyIn.trim();

  const base = url.origin;
  const intakeToken = process.env.LEADMANAGER_WEBHOOK_TOKEN?.trim() ?? "";

  const response = await intakeLead(
    new Request(
      `${base}/api/webhooks/leadmanager?token=${encodeURIComponent(intakeToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }
    )
  ).catch(() => null);

  const outcome = (await response?.json().catch(() => ({}))) as {
    leadId?: string;
    entryId?: string;
    error?: string;
    warning?: string;
  };

  if (!response?.ok || outcome.error) {
    await db.alert
      .create({
        data: {
          title: `ליד מ${siteName} לא נקלט!`,
          body: `${name} · ${phone} · ${categoryIn}/${companyIn}. ${outcome.error ?? ""}`,
        },
      })
      .catch(() => null);

    return NextResponse.json({ error: "intake failed" }, { status: 500 });
  }

  /* ---------- ההעברה לספק ---------- */

  if (route.reason || !route.company?.buyerId) {
    /**
     * אין יעד - והליד **לא נעלם**. הוא ברשימה שלך, ואתה
     * מקבל התראה שאומרת בדיוק איזה ערך הגיע מהאתר, כדי
     * שתוכל להוסיף אותו במסך בלחיצה.
     */
    await db.alert
      .create({
        data: {
          leadId: outcome.leadId ?? null,
          title: `ליד מ${siteName} נשאר אצלך`,
          body: `${route.reason ?? "אין יעד"} · קטגוריה: "${categoryIn}" · חברה: "${companyIn}"`,
        },
      })
      .catch(() => null);

    return NextResponse.json({ ok: true, routed: false, reason: route.reason });
  }

  /**
   * בלי כניסה חדשה אין מה להעביר.
   *
   * זה קורה כששליחה כפולה מהאתר מגיעה פעמיים באותה דקה -
   * הקליטה מזהה שזו אותה הגשה ולא יוצרת כניסה. העברה
   * בלי כניסה הייתה שולחת לספק את אותו ליד פעמיים.
   */
  if (!outcome.leadId || !outcome.entryId) {
    return NextResponse.json({
      ok: true,
      routed: false,
      reason: "הגשה כפולה - הליד כבר נקלט",
    });
  }

  const { queueDelivery } = await import("@/lib/delivery");

  const queued = await queueDelivery({
    leadId: outcome.leadId,
    entryId: outcome.entryId,
    buyerId: route.company.buyerId,
    campaign: null,
  }).catch(() => false);

  return NextResponse.json({
    ok: true,
    routed: queued,
    category: route.category?.name,
    company: route.company.name,
  });
}

/** בדיקת חיבור מהאתר, בלי ליצור ליד */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const expected = (process.env.SITE_WEBHOOK_TOKEN ?? "").trim();
  const ok = Boolean(expected) && url.searchParams.get("token") === expected;

  return NextResponse.json(
    ok ? { ok: true, message: "החיבור תקין" } : { error: "unauthorized" },
    { status: ok ? 200 : 401 }
  );
}
