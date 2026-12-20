/**
 * ============================================================
 *  החזרת תוצאות לפייסבוק
 * ============================================================
 *
 *  **שלוש נקודות כאן שוות כסף אמיתי, ולכן נבדקות בשמן:**
 *
 *  1. מזהה ליד בן 17 ספרות חייב לצאת כמחרוזת. כמספר הוא
 *     מתעוות בשקט ומטא דוחה אותו - חלק מהלידים "פשוט לא
 *     נשלחים", בלי שום היגיון גלוי.
 *  2. כל סטטוס בקטגוריית סגירות חייב להגיע כ-Converted,
 *     גם ממיר אחד וגם שני ממירים וגם כל מה שיתווסף.
 *  3. תשובת 200 שבה מטא קלטה אפס אירועים היא כישלון, ולא
 *     הצלחה.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  CAPI_VERSION,
  STAGES,
  buildCapiEvent,
  capiConfig,
  capiRequestBody,
  capiUrl,
  cleanLeadId,
  eventTimeFor,
  hashEmail,
  hashPhone,
  isPermanentCapiError,
  leadIdFromExtra,
  readCapiResponse,
  sha256,
  shouldSend,
  stageLabel,
  stageOf,
  tooOld,
} from "../lib/capi";
import { bucketOf } from "../lib/lead-buckets";
import {
  CAT_CLOSED,
  CAT_LOST,
  DEFAULT_STATUSES,
  type StatusDef,
} from "../lib/statuses";

let passed = 0;
let failed = 0;

/**
 * ============================================================
 *  הבדיקות נצברות ורצות בסוף, אחת אחרי השנייה
 * ============================================================
 *
 *  **למה לא פשוט לקרוא לפונקציה ישר.** הגיבוב עבר
 *  ל-`crypto.subtle`, שהוא אסינכרוני, והקובץ הזה רץ
 *  כ-CommonJS - שם אין `await` ברמה העליונה.
 *
 *  לכן כל בדיקה נרשמת לרשימה, והתור רץ בסוף לפי הסדר. גם
 *  כותרות הקטעים נרשמות לתור, אחרת כולן היו מודפסות
 *  לפני התוצאה הראשונה והפלט היה מתערבב.
 */
const steps: Array<() => void | Promise<void>> = [];

function section(title: string) {
  steps.push(() => console.log(`\n${title}`));
}

function test(name: string, fn: () => void | Promise<void>) {
  steps.push(async () => {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failed++;
      console.error(`  ✗ ${name}`);
      console.error("     " + (err instanceof Error ? err.message : String(err)));
    }
  });
}

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

/* ============================================================
 *  1. מזהה הליד
 * ========================================================= */
section("מזהה הליד של מטא");

test("**מזהה בן 17 ספרות נשאר שלם ולא הופך למספר**", async () => {
  /**
   * זו הבדיקה החשובה ביותר בקובץ. 17 ספרות חורגות מהטווח
   * המדויק של מספר בג'אווהסקריפט, ולכן המרה למספר מוחקת
   * את הספרות האחרונות **בלי שגיאה**.
   */
  const id = "12345678901234567"; // 17 ספרות
  assert.equal(id.length, 17);

  const cleaned = cleanLeadId(id);
  assert.equal(cleaned, id, "המזהה השתנה");

  const event = await buildCapiEvent({
    eventName: "Converted",
    at: new Date("2026-12-15T10:00:00Z"),
    person: { fbLeadId: cleaned as string, phone: "0521234567" },
  });

  assert.equal(typeof event.user_data.lead_id, "string", "נשלח כמספר");
  assert.equal(event.user_data.lead_id, id);

  /** והמבחן האמיתי: אחרי מעבר דרך JSON */
  const round = JSON.parse(JSON.stringify(event));
  assert.equal(round.user_data.lead_id, id, "המזהה התעוות ב-JSON");

  /** להמחשה: מה שהיה קורה דרך מספר */
  assert.notEqual(String(Number(id)), id, "הדוגמה כבר לא מדגימה את הסכנה");
});

test("מזהה פסול לא עובר", () => {
  assert.equal(cleanLeadId(""), null);
  assert.equal(cleanLeadId(null), null);
  assert.equal(cleanLeadId("abc"), null);
  assert.equal(cleanLeadId("123"), null, "קצר מדי");
  assert.equal(cleanLeadId("12345678901234"), "12345678901234");
});

