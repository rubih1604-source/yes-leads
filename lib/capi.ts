/**
 * ============================================================
 *  החזרת תוצאות לפייסבוק
 * ============================================================
 *
 *  **מה שזה עושה בשורה אחת:** אומר למטא מה קרה עם כל ליד
 *  שהיא שלחה, כדי שהיא תלמד להביא עוד כאלה שנסגרים.
 *
 *  ============================================================
 *   למה זה שווה כסף
 *  ============================================================
 *
 *  בלי זה פייסבוק יודעת דבר אחד בלבד: מישהו השאיר פרטים.
 *  היא לא יודעת אם הוא ענה לטלפון, אם הוא היה לקוח קיים,
 *  ואם הוא קנה. לכן היא מביאה עוד אנשים שמשאירים פרטים -
 *  וזה בדיוק לא מה שאתה צריך.
 *
 *  ברגע שהיא מקבלת בחזרה "זה נסגר" ו"זה היה לקוח קיים",
 *  היא מחפשת אנשים שדומים לראשונים ומפסיקה לחפש את
 *  השניים. זו הסיבה היחידה שהמודול הזה קיים.
 *
 *  ============================================================
 *   ארבעה שלבים, ולא ארבעה־עשר סטטוסים
 *  ============================================================
 *
 *  מטא לא מכתיבה שמות אירועים - **אנחנו קובעים אותם, והם
 *  נעולים לתמיד**: שינוי שם מאפס לה את הלמידה ומתחיל
 *  מהתחלה. לכן לא נשלחים הסטטוסים עצמם, אלא ארבעה שלבים
 *  שנגזרים מהם.
 *
 *  **המיפוי לא נכתב כאן מחדש.** הוא בדיוק הקוביות של
 *  מסך הלידים - `lead-buckets` - כי סיווג שני לאותו דבר
 *  מתחיל זהה ונפרד ממנו עם כל סטטוס שתוסיף. הוספת סטטוס
 *  סגירה חדש מתגלגלת לכאן מעצמה.
 *
 *  ============================================================
 *   מה שאין כאן בכוונה
 *  ============================================================
 *
 *  אין כאן מסד נתונים ואין כאן תור. המודול הזה בונה מטען
 *  ושולח אותו, וזה הכל - כדי שאפשר יהיה לבדוק אותו בלי
 *  מסד, וכדי שהתור ישב במקום אחד (`capi-queue`).
 */

/**
 * ============================================================
 *  למה אין כאן שום ייבוא של crypto
 * ============================================================
 *
 *  **בנייה שלמה נפלה ברנדר בגלל חמישה תווים.**
 *
 *  כאן היה `import { createHash } from "node:crypto"`. הוא
 *  עבר את כל הבדיקות המקומיות - הן רצות ישירות בנוד -
 *  ונפל רק בשלב שבו וובפאק של נקסט אורז את הקוד:
 *
 *      UnhandledSchemeError: Reading from "node:crypto"
 *      is not handled by plugins
 *
 *  הקובץ הזה נגרר אל חבילת המנוע דרך `rules`, ולכן הוא
 *  עובר דרך וובפאק ולא רץ כקוד נוד רגיל.
 *
 *  **התיקון הקל היה לכתוב `"crypto"` בלי הקידומת.** הוא
 *  כנראה היה עובד - אבל אף קובץ אחר בחבילת המנוע לא
 *  מייבא מודול של נוד, ולכן לא הייתה לי שום הוכחה. ניחוש
 *  שני באותו יום הוא לא בדיקה.
 *
 *  לכן התלות הוסרה לגמרי: `crypto.subtle` הוא תקן ווב
 *  שקיים בנוד, בדפדפן ובכל סביבת ריצה, הוא **גלובלי
 *  ולא ייבוא**, ולכן אין שום דבר שוובפאק צריך לפתור.
 *
 *  המחיר היחיד: הגיבוב אסינכרוני. זה כל ההבדל.
 */
import { fetchWithTimeout } from "./fetch-timeout";
import { bucketOf, type Bucket, type LeadLike } from "./lead-buckets";
import { DEFAULT_STATUSES, type StatusDef } from "./statuses";
import { waDigits } from "./phone";

