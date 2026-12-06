import { NextResponse } from "next/server";
import { runDueJobs } from "@/lib/runner";
import { isLoggedIn } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * מריץ את המשימות שהגיע זמנן.
 * נקרא אוטומטית מתוך השרת כל 5 דקות, ואפשר גם לקרוא לו ידנית
 * עם הטוקן - שימושי לבדיקה ולשירות תזמון חיצוני.
 */
async function handle(request: Request) {
  const url = new URL(request.url);
  /**
   * ============================================================
   *  רווחים מנוקים משני הצדדים
   * ============================================================
   *
   *  **הבאג שהשורות האלה מתקנות.**
   *
   *  ההשוואה כאן הייתה על הערך הגולמי, בעוד שכל שאר
   *  המערכת מנקה רווחים. רווח או שורה חדשה בסוף הערך
   *  בהגדרות השרת - משהו שאי אפשר לראות על המסך -
   *  גרם לכישלון **קבוע**.
   *
   *  וזה הפך את זה לבלתי אפשרי לאבחון: כל ניסיון לייצר
   *  טוקן חדש נכשל בדיוק אותו דבר, כי הבעיה מעולם לא
   *  הייתה בערך עצמו.
   */
  const token = (url.searchParams.get("token") ?? "").trim();
  const expected = (process.env.CRON_SECRET ?? "").trim();

  const authorized =
    isLoggedIn() || (expected ? token === expected : false);

  if (!authorized) {
    /**
     * ============================================================
     *  השגיאה אומרת מה חסר, בלי לחשוף כלום
     * ============================================================
     *
     *  **"unauthorized" לבד הפך את זה לניחושים.** יש שתי
     *  סיבות שונות לגמרי לאותה תשובה: אין בכלל משתנה
     *  בשרת, או שהטוקן שנשלח לא תואם. הטיפול בכל אחת
     *  מהן אחר, ובלי לדעת איזו מהן - בודקים באפלה.
     *
     *  **אף ערך לא נחשף כאן.** רק האורך והאם הוגדר
     *  בכלל - מספיק כדי לדעת לאן ללכת, ולא מספיק כדי
     *  לשחזר שום דבר.
     */
    return NextResponse.json(
      {
        error: "unauthorized",
        סיבה: !expected
          ? "לא מוגדר CRON_SECRET בשרת. רנדר → Environment → הוסף משתנה בשם CRON_SECRET, ואז המתן שהבנייה תסתיים."
          : !token
            ? "לא נשלח טוקן בכתובת. צריך ?token=... בסוף."
            : `הטוקן שנשלח אינו תואם. נשלחו ${token.length} תווים, בשרת מוגדרים ${expected.length}.`,
      },
      { status: 401 }
    );
  }

  const summary = await runDueJobs();
  return NextResponse.json({ ok: true, ...summary });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