test("המזהה נמשך מהשדות הנוספים של הליד", () => {
  assert.equal(
    leadIdFromExtra({ fb_leadid: "1139510082091369" }),
    "1139510082091369"
  );
  assert.equal(leadIdFromExtra({ other: "x" }), null);
  assert.equal(leadIdFromExtra(null), null);
  assert.equal(leadIdFromExtra("לא אובייקט"), null);
});

/* ============================================================
 *  2. מיפוי השלבים
 * ========================================================= */
section("איזה שלב נשלח לכל סטטוס");

test("ארבעת השלבים ממופים כמו שסוכם", () => {
  const expected: Record<string, string> = {
    "חדש": "Lead",
    "אין מענה": "Lead",
    "אין מענה לאחר הצעת מחיר": "Lead",
    "אין מענה 2": "Disqualified",
    "קיבל הצעה/פולואפ": "QualifiedLead",
    "נשלחה הצעת מחיר": "QualifiedLead",
    "שיחת המשך": "QualifiedLead",
    "מבצע חדש": "QualifiedLead",
    "לא מעוניין": "Disqualified",
    "לא מעוניין/אין מענה הודעה": "Disqualified",
    "לקוח קיים": "Disqualified",
    "נסגר דאבל יס": "Converted",
    "נסגר רק יס": "Converted",
    "נסגר דאבל סטינג": "Converted",
    /** קנה, אבל לא ממך - ולמטא זו בכל זאת המרה */
    "נסגר אצל משווק אחר": "Converted",
  };

  for (const def of DEFAULT_STATUSES) {
    assert.ok(expected[def.name], `הסטטוס "${def.name}" לא נבדק`);
    assert.equal(
      stageOf({ status: def.name }).event,
      expected[def.name],
      `"${def.name}" נשלח כשלב הלא נכון`
    );
  }
});

test("**כל סטטוס בקטגוריית סגירות הוא סגירה, גם בלי הסימון**", () => {
  /**
   * ממיר אחד, שני ממירים, וכל סטטוס סגירה עתידי. מי
   * ששכח לסמן את תיבת "סגירה" היה מגלה שהמכירה נשלחה
   * למטא כליד רגיל - כלומר פייסבוק למדה שהוא לא שווה
   * כלום.
   */
  const custom: StatusDef[] = [
    ...DEFAULT_STATUSES,
    { name: "נסגר ממיר אחד", color: "#000", category: CAT_CLOSED },
    { name: "נסגר 2 ממירים", color: "#000", category: CAT_CLOSED },
    { name: "נסגר 3 ממירים ומעלה", color: "#000", category: CAT_CLOSED },
  ];

  for (const name of ["נסגר ממיר אחד", "נסגר 2 ממירים", "נסגר 3 ממירים ומעלה"]) {
    assert.equal(bucketOf({ status: name }, custom), "won", `${name} לא נספר כסגירה`);
    assert.equal(
      stageOf({ status: name }, custom).event,
      "Converted",
      `${name} לא נשלח כהמרה`
    );
  }
});

test("**נסגר אצל משווק אחר: המרה אצל מטא, לא סגירה אצלך**", () => {
  /**
   * ============================================================
   *  שתי אמיתות שונות על אותו ליד, וזה בכוונה
   * ============================================================
   *
   *  הליד הזה קנה - לא ממך. לכן:
   *
   *  - **במספרים שלך הוא לא סגירה.** אילו היה, אחוז
   *    הסגירה היה מתנפח בעסקאות שהלכו למתחרה.
   *  - **וגם לא "לא רלוונטי".** הקבוצה הזו מוחקת אותו
   *    מהמכנה, והיה **מעלה** לך את האחוז בדיוק כמו
   *    סגירה. שקר בכיוון ההפוך.
   *  - **אבל למטא הוא נשלח כהמרה**, כי מבחינתה זה בדיוק
   *    האדם שכדאי להמשיך להביא.
   */
  const lead = { status: "נסגר אצל משווק אחר" };

  assert.equal(bucketOf(lead), "relevant", "יצא מהמכנה ועיוות את האחוז");
  assert.notEqual(bucketOf(lead), "won", "נספר כסגירה שלך");
  assert.equal(stageOf(lead).event, "Converted", "מטא לא מקבלת עליו המרה");

  /** והסטטוס אכן קיים ברשימה, אחרת אי אפשר לבחור בו */
  const def = DEFAULT_STATUSES.find((s) => s.name === "נסגר אצל משווק אחר");
  assert.ok(def, "הסטטוס לא קיים ברשימת ברירת המחדל");
  assert.equal(def?.won, undefined, "סומן כסגירה");
  assert.equal(def?.category, CAT_LOST);
});

