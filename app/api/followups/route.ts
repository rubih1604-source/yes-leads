import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import { isKnownStatus } from "@/lib/status-store";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  שמירת הודעות אוטומטיות
 * ============================================================
 *
 *  **השרת לא סומך על המסך, והוא זה שמונע את הבאג.**
 *
 *  מה ששבר את המערכת הישנה היה חוק שהצביע על סטטוס או
 *  תבנית שלא קיימים: שום הודעה לא יצאה, ולא הייתה שום
 *  שגיאה. המסך החדש מציע רק ערכים אמיתיים, אבל מסך הוא
 *  לא הגנה - בקשה אפשר לשלוח גם בלעדיו.
 *
 *  לכן שתי הבדיקות האלה חיות כאן, ולא בדפדפן.
 */

type Body = {
  action?: string;
  id?: string;
  status?: string;
  templateName?: string;
  delayMinutes?: number;
  active?: boolean;
};

export async function POST(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Body;

  /* ---------- כיבוי והדלקה ---------- */
  if (body.action === "toggle" && body.id) {
    const rule = await db.rule
      .findUnique({ where: { id: body.id }, select: { active: true } })
      .catch(() => null);

    if (!rule) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });

    await db.rule.update({
      where: { id: body.id },
      data: { active: !rule.active },
    });

    return NextResponse.json({ ok: true, active: !rule.active });
  }

  /* ---------- מחיקה ---------- */
  if (body.action === "delete" && body.id) {
    await db.rule.delete({ where: { id: body.id } }).catch(() => null);
    return NextResponse.json({ ok: true });
  }

  const delay = Number(body.delayMinutes);

  if (!Number.isFinite(delay) || delay < 0 || delay > 60 * 24 * 365) {
    return NextResponse.json({ error: "זמן לא תקין" }, { status: 400 });
  }

  /* ---------- עדכון שלב קיים ---------- */
  if (body.action === "update" && body.id) {
    if (body.templateName && !(await templateExists(body.templateName))) {
      return NextResponse.json(
        { error: `התבנית "${body.templateName}" לא קיימת` },
        { status: 400 }
      );
    }

    await db.rule.update({
      where: { id: body.id },
      data: {
        delayMinutes: Math.round(delay),
        ...(body.templateName ? { templateName: body.templateName } : {}),
      },
    });

    return NextResponse.json({ ok: true });
  }

  /* ---------- הוספת שלב ---------- */
  if (body.action === "create") {
    const status = (body.status ?? "").trim();
    const templateName = (body.templateName ?? "").trim();

    /**
     * **הבדיקה הזו היא כל ההבדל.** חוק שמצביע על סטטוס
     * שלא קיים לא יורה לעולם, בלי שום שגיאה - וזה בדיוק
     * מה שקרה במערכת הישנה.
     */
    if (!status || !(await isKnownStatus(status))) {
      return NextResponse.json(
        { error: `הסטטוס "${status}" לא קיים` },
        { status: 400 }
      );
    }

    if (!templateName || !(await templateExists(templateName))) {
      return NextResponse.json(
        { error: `התבנית "${templateName}" לא קיימת` },
        { status: 400 }
      );
    }

    /**
     * ============================================================
     *  מספר השלב נלקח מעל הקיים, ולא מחושב מחדש
     * ============================================================
     *
     *  `stepIndex` ייחודי לכל סטטוס, והוא משותף גם
     *  להתראות ולהעברות הסטטוס שחיות במסך החוקים.
     *  מספור מחדש היה דורס אותן בשקט.
     *
     *  הסדר שאתה רואה נגזר מהזמן, לא מהמספר הזה.
     */
    const last = await db.rule
      .findFirst({
        where: { triggerStatus: status },
        orderBy: { stepIndex: "desc" },
        select: { stepIndex: true },
      })
      .catch(() => null);

    const created = await db.rule
      .create({
        data: {
          triggerStatus: status,
          stepIndex: (last?.stepIndex ?? 0) + 1,
          delayMinutes: Math.round(delay),
          action: "send_template",
          templateName,
          active: true,
        },
      })
      .catch(() => null);

    if (!created) {
      return NextResponse.json({ error: "השמירה נכשלה" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id: created.id });
  }

  return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
}

async function templateExists(name: string): Promise<boolean> {
  const row = await db.template
    .findUnique({ where: { name }, select: { name: true } })
    .catch(() => null);

  return Boolean(row);
}