/**
 * גרסת ה-API שמטא נתנה במסך ההטמעה.
 *
 * נעוצה בכוונה ולא "האחרונה": גרסה שמתקדמת מעצמה היא
 * שינוי התנהגות שלא ביקשת, ביום שלא בחרת.
 */
export const CAPI_VERSION = "v27.0";

export const GRAPH_BASE = "https://graph.facebook.com";

/**
 * ============================================================
 *  שמות האירועים
 * ============================================================
 *
 *  **אסור לשנות את השמות האלה.** בפייסבוק בוחרים את
 *  `Converted` כאירוע שהקמפיין מתכוון אליו, והלמידה
 *  נצברת על השם. שם חדש = אירוע חדש לגמרי בעיניה, בלי
 *  היסטוריה.
 */
export const STAGES: Record<Bucket, { event: string; label: string }> = {
  relevant: { event: "Lead", label: "ליד נכנס" },
  working: { event: "QualifiedLead", label: "שיחה אמיתית" },
  won: { event: "Converted", label: "סגירה" },
  out: { event: "Disqualified", label: "לא רלוונטי" },
};

export const STAGE_ORDER: Bucket[] = ["relevant", "working", "won", "out"];

/**
 * ============================================================
 *  סטטוסים שמטא מקבלת עליהם המרה, גם אם אצלך הם לא
 * ============================================================
 *
 *  **זו היציאה היחידה שבה השלב של מטא נפרד מהקובייה שלך,
 *  והיא מכוונת.**
 *
 *  ליד שנסגר אצל משווק אחר הוא כישלון שלך ולכן הוא לא
 *  סגירה במספרים שלך - אבל מבחינת פייסבוק הוא הצלחה
 *  מושלמת: האדם הזה הוכיח שהוא קונה טלוויזיה ואינטרנט.
 *  זה בדיוק מי שאתה רוצה שהיא תמשיך להביא, ואתה תילחם
 *  על החלק שלך מהם.
 *
 *  אילו הוא היה נשלח כ"לא רלוונטי", היינו מלמדים את מטא
 *  להפסיק לחפש קונים - ההפך הגמור ממה שצריך.
 *
 *  **זו רשימה מפורשת בשם ולא דגל בקטגוריה**, כמו
 *  `OUT_OVERRIDE` בקוביות: חריג שכתוב בשמו קל לראות
 *  ולבדוק, וקשה לשנות בטעות.
 */
const CONVERTED_OVERRIDE = new Set(["נסגר אצל משווק אחר"]);

/** מהסטטוס של הליד אל השלב שמטא מקבלת */
export function stageOf(
  lead: LeadLike,
  statuses: StatusDef[] = DEFAULT_STATUSES
): { bucket: Bucket; event: string; label: string } {
  const bucket = bucketOf(lead, statuses);

  if (CONVERTED_OVERRIDE.has(lead.status)) {
    /**
     * הקובייה נשארת מה שהיא - המספרים שלך לא זזים. רק
     * מה שיוצא למטא משתנה.
     */
    return { bucket, ...STAGES.won };
  }

  return { bucket, ...STAGES[bucket] };
}

/** מהשם שנשלח חזרה אל התווית בעברית, לתצוגה במסך */
export function stageLabel(event: string): string {
  for (const stage of Object.values(STAGES)) {
    if (stage.event === event) return stage.label;
  }
  return event;
}

/* ============================================================
 *  גיבוב פרטי הלקוח
 * ========================================================= */

/**
 * מטא מקבלת מייל וטלפון **מגובבים בלבד**, ולכן שום פרט
 * מזהה של לקוח לא יוצא מהמערכת בטקסט גלוי.
 *
 * הגיבוב רגיש לצורה: "A@B.com " ו-"a@b.com" מייצרים שני
 * גיבובים שונים, והשני פשוט לא יימצא אצלה. לכן הנרמול
 * קודם לגיבוב תמיד.
 */
export async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);

  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashEmail(
  email: string | null | undefined
): Promise<string | null> {
  const clean = (email ?? "").trim().toLowerCase();
  if (!clean || !clean.includes("@")) return null;
  return sha256(clean);
}