test("**החריג לא דולף לשום סטטוס אחר**", () => {
  /**
   * חריג שמתרחב בשקט הוא בדיוק מה שהופך מספר לשקר.
   */
  for (const def of DEFAULT_STATUSES) {
    if (def.name === "נסגר אצל משווק אחר") continue;

    const stage = stageOf({ status: def.name });
    const bucket = bucketOf({ status: def.name });

    assert.equal(
      stage.event,
      STAGES[bucket].event,
      `"${def.name}" קיבל שלב שלא תואם את הקובייה שלו`
    );
  }
});

test("הסטטוס מותקן מהמנוע ולא מכפתור שצריך לזכור", () => {
  /**
   * רשימת ברירת המחדל נטענת רק כשהטבלה ריקה, ולכן סטטוס
   * חדש לא מופיע לבדו במערכת שכבר רצה.
   */
  const seed = read("../lib/status-seed.ts");
  const runnerSrc = read("../lib/runner.ts");

  assert.ok(runnerSrc.includes("seedLostStatus"), "ההתקנה לא רצה מהמנוע");
  assert.ok(
    seed.includes("lostStatusSeededAt"),
    "אין חותמת, והסטטוס ייווצר מחדש גם אחרי שתמחק אותו"
  );
  assert.ok(
    seed.includes("won: false"),
    "נוצר כסגירה, וזה יזייף את אחוז הסגירה"
  );
  assert.ok(
    seed.includes("clearStatusCache"),
    "הסטטוס לא יופיע עד שהמטמון יתפוגג"
  );
});

test("מספר לא תקין נשלח כלא רלוונטי, גם בסטטוס חדש", () => {
  assert.equal(stageOf({ status: "חדש", badPhone: true }).event, "Disqualified");
});

test("התוויות בעברית מכסות את כל השמות", () => {
  for (const stage of Object.values(STAGES)) {
    assert.equal(stageLabel(stage.event), stage.label);
  }
  assert.equal(stageLabel("משהו אחר"), "משהו אחר", "שם לא מוכר צריך לחזור כמו שהוא");
});

/* ============================================================
 *  3. אין שליחה כפולה של אותו שלב
 * ========================================================= */
section("מה לא חוזר על עצמו");

test("**אותו שלב פעמיים לא נשלח, ונאמר למה**", () => {
  const first = shouldSend("Lead", null);
  assert.equal(first.send, true);
  assert.ok(first.reason.length > 0, "אין סיבה כתובה");

  const again = shouldSend("Lead", "Lead");
  assert.equal(again.send, false);
  assert.ok(again.reason.includes("לא השתנה"), "הסיבה לא מסבירה");
});

test("מעבר בין שלבים נשלח, כולל חזרה אחורה", () => {
  assert.equal(shouldSend("QualifiedLead", "Lead").send, true);
  assert.equal(shouldSend("Converted", "QualifiedLead").send, true);

  /** נסגר ואז התברר כלקוח קיים - מידע אמיתי ששווה למטא */
  assert.equal(shouldSend("Disqualified", "Converted").send, true);
});

/* ============================================================
 *  4. הגיבוב
 * ========================================================= */
section("גיבוב פרטי הלקוח");

