import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import { clearChannelCache } from "@/lib/channels";

export const dynamic = "force-dynamic";

/**
 * שמות הקמפיינים שהוסתרו מהרשימות.
 *
 * מוחזר כרשימת שמות ולא כאובייקטים: הצד השני מצליב מול
 * שמות שמגיעים מהלידים, ואין לו שימוש בשאר השדות.
 */
export async function GET() {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const rows = await db.campaign
    .findMany({ where: { active: false }, select: { name: true } })
    .catch(() => []);

  return NextResponse.json({ archived: rows.map((r) => r.name) });
}

/** קמפיין = קטגוריה שבתוכה ערוצים */
export async function POST(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (!name) {
    return NextResponse.json({ error: "צריך שם לקמפיין" }, { status: 400 });
  }

  const exists = await db.campaign
    .findUnique({ where: { name } })
    .catch(() => null);

  if (exists) {
    return NextResponse.json({ error: "כבר קיים קמפיין בשם הזה" }, { status: 400 });
  }

  const created = await db.campaign
    .create({ data: { name: name.slice(0, 120) } })
    .catch(() => null);

  if (!created) {
    return NextResponse.json({ error: "הקמפיין לא נוצר" }, { status: 500 });
  }

  clearChannelCache();
  return NextResponse.json({ ok: true, id: created.id });
}

export async function PATCH(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";

  /**
   * ============================================================
   *  ארכיון לפי שם, ולא רק לפי מזהה
   * ============================================================
   *
   *  **למה זה נדרש.** שמות הקמפיינים ברשימת הלידים מגיעים
   *  מפייסבוק כטקסט חופשי, ולרובם אין שורה בטבלת
   *  הקמפיינים בכלל. בלי המסלול הזה אי אפשר היה להסתיר
   *  בדיוק את מה שעמוס - קמפיינים ישנים שמעולם לא נרשמו.
   *
   *  **זה לא מנגנון שני.** הוא כותב לאותו שדה `active`
   *  שכבר קיים, ויוצר שורה רק אם היא חסרה. קמפיין מוסתר
   *  הוא קמפיין לא פעיל, וזו אותה משמעות בדיוק.
   */
  if (!id) {
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!name || typeof body.active !== "boolean") {
      return NextResponse.json(
        { error: "צריך מזהה, או שם ומצב" },
        { status: 400 }
      );
    }

    const existing = await db.campaign
      .findUnique({ where: { name } })
      .catch(() => null);

    if (existing) {
      await db.campaign
        .update({ where: { id: existing.id }, data: { active: body.active } })
        .catch(() => null);
    } else {
      await db.campaign
        .create({ data: { name, active: body.active } })
        .catch(() => null);
    }

    clearChannelCache();
    return NextResponse.json({ ok: true });
  }

  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) {
    data.name = body.name.trim().slice(0, 120);
  }
  if (typeof body.active === "boolean") data.active = body.active;

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "לא נשלח מה לעדכן" }, { status: 400 });
  }

  await db.campaign.update({ where: { id }, data }).catch(() => null);
  clearChannelCache();
  return NextResponse.json({ ok: true });
}

/**
 * מחיקת קמפיין מוחקת את הערוצים שבו.
 *
 * לכן היא נחסמת כשיש לערוץ היסטוריה: כניסות ושליחות הן
 * הראיה שלך מול הקונה, ואסור שימחקו בלחיצה.
 */
export async function DELETE(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "חסר מזהה" }, { status: 400 });

  const channels = await db.channel
    .findMany({ where: { campaignId: id }, select: { id: true } })
    .catch(() => []);

  const used = await db.leadEntry
    .count({ where: { channelId: { in: channels.map((c) => c.id) } } })
    .catch(() => 0);

  if (used > 0) {
    return NextResponse.json(
      {
        error: `${used} כניסות שייכות לערוצים של הקמפיין הזה. כבה אותו במקום למחוק, כדי לא לאבד את ההיסטוריה.`,
      },
      { status: 400 }
    );
  }

  await db.campaign.delete({ where: { id } }).catch(() => null);
  clearChannelCache();
  return NextResponse.json({ ok: true });
}