/**
 * הטלפון נשלח כספרות בינלאומיות בלי פלוס ובלי אפס מוביל:
 * 972521234567. זו בדיוק הצורה ש-`waDigits` כבר מייצר,
 * ולכן אין כאן מנרמל שני שיתחיל זהה ויסטה ממנו.
 */
export async function hashPhone(
  phone: string | null | undefined
): Promise<string | null> {
  const digits = waDigits(phone);
  if (digits.length < 9) return null;
  return sha256(digits);
}

export async function hashName(
  name: string | null | undefined
): Promise<string | null> {
  const clean = (name ?? "").trim().toLowerCase();
  if (!clean) return null;
  return sha256(clean);
}

/* ============================================================
 *  מזהה הליד של מטא
 * ========================================================= */

/**
 * ============================================================
 *  המזהה נשלח כמחרוזת, ולעולם לא כמספר
 * ============================================================
 *
 *  **זה נראה כמו קוסמטיקה, וזה לא.**
 *
 *  מזהה ליד של מטא הוא 15 עד 17 ספרות. המספר השלם הגדול
 *  ביותר שג׳אווהסקריפט שומר במדויק הוא בן 16 ספרות.
 *  מזהה בן 17 ספרות שעובר דרך `Number` **מאבד את הספרות
 *  האחרונות בשקט** - בלי שגיאה, בלי אזהרה - ומטא דוחה
 *  אותו כמזהה לא קיים.
 *
 *  התוצאה הייתה בדיוק התסמין המוכר: חלק מהלידים נשלחים
 *  וחלק לא, בלי שום היגיון גלוי. לכן מחרוזת, תמיד.
 */
export function cleanLeadId(value: unknown): string | null {
  if (typeof value === "number") {
    /** מספר שכבר עבר דרך JSON אולי כבר מעוות - עדיין עדיף מכלום */
    const text = String(value);
    return /^\d{10,20}$/.test(text) ? text : null;
  }

  const text = String(value ?? "").trim();
  return /^\d{10,20}$/.test(text) ? text : null;
}

/** המזהה שמטא נתנה, מתוך השדות הנוספים של הליד */
export function leadIdFromExtra(extra: unknown): string | null {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;
  const fields = extra as Record<string, unknown>;
  return cleanLeadId(fields.fb_leadid);
}

/* ============================================================
 *  המטען
 * ========================================================= */

export type CapiPerson = {
  phone?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  fbLeadId: string;
};

export type CapiEventBody = {
  event_name: string;
  event_time: number;
  action_source: "system_generated";
  user_data: Record<string, unknown>;
  custom_data: Record<string, unknown>;
};

/** השם שמטא מציגה כמקור הליד. זה אנחנו. */
export const LEAD_EVENT_SOURCE = "yes leads CRM";

/**
 * ============================================================
 *  חלון שבעת הימים
 * ============================================================
 *
 *  מטא דוחה אירוע שזמנו ישן מ-7 ימים, ודוחה אירוע שזמנו
 *  **לפני** שהליד נולד. שתי הדחיות חוזרות כשגיאה כללית
 *  שקשה לפענח, ולכן הגבול נאכף כאן מראש.
 */
export const MAX_AGE_DAYS = 7;

export function eventTimeFor(at: Date, leadCreatedAt?: Date | null): number {
  const seconds = Math.floor(at.getTime() / 1000);

  if (leadCreatedAt) {
    const born = Math.floor(leadCreatedAt.getTime() / 1000);
    /** שנייה אחרי הלידה, אם במקרה נרשמו באותה שנייה */
    if (seconds <= born) return born + 1;
  }

  return seconds;
}