test("**הגיבוב זהה בדיוק לזה של node, כולל עברית ואמוג'י**", async () => {
  /**
   * ============================================================
   *  למה הבדיקה הזו קיימת
   * ============================================================
   *
   *  הייבוא של `crypto` הוסר כי הוא הפיל את הבנייה ברנדר,
   *  והגיבוב עבר ל-`crypto.subtle` - תקן ווב גלובלי שאין
   *  מה לפתור בו.
   *
   *  **החלפת מימוש של גיבוב היא בדיוק המקום שבו נוצר
   *  הבדל של בית אחד שאף אחד לא רואה**, ואז מטא פשוט לא
   *  מוצאת את האדם ואי אפשר להבין למה. לכן שני המימושים
   *  מושווים כאן ישירות, כולל על טקסט שאינו אנגלית.
   */
  const cases = [
    "",
    "a",
    "test@example.com",
    "972521234567",
    "אבנר כהן",
    "רְאוּבֵן שְׁלֹמֹה חַגָּג",
    "yes/סטינג",
    "🙂 emoji",
    "x".repeat(1000),
  ];

  for (const value of cases) {
    const mine = await sha256(value);
    const node = createHash("sha256").update(value, "utf8").digest("hex");

    assert.equal(mine, node, `גיבוב שונה עבור "${value.slice(0, 20)}"`);
    assert.equal(mine.length, 64, "אורך הגיבוב אינו 64 תווים");
  }

  /** וגם על קלט אקראי, לא רק על מה שחשבתי עליו */
  for (let i = 0; i < 200; i++) {
    const value = Math.random().toString(36) + "·" + Math.random();
    assert.equal(
      await sha256(value),
      createHash("sha256").update(value, "utf8").digest("hex")
    );
  }
});

