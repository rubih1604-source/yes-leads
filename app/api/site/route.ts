import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isLoggedIn } from "@/lib/auth";
import { DEFAULT_SITE_TREE } from "@/lib/site-routing";

export const dynamic = "force-dynamic";

/**
 * ============================================================
 *  הקטגוריות, החברות והיעדים
 * ============================================================
 *
 *  **היעד עצמו לא נשמר כאן.** החברה מצביעה על קונה קיים,
 *  ושם כבר יושבים הכתובת, הטוקן ומיפוי השדות. זה מה
 *  שמונע מנגנון שליחה שני, וזה גם מה שהופך את "שכפל
 *  לכל הקטגוריות" לפעולה זולה: היא לא מעתיקה הגדרות,
 *  היא מצביעה על אותו קונה.
 */

/**
 * זריעה ראשונה, פעם אחת בלבד.
 *
 * **ברירת מחדל ולא קוד קשיח.** אחרי הזריעה הכל ניתן
 * לעריכה, מחיקה והוספה מהמסך - מי שיקבל את המערכת יכול
 * למחוק את הכל ולבנות את הרשימה שלו.
 */
async function seedOnce() {
  const count = await db.siteCategory.count().catch(() => 1);
  if (count > 0) return;

  for (const [i, cat] of DEFAULT_SITE_TREE.entries()) {
    await db.siteCategory
      .create({
        data: {
          name: cat.name,
          slug: cat.slug,
          sortOrder: i,
          companies: {
            create: cat.companies.map((name, j) => ({
              name,
              sortOrder: j,
            })),
          },
        },
      })
      .catch(() => null);
  }
}

export async function GET() {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  await seedOnce();

  const [categories, buyers, settings] = await Promise.all([
    db.siteCategory
      .findMany({
        orderBy: { sortOrder: "asc" },
        include: {
          companies: {
            orderBy: { sortOrder: "asc" },
            include: { buyer: { select: { id: true, name: true, webhookUrl: true, sendEnabled: true } } },
          },
        },
      })
      .catch(() => []),
    db.leadBuyer
      .findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, webhookUrl: true, sendEnabled: true },
      })
      .catch(() => []),
    db.settings.findFirst().catch(() => null),
  ]);

  return NextResponse.json({
    siteName: settings?.siteName?.trim() || "האתר",
    tokenSet: Boolean((process.env.SITE_WEBHOOK_TOKEN ?? "").trim()),
    categories,
    buyers,
  });
}

type Body = {
  action?: string;
  categoryId?: string;
  companyId?: string;
  buyerId?: string | null;
  name?: string;
  slug?: string;
  aliases?: string;
  active?: boolean;
  siteName?: string;
  /** שכפול: לאילו קטגוריות להעתיק את היעד */
  toCategoryIds?: string[];
};

export async function POST(request: Request) {
  if (!isLoggedIn()) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Body;

  switch (body.action) {
    /* ---------- שם האתר ---------- */
    case "site_name": {
      const name = (body.siteName ?? "").trim();
      if (!name) {
        return NextResponse.json({ error: "צריך שם" }, { status: 400 });
      }

      const row = await db.settings.findFirst().catch(() => null);
      if (row) {
        await db.settings.update({
          where: { id: row.id },
          data: { siteName: name },
        });
      }

      return NextResponse.json({ ok: true });
    }

    /* ---------- חיבור חברה ליעד ---------- */
    case "set_buyer": {
      if (!body.companyId) {
        return NextResponse.json({ error: "חסרה חברה" }, { status: 400 });
      }

      await db.siteCompany.update({
        where: { id: body.companyId },
        data: { buyerId: body.buyerId || null },
      });

      return NextResponse.json({ ok: true });
    }

    /* ---------- שכפול היעד ---------- */
    case "duplicate": {
      /**
       * **לא מעתיק הגדרות - מצביע על אותו קונה.**
       *
       * לכן שינוי אחד בכתובת של הקונה מתעדכן בכל
       * המקומות, ואין עותקים שמתחילים זהים ונפרדים.
       */
      if (!body.companyId) {
        return NextResponse.json({ error: "חסרה חברה" }, { status: 400 });
      }

      const source = await db.siteCompany
        .findUnique({ where: { id: body.companyId } })
        .catch(() => null);

      if (!source?.buyerId) {
        return NextResponse.json(
          { error: "אין יעד לשכפל" },
          { status: 400 }
        );
      }

      const targets = (body.toCategoryIds ?? []).filter(Boolean);

      if (targets.length === 0) {
        return NextResponse.json(
          { error: "לא נבחרה אף קטגוריה" },
          { status: 400 }
        );
      }

      const result = await db.siteCompany.updateMany({
        where: { categoryId: { in: targets }, active: true },
        data: { buyerId: source.buyerId },
      });

      return NextResponse.json({ ok: true, changed: result.count });
    }

    /* ---------- עריכת חברה ---------- */
    case "company": {
      const name = (body.name ?? "").trim();

      if (body.companyId) {
        await db.siteCompany.update({
          where: { id: body.companyId },
          data: {
            ...(name ? { name } : {}),
            ...(body.aliases !== undefined
              ? { aliases: body.aliases.trim() || null }
              : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          },
        });
        return NextResponse.json({ ok: true });
      }

      if (!body.categoryId || !name) {
        return NextResponse.json(
          { error: "צריך קטגוריה ושם" },
          { status: 400 }
        );
      }

      const last = await db.siteCompany
        .findFirst({
          where: { categoryId: body.categoryId },
          orderBy: { sortOrder: "desc" },
          select: { sortOrder: true },
        })
        .catch(() => null);

      await db.siteCompany.create({
        data: {
          categoryId: body.categoryId,
          name,
          aliases: body.aliases?.trim() || null,
          sortOrder: (last?.sortOrder ?? 0) + 1,
        },
      });

      return NextResponse.json({ ok: true });
    }

    /* ---------- עריכת קטגוריה ---------- */
    case "category": {
      const name = (body.name ?? "").trim();
      const slug = (body.slug ?? "").trim();

      if (body.categoryId) {
        await db.siteCategory.update({
          where: { id: body.categoryId },
          data: {
            ...(name ? { name } : {}),
            ...(slug ? { slug } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          },
        });
        return NextResponse.json({ ok: true });
      }

      if (!name) {
        return NextResponse.json({ error: "צריך שם" }, { status: 400 });
      }

      const last = await db.siteCategory
        .findFirst({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true } })
        .catch(() => null);

      await db.siteCategory.create({
        data: {
          name,
          slug: slug || name,
          sortOrder: (last?.sortOrder ?? 0) + 1,
        },
      });

      return NextResponse.json({ ok: true });
    }

    /* ---------- מחיקה ---------- */
    case "delete_company": {
      if (!body.companyId) {
        return NextResponse.json({ error: "חסרה חברה" }, { status: 400 });
      }
      await db.siteCompany.delete({ where: { id: body.companyId } });
      return NextResponse.json({ ok: true });
    }

    default:
      return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
  }
}