export function tooOld(at: Date, now: Date = new Date()): boolean {
  return now.getTime() - at.getTime() > MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

export async function buildCapiEvent(args: {
  eventName: string;
  at: Date;
  person: CapiPerson;
  leadCreatedAt?: Date | null;
}): Promise<CapiEventBody> {
  const user_data: Record<string, unknown> = {
    /** מחרוזת, לא מספר. ראה ההסבר למעלה. */
    lead_id: args.person.fbLeadId,
  };

  const [em, ph, fn, ln] = await Promise.all([
    hashEmail(args.person.email),
    hashPhone(args.person.phone),
    hashName(args.person.firstName),
    hashName(args.person.lastName),
  ]);

  if (em) user_data.em = [em];
  if (ph) user_data.ph = [ph];
  if (fn) user_data.fn = [fn];
  if (ln) user_data.ln = [ln];

  return {
    event_name: args.eventName,
    event_time: eventTimeFor(args.at, args.leadCreatedAt),
    action_source: "system_generated",
    user_data,
    /**
     * **בלי שני השדות האלה האירוע לא נספר כלל.**
     * מטא כותבת את זה במפורש: אירוע בלי `event_source`
     * ו-`lead_event_source` מתקבל בהצלחה ופשוט לא נרשם
     * כאירוע של המרות לידים. כלומר כישלון שנראה כמו הצלחה.
     */
    custom_data: {
      event_source: "crm",
      lead_event_source: LEAD_EVENT_SOURCE,
    },
  };
}

/* ============================================================
 *  ההגדרה והשליחה
 * ========================================================= */

export type CapiConfig = {
  pixelId: string;
  token: string;
  configured: boolean;
};

export function capiConfig(
  env: Record<string, string | undefined> = process.env
): CapiConfig {
  /**
   * שני הצדדים נחתכים. רווח נסתר בסוף טוקן שהודבק הוא
   * בדיוק מה שהפיל כאן בעבר את הקרון, והכישלון נראה
   * כמו טוקן שגוי שאי אפשר להחליף.
   */
  const pixelId = (env.FB_PIXEL_ID ?? "").trim();
  const token = (env.FB_CAPI_TOKEN ?? "").trim();

  return { pixelId, token, configured: Boolean(pixelId && token) };
}

export function capiUrl(pixelId: string): string {
  return `${GRAPH_BASE}/${CAPI_VERSION}/${pixelId}/events`;
}

export type CapiSendResult = {
  ok: boolean;
  httpStatus: number;
  /** כמה אירועים מטא אישרה שקלטה */
  received: number;
  error: string | null;
  response: string;
};

/**
 * ============================================================
 *  למה "200" לא מספיק
 * ============================================================
 *
 *  מטא מחזירה 200 גם כשהיא קלטה אפס אירועים. התשובה
 *  מכילה `events_received`, וזה המספר היחיד שאומר משהו.
 *  בדיקה לפי קוד HTTP בלבד הייתה מדווחת "נשלח" על אירוע
 *  שנזרק - שוב, כישלון שנראה כמו הצלחה.
 */
export function readCapiResponse(
  httpStatus: number,
  body: string
): CapiSendResult {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const received =
    typeof parsed.events_received === "number" ? parsed.events_received : 0;

  if (httpStatus >= 200 && httpStatus < 300 && received > 0) {
    return { ok: true, httpStatus, received, error: null, response: body.slice(0, 400) };
  }

  const err =
    parsed.error && typeof parsed.error === "object"
      ? (parsed.error as Record<string, unknown>)
      : null;

  const message =
    (typeof err?.error_user_msg === "string" && err.error_user_msg) ||
    (typeof err?.message === "string" && err.message) ||
    (httpStatus >= 200 && httpStatus < 300
      ? "מטא ענתה בסדר אבל לא קלטה אף אירוע"
      : `מטא החזירה ${httpStatus}`);

  return {
    ok: false,
    httpStatus,
    received,
    error: String(message).slice(0, 300),
    response: body.slice(0, 400),
  };
}

/**
 * ============================================================
 *  גוף הבקשה, בדיוק כפי שמטא מתעדת אותו
 * ============================================================
 *
 *  **מופרד מהשליחה כדי שאפשר יהיה לבדוק אותו בלי רשת.**
 *  שדה חסר כאן אינו שגיאה: מטא עונה 200 ופשוט לא רושמת
 *  את האירוע, ולכן אין שום דרך לגלות את זה בזמן אמת.
 *  הצורה נבדקת בבדיקות, ולא נבדקת בייצור.
 */
export function capiRequestBody(
  events: CapiEventBody[],
  token: string,
  testEventCode?: string | null
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    data: events,
    access_token: token,
  };

  /**
   * קוד בדיקה שולח את האירוע ל"אירועי בדיקה" במנהל
   * האירועים במקום לנתונים האמיתיים. ככה אפשר לוודא
   * שהחיבור חי בלי ללכלך את הלמידה.
   */
  const code = testEventCode?.trim();
  if (code) body.test_event_code = code;

  return body;
}