test("**אין בקובץ שום ייבוא שוובפאק צריך לפתור**", () => {
  /**
   * זו הנפילה שכבר קרתה: `node:crypto` עבר את כל הבדיקות
   * המקומיות ונפל רק ברנדר, אחרי ההעלאה.
   */
  /**
   * ההערות מוסרות לפני הבדיקה: ההסבר למעלה בקובץ מצטט
   * את השורה שנפלה, וציטוט בהערה אינו ייבוא.
   */
  const source = read("../lib/capi.ts")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

  assert.ok(
    !/from\s+["']node:/.test(source),
    "חזרה הקידומת node: - הבנייה ברנדר תיפול"
  );
  assert.ok(
    !/from\s+["']crypto["']/.test(source),
    "חזר ייבוא של crypto לחבילה שוובפאק אורז"
  );
  assert.ok(
    source.includes("crypto.subtle.digest"),
    "הגיבוב לא עובר דרך התקן הגלובלי"
  );
});

test("**שום פרט מזהה לא יוצא בטקסט גלוי**", async () => {
  const event = await buildCapiEvent({
    eventName: "Converted",
    at: new Date(),
    person: {
      fbLeadId: "1139510082091369",
      phone: "052-123-4567",
      email: "Test@Example.COM ",
      firstName: "אבנר",
      lastName: "כהן",
    },
  });

  const text = JSON.stringify(event);

  assert.ok(!text.includes("Test@Example"), "המייל יצא גלוי");
  assert.ok(!text.includes("אבנר"), "השם יצא גלוי");
  assert.ok(!text.includes("0521234567"), "הטלפון יצא גלוי");
  assert.ok(!text.includes("052-123-4567"), "הטלפון יצא גלוי");
});

test("המייל מנורמל לפני הגיבוב", async () => {
  /**
   * בלי הנרמול "A@B.com " ו-"a@b.com" מייצרים שני גיבובים
   * שונים, ומטא פשוט לא מוצאת את האדם.
   */
  const want = createHash("sha256").update("test@example.com", "utf8").digest("hex");

  assert.equal(await hashEmail("Test@Example.COM "), want);
  assert.equal(await hashEmail("test@example.com"), want);
  assert.equal(await hashEmail("לא מייל"), null);
  assert.equal(await hashEmail(null), null);
});

test("הטלפון מגובב בצורה הבינלאומית שמטא מצפה לה", async () => {
  const want = createHash("sha256").update("972521234567", "utf8").digest("hex");

  assert.equal(await hashPhone("0521234567"), want);
  assert.equal(await hashPhone("052-123-4567"), want);
  assert.equal(await hashPhone("+972521234567"), want);
  assert.equal(await hashPhone("123"), null);
});

/* ============================================================
 *  5. המטען
 * ========================================================= */
section("המטען שמטא דורשת");

test("**בלי event_source ו-lead_event_source האירוע לא נספר**", async () => {
  /**
   * מטא כותבת את זה במפורש: אירוע בלי שני השדות האלה
   * מתקבל בהצלחה ופשוט לא נרשם כאירוע של המרות לידים.
   * כלומר כישלון שנראה בדיוק כמו הצלחה.
   */
  const event = await buildCapiEvent({
    eventName: "Converted",
    at: new Date(),
    person: { fbLeadId: "1139510082091369", phone: "0521234567" },
  });

  assert.equal(event.custom_data.event_source, "crm");
  assert.ok(
    typeof event.custom_data.lead_event_source === "string" &&
      (event.custom_data.lead_event_source as string).length > 0
  );
  assert.equal(event.action_source, "system_generated");
});

test("זמן האירוע תמיד אחרי לידת הליד", () => {
  /** מטא דוחה אירוע שקדם ללידה של הליד */
  const born = new Date("2026-12-15T10:00:00Z");
  const same = new Date("2026-12-15T10:00:00Z");

  assert.ok(
    eventTimeFor(same, born) > Math.floor(born.getTime() / 1000),
    "האירוע נרשם באותה שנייה שבה נולד הליד"
  );

  const later = new Date("2026-12-15T11:00:00Z");
  assert.equal(eventTimeFor(later, born), Math.floor(later.getTime() / 1000));
});

test("אירוע ישן מ-7 ימים מזוהה לפני השליחה", () => {
  const now = new Date("2026-12-15T10:00:00Z");

  assert.equal(tooOld(new Date("2026-12-14T10:00:00Z"), now), false);
  assert.equal(tooOld(new Date("2026-12-06T09:00:00Z"), now), true);
});

/* ============================================================
 *  6. קריאת התשובה
 * ========================================================= */
section("מה נחשב הצלחה");

test("**200 עם אפס אירועים שנקלטו הוא כישלון**", () => {
  /**
   * בדיקה לפי קוד HTTP בלבד הייתה מדווחת "נשלח" על אירוע
   * שמטא זרקה. זו בדיוק צורת הכישלון שהכי קשה לגלות.
   */
  const empty = readCapiResponse(200, JSON.stringify({ events_received: 0 }));
  assert.equal(empty.ok, false);
  assert.ok(empty.error);

  const good = readCapiResponse(200, JSON.stringify({ events_received: 1 }));
  assert.equal(good.ok, true);
  assert.equal(good.received, 1);
});

test("שגיאה של מטא מוצגת כמו שהיא כתבה אותה", () => {
  const body = JSON.stringify({
    error: { message: "Invalid parameter", code: 100 },
  });

  const result = readCapiResponse(400, body);
  assert.equal(result.ok, false);
  assert.ok(result.error?.includes("Invalid parameter"));
});

test("תשובה שאינה JSON לא מפילה כלום", () => {
  const result = readCapiResponse(502, "<html>bad gateway</html>");
  assert.equal(result.ok, false);
  assert.ok(result.error);
});

/* ============================================================
 *  7. ניסיון חוזר
 * ========================================================= */
section("מתי יש טעם לנסות שוב");

test("**תקלת רשת מנסה שוב, טוקן פסול לא**", () => {
  /**
   * בלי ההפרדה הזו: או שסגירה נמחקת מהלמידה בגלל שנייה
   * של רשת, או שאלף ניסיונות כושלים מסתירים טוקן שפג.
   */
  assert.equal(isPermanentCapiError("fetch failed"), false);
  assert.equal(isPermanentCapiError("timeout"), false);

  assert.equal(isPermanentCapiError("Invalid OAuth access token"), true);
  assert.equal(isPermanentCapiError("Invalid parameter"), true);
  assert.equal(isPermanentCapiError("bad lead_id"), true);
  assert.equal(isPermanentCapiError("anything", 401), true);
});

/* ============================================================
 *  8. ההגדרה
 * ========================================================= */
section("ההגדרה מרנדר");

test("**רווח נסתר בטוקן לא מפיל את החיבור**", () => {
  /**
   * זה בדיוק מה שהפיל כאן בעבר את הקרון: הטוקן הודבק עם
   * רווח בסוף, ההשוואה נכשלה, והתסמין נראה כמו טוקן שגוי
   * שאי אפשר להחליף.
   */
  const config = capiConfig({
    FB_PIXEL_ID: " 1462357432278404 ",
    FB_CAPI_TOKEN: "EAAtoken \n",
  });

  assert.equal(config.pixelId, "1462357432278404");
  assert.equal(config.token, "EAAtoken");
  assert.equal(config.configured, true);
});

test("חסר אחד מהשניים = לא מוגדר", () => {
  assert.equal(capiConfig({ FB_PIXEL_ID: "123" }).configured, false);
  assert.equal(capiConfig({ FB_CAPI_TOKEN: "abc" }).configured, false);
  assert.equal(capiConfig({}).configured, false);
});

test("הכתובת היא זו שמטא נתנה במסך ההטמעה", () => {
  assert.equal(
    capiUrl("1462357432278404"),
    `https://graph.facebook.com/${CAPI_VERSION}/1462357432278404/events`
  );
});

/* ============================================================
 *  9. החיבור לשרשרת
 * ========================================================= */
section("החיבור לשאר המערכת");

const rules = read("../lib/rules.ts");
const runner = read("../lib/runner.ts");
const queue = read("../lib/capi-queue.ts");

test("**הרישום יושב בנקודת הכניסה היחידה לשינוי סטטוס**", () => {
  /**
   * שלוש דרכים לשנות סטטוס היו שלוש הזדמנויות לשכוח
   * אחת מהן, ואז "שיניתי סטטוס ולא נשלח" חוזר שוב.
   */
  const at = rules.indexOf("export async function applyStatusChange");
  assert.ok(at > -1, "applyStatusChange לא נמצאה");
  assert.ok(
    rules.slice(at).includes("queueCapiEvent"),
    "שינוי הסטטוס לא רושם אירוע לפייסבוק"
  );
});

test("**השליחה עצמה לא יושבת בתוך שינוי הסטטוס**", () => {
  /**
   * שליחה ישירה שם הייתה אומרת ששנייה של תקלת רשת מוחקת
   * סגירה מהלמידה של מטא לתמיד, בלי שום סימן.
   */
  const at = rules.indexOf("export async function applyStatusChange");
  assert.ok(
    !rules.slice(at).includes("sendCapiBatch"),
    "השליחה חסומה בתוך שינוי הסטטוס"
  );
});

test("המנוע שולח את התור ומשלים את השלב הראשון", () => {
  assert.ok(runner.includes("runCapiEvents"), "התור לא נשלח מהמנוע");
  assert.ok(runner.includes("backfillFirstStage"), "השלב הראשון לא מושלם");
});

test("**קליטת הליד לא נגעה**", () => {
  /**
   * הנקודה הזו כבר עלתה כאן ביוקר - לידים שלא הופיעו
   * בכלל. השלב הראשון מושלם מהמנוע ולא מתוך הקליטה.
   */
  const intake = read("../app/api/webhooks/facebook/route.ts");
  const leadmanager = read("../app/api/webhooks/leadmanager/route.ts");

  assert.ok(!intake.includes("capi"), "קליטת פייסבוק נגעה");
  assert.ok(!leadmanager.includes("capi"), "קליטת ליד מנגר נגעה");
});

test("ליד בלי מזהה מקבל שורה אחת עם הסיבה, ולא נעלם", () => {
  assert.ok(
    queue.includes('state: "skipped"'),
    "ליד שלא נשלח לא מתועד בכלל"
  );
  assert.ok(
    queue.includes("findFirst") && queue.includes("already"),
    "נוצרת שורת 'לא נשלח' חדשה בכל שינוי סטטוס"
  );
});

test("**השלב האחרון נמדד לפי מה שמטא קיבלה, לא לפי מה שניסינו**", () => {
  /**
   * אחרת כישלון אחד היה מוחק את השלב לתמיד: הניסיון
   * הבא היה רואה "כבר נשלח" ומדלג.
   */
  const at = queue.indexOf("const last = await db.capiEvent");
  assert.ok(at > -1, "לא נמצאה הבדיקה של השלב האחרון");
  assert.ok(
    queue.slice(at, at + 400).includes('state: "sent"'),
    "השלב האחרון נלקח גם משורות שנכשלו"
  );
});

test("**גוף הבקשה זהה למה שמטא מתעדת, שדה בשדה**", async () => {
  /**
   * זו הבדיקה שתופסת שדה חסר. בייצור אי אפשר לתפוס אותו:
   * מטא עונה 200 ופשוט לא רושמת את האירוע.
   */
  const event = await buildCapiEvent({
    eventName: "Converted",
    at: new Date("2026-12-15T10:00:00Z"),
    person: {
      fbLeadId: "1139510082091369",
      phone: "0521234567",
      email: "a@b.com",
    },
  });

  const body = capiRequestBody([event], "TOKEN", null);

  assert.deepEqual(Object.keys(body).sort(), ["access_token", "data"]);

  const sent = (body.data as typeof event[])[0];

  assert.deepEqual(
    Object.keys(sent).sort(),
    ["action_source", "custom_data", "event_name", "event_time", "user_data"],
    "מבנה האירוע השתנה"
  );

  assert.equal(sent.event_name, "Converted");
  assert.equal(typeof sent.event_time, "number");
  assert.equal(sent.action_source, "system_generated");
  assert.deepEqual(Object.keys(sent.user_data).sort(), ["em", "lead_id", "ph"]);
  assert.deepEqual(
    Object.keys(sent.custom_data).sort(),
    ["event_source", "lead_event_source"]
  );

  /** והגוף כולו חייב לעבור JSON בלי לאבד כלום */
  assert.deepEqual(JSON.parse(JSON.stringify(body)), body);
});

test("קוד בדיקה נוסף רק כשביקשו אותו", async () => {
  const event = await buildCapiEvent({
    eventName: "Lead",
    at: new Date(),
    person: { fbLeadId: "1139510082091369", phone: "0521234567" },
  });

  assert.equal(capiRequestBody([event], "T").test_event_code, undefined);
  assert.equal(
    capiRequestBody([event], "T", "TEST_YES_LEADS").test_event_code,
    "TEST_YES_LEADS"
  );
  assert.equal(
    capiRequestBody([event], "T", "   ").test_event_code,
    undefined,
    "רווחים נחשבו לקוד בדיקה"
  );
});

/* ============================================================
 *  10. הסכימה עוברת ברנדר
 * ========================================================= */
section("הסכימה");

const schema = read("../prisma/schema.prisma");

test("**הטבלה החדשה לא מוסיפה אינדקס ייחודי**", () => {
  /**
   * `prisma db push` **מסרב** ליצור אינדקס ייחודי חדש בלי
   * `--accept-data-loss`, והבנייה ברנדר נופלת. זו בדיוק
   * הנפילה שכבר קרתה כאן, ולכן היא נבדקת ולא נזכרת.
   */
  const at = schema.indexOf("model CapiEvent");
  assert.ok(at > -1, "הטבלה לא קיימת בסכימה");

  const block = schema.slice(at, schema.indexOf("\n}", at));

  assert.ok(!block.includes("@unique"), "יש אינדקס ייחודי - הבנייה ברנדר תיפול");
  assert.ok(block.includes("@@index"), "אין אינדקס בכלל, השאילתות יזחלו");
});

test("הקשר לליד מוגדר משני הצדדים", () => {
  assert.ok(
    /capiEvents\s+CapiEvent\[\]/.test(schema),
    "הצד של הליד חסר, והסינון בהשלמה לא יעבוד"
  );
  assert.ok(
    schema.includes("lead      Lead     @relation(fields: [leadId]"),
    "הקשר מהאירוע לליד חסר"
  );
});

test("**'נשלח' לא נקבע לפי קוד HTTP בשום מקום בתכונה**", () => {
  /**
   * מטא מחזירה 200 גם כשהיא זרקה את האירוע. זו אותה
   * מלכודת שכבר עלתה כאן ביוקר בשליחת הודעות.
   */
  const route = read("../app/api/capi/route.ts");

  assert.ok(
    route.includes("result.received > 0"),
    "האירוע נרשם כנשלח בלי לבדוק כמה מטא קלטה"
  );
  assert.ok(
    !/httpStatus\s*[<>=]=?\s*\d+\s*\?\s*"sent"/.test(route + queue),
    "ההכרעה חזרה להיות לפי קוד HTTP"
  );
});

async function run() {
  for (const step of steps) await step();

  console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
  if (failed > 0) process.exit(1);
}

run();