/**
 * שולח אצווה אחת. מטא מקבלת עד 1000 אירועים בבקשה,
 * ואנחנו שולחים הרבה פחות - אירוע אחד לרוב.
 */
export async function sendCapiBatch(
  events: CapiEventBody[],
  options: { testEventCode?: string | null; config?: CapiConfig } = {}
): Promise<CapiSendResult> {
  const config = options.config ?? capiConfig();

  if (!config.configured) {
    return {
      ok: false,
      httpStatus: 0,
      received: 0,
      error: "חסרים FB_PIXEL_ID או FB_CAPI_TOKEN",
      response: "",
    };
  }

  if (events.length === 0) {
    return { ok: false, httpStatus: 0, received: 0, error: "אין מה לשלוח", response: "" };
  }

  const body = capiRequestBody(events, config.token, options.testEventCode);

  let httpStatus = 0;
  let text = "";

  try {
    const response = await fetchWithTimeout(capiUrl(config.pixelId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      timeoutMs: 15_000,
    });

    httpStatus = response.status;
    text = await response.text().catch(() => "");
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      received: 0,
      error: err instanceof Error ? err.message.slice(0, 200) : "שגיאת רשת",
      response: "",
    };
  }

  return readCapiResponse(httpStatus, text);
}

/**
 * ============================================================
 *  כשל שאין טעם לנסות שוב
 * ============================================================
 *
 *  **ההפרדה הזו היא מה שמונע שני כשלים הפוכים.** בלי
 *  ניסיון חוזר, תקלת רשת של שנייה מוחקת סגירה מהלמידה
 *  של מטא לתמיד. עם ניסיון חוזר על הכל, טוקן שפג תוקפו
 *  מייצר אלף ניסיונות כושלים שמסתירים את הסיבה האמיתית.
 *
 *  טוקן פסול, מזהה ליד שמטא לא מכירה ואירוע ישן מדי -
 *  כל אלה לא ישתנו בעוד חמש דקות.
 */
const PERMANENT_CAPI = [
  "access token",
  "אסימון",
  "lead_id",
  "lead id",
  "event_time",
  "Invalid parameter",
  "פרמטר",
  "expired",
  "Unsupported",
];

export function isPermanentCapiError(
  error: string | null | undefined,
  httpStatus = 0
): boolean {
  /** 401 ו-403 הם תמיד הרשאה, ולא תקלה חולפת */
  if (httpStatus === 401 || httpStatus === 403) return true;

  const text = (error ?? "").toLowerCase();
  if (!text) return false;

  return PERMANENT_CAPI.some((needle) => text.includes(needle.toLowerCase()));
}

/* ============================================================
 *  מה לא חוזר על עצמו
 * ========================================================= */

/**
 * ============================================================
 *  אותו שלב פעמיים הוא רעש, לא מידע
 * ============================================================
 *
 *  ליד שעובר "אין מענה" ואז "אין מענה לאחר הצעת מחיר"
 *  נשאר באותו שלב - רלוונטי. שליחת `Lead` בכל שינוי כזה
 *  הייתה מציפה את מטא באותו אירוע חמש פעמים על אדם אחד,
 *  ומעוותת לה את הספירה.
 *
 *  לכן נשלח רק **מעבר** בין שלבים. חזרה לשלב קודם כן
 *  נשלחת: ליד שנסגר ואז התברר כלקוח קיים הוא מידע אמיתי
 *  ששווה למטא.
 */
export function shouldSend(
  nextEvent: string,
  lastEventSent: string | null | undefined
): { send: boolean; reason: string } {
  if (!lastEventSent) {
    return { send: true, reason: "האירוע הראשון על הליד הזה" };
  }

  if (lastEventSent === nextEvent) {
    return {
      send: false,
      reason: `השלב לא השתנה - מטא כבר יודעת "${stageLabel(nextEvent)}"`,
    };
  }

  return {
    send: true,
    reason: `מעבר מ"${stageLabel(lastEventSent)}" ל"${stageLabel(nextEvent)}"`,
  };
}
