"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { statusColor, type StatusDef } from "@/lib/statuses";
import { displayPhone, dialPhone, phoneMatches, waLink } from "@/lib/phone";
import { checkPhone, isBadPhone as badPhone } from "@/lib/phone-valid";
import LeadStats from "@/components/LeadStats";
import CampaignPicker, { type CampaignRow } from "@/components/CampaignPicker";
import { summarize, inBucket, type Bucket } from "@/lib/lead-buckets";
import { DEFAULT_ROW_FIELDS, type RowFieldKey } from "@/lib/row-fields";
import { DEFAULT_DIALER } from "@/lib/dialer";
import CallLink from "./CallLink";
import StatusSheet from "./StatusSheet";

export type LeadRow = {
  id: string;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  status: string;
  subStatus: string | null;
  duplicateOf: string | null;
  /** הבעלות הנוכחית. "sale" = הליד עבר לקונה */
  origin?: string | null;
  intakeAt: string;
  campaign: string | null;
  supplier: string | null;
  source: string | null;
  package: string | null;
  price: string | null;
  email: string | null;
  address: string | null;
  /** יש הערה שכתבת על הלקוח */
  hasNote?: boolean;
};

const SAVE_KEY = "leads:filters";
const SCROLL_KEY = "leads:scroll";

export type PeriodKey =
  | "all"
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "last_month"
  | "custom";

type SavedFilters = {
  status: string[];
  campaign: string | null;
  period: PeriodKey;
  q: string;
  from: string;
  to: string;
};

const EMPTY_FILTERS: SavedFilters = {
  status: [],
  campaign: null,
  /**
   * **החודש, ולא "הכל".**
   *
   * המספרים בסרגל אמורים לענות על "איך אני עומד עכשיו".
   * "הכל" מערבב שנה שלמה ומטשטש בדיוק את מה שמעניין.
   */
  period: "month",
  q: "",
  from: "",
  to: "",
};

/**
 * קורא את הסינון השמור.
 * הכתובת גוברת - אם הגעת מקישור מסונן, הוא מה שקובע.
 */
function readSaved(params: URLSearchParams): SavedFilters {
  const fromUrl: SavedFilters = {
    status: (params.get("status") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    campaign: params.get("campaign"),
    period: (params.get("period") as PeriodKey) ?? "all",
    q: params.get("q") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };

  const urlHasSomething =
    fromUrl.status.length > 0 ||
    fromUrl.campaign !== null ||
    fromUrl.period !== "all" ||
    fromUrl.q !== "";

  if (urlHasSomething) return fromUrl;

  if (typeof window === "undefined") return { ...EMPTY_FILTERS };

  try {
    const raw = sessionStorage.getItem(SAVE_KEY);
    if (!raw) return { ...EMPTY_FILTERS };

    const parsed = JSON.parse(raw) as Partial<SavedFilters>;
    return {
      status: Array.isArray(parsed.status)
        ? parsed.status.filter((x): x is string => typeof x === "string")
        : typeof parsed.status === "string" && parsed.status
        ? [parsed.status]
        : [],
      campaign: typeof parsed.campaign === "string" ? parsed.campaign : null,
      period: [
        "all",
        "today",
        "yesterday",
        "week",
        "month",
        "last_month",
        "custom",
      ].includes(parsed.period as string)
        ? (parsed.period as PeriodKey)
        : "all",
      q: typeof parsed.q === "string" ? parsed.q : "",
      from: typeof parsed.from === "string" ? parsed.from : "",
      to: typeof parsed.to === "string" ? parsed.to : "",
    };
  } catch {
    return { ...EMPTY_FILTERS };
  }
}

/** מרגע מתי לספור, לפי התקופה שנבחרה */
/**
 * ============================================================
 *  הטווח שנבחר, כשני גבולות
 * ============================================================
 *
 *  קודם הייתה כאן רק נקודת התחלה, ולכן אי אפשר היה לבחור
 *  תקופה **סגורה** כמו "אתמול" או "חודש שעבר" - הסינון תמיד
 *  המשיך עד היום.
 *
 *  עכשיו יש התחלה וסוף. null פירושו בלי גבול בצד הזה.
 *  הכל נמדד בשעון המקומי שלך, כי זה רץ בדפדפן.
 */
/**
 * שם התקופה, כפי שהיא מוצגת מתחת לסרגל.
 *
 * בלי זה אי אפשר לדעת על איזו תקופה המספרים מדברים -
 * וסרגל שלא ברור על מה הוא מדבר מטעה יותר משהוא עוזר.
 */
export function periodLabel(
  period: PeriodKey,
  from: string,
  to: string
): string {
  if (period === "today") return "היום";
  if (period === "yesterday") return "אתמול";
  if (period === "week") return "7 הימים האחרונים";
  if (period === "month") return "החודש";
  if (period === "last_month") return "חודש שעבר";
  if (period === "custom") {
    return from || to ? `${from || "…"} — ${to || "…"}` : "טווח מותאם";
  }
  return "כל הזמן";
}

export function periodRange(
  period: PeriodKey,
  from: string,
  to: string,
  now: Date = new Date()
): { start: number | null; end: number | null } {
  const midnight = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };

  if (period === "today") {
    return { start: midnight(now).getTime(), end: null };
  }

  if (period === "yesterday") {
    const todayStart = midnight(now);
    const yStart = new Date(todayStart);
    yStart.setDate(yStart.getDate() - 1);
    return { start: yStart.getTime(), end: todayStart.getTime() };
  }

  if (period === "week") {
    return { start: now.getTime() - 7 * 24 * 60 * 60 * 1000, end: null };
  }

  if (period === "month") {
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
      end: null,
    };
  }

  if (period === "last_month") {
    return {
      start: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(),
      end: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
    };
  }

  if (period === "custom") {
    // בלי תאריכים זה עדיין "הכל", כדי שלא ייעלם הכל פתאום
    const start = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const end = to ? new Date(`${to}T23:59:59.999`).getTime() : null;
    return {
      start: Number.isNaN(start as number) ? null : start,
      end: Number.isNaN(end as number) ? null : end,
    };
  }

  return { start: null, end: null };
}

/** חותמת הכניסה המדויקת - תאריך ושעה */
function intakeStamp(iso: string): string {
  return new Date(iso).toLocaleString("he-IL", {
    timeZone: "Asia/Jerusalem",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function LeadList({
  leads,
  statuses,
  subStatuses = {},
  templates = [],
  rowFields = DEFAULT_ROW_FIELDS,
  saleCampaigns = [],
  dialerMobile = DEFAULT_DIALER,
  dialerDesktop = DEFAULT_DIALER,
}: {
  leads: LeadRow[];
  statuses: StatusDef[];
  subStatuses?: Record<string, string[]>;
  templates?: Array<{ name: string; displayName: string | null }>;
  rowFields?: RowFieldKey[];
  saleCampaigns?: Array<{ id: string; name: string; pricePerLead: number }>;
  /** לאיזה חייגן כפתור החיוג פונה. ברירת מחדל: חייגן המכשיר */
  dialerMobile?: string;
  dialerDesktop?: string;
}) {
  /**
   * הסינון נשמר בכתובת.
   *
   * ככה חזרה מכרטיס ליד מחזירה אותך בדיוק לאותו סינון,
   * ואפשר גם לשמור קישור למסך מסונן או לשלוח אותו לעצמך.
   */
  const params = useSearchParams();

  /**
   * קודם קוראים מהכתובת. אם היא ריקה - מהזיכרון של הדפדפן.
   *
   * שני המקומות נחוצים: הכתובת מאפשרת לשמור סימנייה ולשתף,
   * והזיכרון שורד גם חזרה שמנקה את הכתובת.
   */
  const initial = readSaved(params);

  const [query, setQuery] = useState(initial.q);
  const [filter, setFilter] = useState<string[]>(initial.status);
  const [campaign, setCampaign] = useState<string | null>(initial.campaign);
  const [period, setPeriod] = useState<PeriodKey>(initial.period);

  /** הקובייה שנלחצה בסרגל. null = כל הלידים */
  const [bucket, setBucket] = useState<Bucket | null>(null);

  /**
   * שמות הקמפיינים שהוסתרו.
   *
   * נשמר בשרת ולא בדפדפן, כדי שההסתרה תהיה זהה גם בנייד
   * וגם במחשב - אחרת היית מסתיר במחשב ורואה את זה שוב
   * בטלפון.
   */
  const [archived, setArchived] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;

    fetch("/api/campaigns")
      .then((r) => r.json())
      .then((d) => {
        if (alive && Array.isArray(d.archived)) {
          setArchived(new Set(d.archived as string[]));
        }
      })
      .catch(() => null);

    return () => {
      alive = false;
    };
  }, []);

  /** מסתיר או מחזיר קמפיין. המסך מתעדכן מיד, בלי להמתין לשרת */
  async function archiveCampaign(name: string, hide: boolean) {
    setArchived((prev) => {
      const next = new Set(prev);
      if (hide) next.add(name);
      else next.delete(name);
      return next;
    });

    /** קמפיין שהוסתר ועדיין מסונן - מנקים, אחרת הרשימה נשארת ריקה */
    if (hide && campaign === name) setCampaign(null);

    await fetch("/api/campaigns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, active: !hide }),
    }).catch(() => null);
  }
  const [rangeFrom, setRangeFrom] = useState(initial.from);
  const [rangeTo, setRangeTo] = useState(initial.to);

  const [campaignOpen, setCampaignOpen] = useState(false);
  const [sheetFor, setSheetFor] = useState<LeadRow | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTemplate, setBulkTemplate] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  /**
   * לידים שנמחקו, כדי להסיר אותם מהמסך בלי לטעון מחדש.
   *
   * הקומפוננטה הזו נמנעת מניווט בכוונה - ניווט מאפס את
   * הסינון ואת החיפוש. לכן המחיקה מוסרת מהתצוגה מקומית,
   * והשרת יחזיר רשימה מעודכנת בטעינה הבאה.
   */
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [sendNow, setSendNow] = useState(true);
  const [saleCampaign, setSaleCampaign] = useState("");
  const [saleConfirm, setSaleConfirm] = useState(false);

  /**
   * שומרים את הסינון בשני מקומות, בלי לערב את הראוטר של Next.
   *
   * history.replaceState משנה רק את הכתובת בשורת הדפדפן -
   * בלי ניווט, בלי טעינה מחדש, ובלי לאפס את המסך.
   * זו הייתה הבעיה קודם: router.replace גרם לניווט שאיפס הכל.
   */
  useEffect(() => {
    const state = {
      status: filter,
      campaign,
      period,
      q: query.trim(),
      from: rangeFrom,
      to: rangeTo,
    };

    try {
      sessionStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch {
      // גלישה פרטית חוסמת לפעמים - הכתובת עדיין תעבוד
    }

    const next = new URLSearchParams();
    if (state.status.length) next.set("status", state.status.join(","));
    if (state.campaign) next.set("campaign", state.campaign);
    if (state.period !== "all") next.set("period", state.period);
    if (state.q) next.set("q", state.q);
    if (state.period === "custom" && state.from) next.set("from", state.from);
    if (state.period === "custom" && state.to) next.set("to", state.to);

    const qs = next.toString();
    const target = qs ? `?${qs}` : window.location.pathname;

    if (`${window.location.search}` !== (qs ? `?${qs}` : "")) {
      window.history.replaceState(null, "", target);
    }
  }, [filter, campaign, period, query, rangeFrom, rangeTo]);

  /** שומר את מיקום הגלילה, כדי לחזור בדיוק לאותו מקום ברשימה */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    function onScroll() {
      if (timer) return;
      timer = setTimeout(() => {
        try {
          sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
        } catch {
          // לא קריטי
        }
        timer = null;
      }, 250);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);

  /** מחזיר את הגלילה למקום שהיית בו, אחרי שהרשימה כבר מצוירת */
  useEffect(() => {
    let saved = 0;
    try {
      saved = Number(sessionStorage.getItem(SCROLL_KEY)) || 0;
    } catch {
      return;
    }

    if (saved <= 0) return;

    const id = requestAnimationFrame(() => {
      window.scrollTo({ top: saved, behavior: "auto" });
    });

    return () => cancelAnimationFrame(id);
    // רץ פעם אחת בטעינה בלבד
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anyFilter =
    filter.length > 0 || campaign !== null || period !== "all" || query !== "";

  function clearAll() {
    setFilter([]);
    setCampaign(null);
    setPeriod("all");
    setQuery("");
    setRangeFrom("");
    setRangeTo("");
    try {
      sessionStorage.removeItem(SAVE_KEY);
      sessionStorage.removeItem(SCROLL_KEY);
    } catch {
      // לא קריטי
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /**
   * מחיקת הלידים שסומנו.
   *
   * נשלחים **המזהים שסומנו** ולא תנאי סינון: סינון שמשתנה
   * בין הלחיצה לביצוע היה מוחק לידים אחרים.
   */
  async function bulkDelete() {
    setBulkBusy(true);
    setBulkMessage("");

    const res = await fetch("/api/leads/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [...selected] }),
    }).catch(() => null);

    const data = await res?.json().catch(() => ({}));
    setBulkBusy(false);
    setDeleteConfirm(false);

    if (!res?.ok) {
      setBulkMessage(data?.error ?? "המחיקה נכשלה");
      return;
    }

    setBulkMessage(`נמחקו ${data["נמחקו"]} לידים`);

    setRemoved((prev) => {
      const next = new Set(prev);
      for (const id of selected) next.add(id);
      return next;
    });

    setSelected(new Set());
  }

  async function bulkSend() {
    setBulkBusy(true);
    setBulkMessage("");
    const res = await fetch("/api/leads/bulk-send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leadIds: Array.from(selected),
        templateName: bulkTemplate,
        sendNow,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const starts = data.startsAt ? new Date(data.startsAt) : new Date();
      const later = starts.getTime() > Date.now() + 5 * 60000;
      const clock = starts.toLocaleString("he-IL", {
        timeZone: "Asia/Jerusalem",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });

      setBulkMessage(
        `${data.scheduled} הודעות בתור · ` +
          (later
            ? `יתחילו לצאת ב-${clock} (מחוץ לשעות הפעילות)`
            : "יוצאות עכשיו, אחת כל 8 שניות") +
          ` · מעקב במסך "מה המנוע עשה"`
      );
    } else {
      setBulkMessage(data.error || "הדיוור נכשל");
    }
    if (res.ok) setSelected(new Set());
    setBulkConfirm(false);
    setBulkBusy(false);
  }

  async function moveToSale() {
    setBulkBusy(true);
    setBulkMessage("");
    const res = await fetch("/api/leads/bulk-move-sale", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leadIds: Array.from(selected),
        campaignId: saleCampaign,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBulkMessage(
      res.ok
        ? `${data.moved} לידים הועברו ל"${data.campaign}"` +
            (data.alreadyThere ? ` · ${data.alreadyThere} כבר היו שם` : "") +
            ` · ₪${Math.round(data.revenue).toLocaleString("he-IL")}`
        : data.error || "ההעברה נכשלה"
    );
    if (res.ok) setSelected(new Set());
    setSaleConfirm(false);
    setBulkBusy(false);
  }

  const visible = useMemo(() => {
    const q = query.trim();
    const { start, end } = periodRange(period, rangeFrom, rangeTo);

    return leads.filter((lead) => {
      // ליד שנמחק יורד מהמסך מיד, בלי לטעון מחדש
      if (removed.has(lead.id)) return false;

      const at = new Date(lead.intakeAt).getTime();

      // תקופה סגורה כמו "אתמול" צריכה גם גבול עליון
      if (start !== null && at < start) return false;
      if (end !== null && at >= end) return false;
      if (campaign && lead.campaign !== campaign) return false;
      if (filter.length > 0 && !filter.includes(lead.status)) return false;

      if (!q) return true;

      const name = `${lead.firstName ?? ""} ${lead.lastName ?? ""}`.trim();
      return name.includes(q) || phoneMatches(lead.phone, q);
    });
  }, [leads, removed, query, filter, campaign, period, rangeFrom, rangeTo]);

  /**
   * ============================================================
   *  הסרגל נספר **לפני** סינון הקובייה
   * ============================================================
   *
   *  אחרת לחיצה על "לא רלוונטיים" הייתה משנה את הסרגל
   *  עצמו ל-100%, והמספרים היו רצים מתחת לאצבע.
   */
  const summary = useMemo(
    () =>
      summarize(
        visible.map((lead) => ({
          status: lead.status,
          badPhone: badPhone(lead.phone),
        }))
      ),
    [visible]
  );

  /** מה שמוצג בפועל ברשימה, אחרי בחירת קובייה */
  const shown = useMemo(
    () =>
      bucket
        ? visible.filter((lead) =>
            inBucket(
              { status: lead.status, badPhone: badPhone(lead.phone) },
              bucket
            )
          )
        : visible,
    [visible, bucket]
  );

  /** הקמפיינים שיש בפועל, לפי כמות לידים */
  /**
   * ============================================================
   *  הקמפיינים, עם תאריכים
   * ============================================================
   *
   *  **המיון הוא לפי הליד האחרון ולא לפי כמות.**
   *
   *  קודם הרשימה הייתה ממוינת לפי כמות לידים, ואז קמפיין
   *  ענק מלפני חצי שנה ישב בראש בזמן שמה שהעלית הבוקר
   *  נקבר באמצע. מה שרץ עכשיו הוא מה שאתה מחפש.
   */
  /**
   * ============================================================
   *  הכסף של הקמפיינים, לתקופה שהמסך מציג
   * ============================================================
   *
   *  **נטען רק כשפותחים את הרשימה**, ולא בכל טעינת מסך:
   *  זו שאילתה על כל ההגעות וכל ההוצאה בטווח, ואין סיבה
   *  לשלם עליה כשאף אחד לא מסתכל.
   *
   *  הטווח נשלח מכאן ולא נקבע בשרת, כי זה המסך שקובע מה
   *  מוצג. הוצאה של חודש מול לידים של שנה היא רווח שנראה
   *  אמין לגמרי ואין לו שום משמעות.
   */
  const [money, setMoney] = useState<{
    rows: Map<string, NonNullable<CampaignRow["money"]>>;
    totals: {
      spend: number;
      revenue: number;
      profit: number;
      costPerLead: number | null;
    } | null;
  }>({ rows: new Map(), totals: null });

  useEffect(() => {
    if (!campaignOpen) return;

    const { start, end } = periodRange(period, rangeFrom, rangeTo);
    const params = new URLSearchParams();

    if (start !== null) params.set("from", new Date(start).toISOString());
    if (end !== null) params.set("to", new Date(end).toISOString());

    let alive = true;

    (async () => {
      const res = await fetch(`/api/campaign-money?${params}`).catch(() => null);
      const json = await res?.json().catch(() => null);

      if (!alive || !json || json.error || !Array.isArray(json.rows)) return;

      const rows = new Map<string, NonNullable<CampaignRow["money"]>>();

      for (const row of json.rows) {
        if (typeof row?.name === "string") rows.set(row.name, row);
      }

      setMoney({ rows, totals: json.totals ?? null });
    })();

    return () => {
      alive = false;
    };
  }, [campaignOpen, period, rangeFrom, rangeTo]);

  const campaigns = useMemo<CampaignRow[]>(() => {
    const map = new Map<
      string,
      { count: number; first: number; last: number }
    >();

    for (const lead of leads) {
      if (!lead.campaign) continue;

      const at = new Date(lead.intakeAt).getTime();
      const row = map.get(lead.campaign);

      if (row) {
        row.count++;
        if (at < row.first) row.first = at;
        if (at > row.last) row.last = at;
      } else {
        map.set(lead.campaign, { count: 1, first: at, last: at });
      }
    }

    return Array.from(map.entries())
      .map(([name, v]) => ({
        name,
        count: v.count,
        firstAt: new Date(v.first).toISOString(),
        lastAt: new Date(v.last).toISOString(),
        archived: archived.has(name),
        money: money.rows.get(name) ?? null,
      }))
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [leads, archived, money]);

  /** סיכום מהיר לקמפיין הנבחר - האם הוא שווה את הכסף */
  const campaignSummary = useMemo(() => {
    if (!campaign) return null;
    const rows = leads.filter((l) => l.campaign === campaign);
    const wonNames = new Set(
      statuses.filter((s) => s.won).map((s) => s.name)
    );
    return {
      total: rows.length,
      won: rows.filter((l) => wonNames.has(l.status)).length,
      declined: rows.filter((l) => l.status.startsWith("לא מעוניין")).length,
      existing: rows.filter((l) => l.existingCustomer).length,
    };
  }, [leads, campaign, statuses]);

  /**
   * מציגים כל סטטוס שיש בו לידים - כולל "לקוח קיים".
   * הסדר לפי הסדר שהגדרת בהגדרות, ולידו כמה לידים יש בו,
   * כדי שתדע לאן ללחוץ בלי לנחש.
   */
  const usedStatuses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of leads) {
      counts.set(lead.status, (counts.get(lead.status) ?? 0) + 1);
    }
    return statuses
      .map((s) => ({ name: s.name, count: counts.get(s.name) ?? 0 }))
      .filter((s) => s.count > 0);
  }, [leads, statuses]);

  /** מה מוצג בשורה הראשית, לפי מה שבחרת בהגדרות */
  function inlineFor(lead: LeadRow) {
    const out: Array<{ key: string; text: string }> = [];
    for (const key of rowFields) {
      if (key === "status") out.push({ key, text: lead.status });
      else if (key === "phone")
        out.push({ key, text: displayPhone(lead.phone) });
      else if (key === "intakeAt")
        out.push({ key, text: intakeStamp(lead.intakeAt) });
      else if (key === "price" && lead.price)
        out.push({ key, text: `₪${lead.price}` });
    }
    return out;
  }

  /** מה מוצג כתגית מתחת לשורה */
  function tagsFor(lead: LeadRow) {
    const out: Array<{ key: string; text: string }> = [];
    for (const key of rowFields) {
      if (key === "subStatus" && lead.subStatus)
        out.push({ key, text: lead.subStatus });
      else if (key === "supplier" && lead.supplier)
        /**
         * בלי הקידומת "ספק:".
         *
         * השדה הזה מציג עכשיו **כל** תשובה מהטופס ולא רק
         * את שאלת הספק, ולכן קידומת קבועה הייתה מתארת
         * לא נכון כל שאלה אחרת שתוסיף.
         */
        out.push({ key, text: lead.supplier });
      else if (key === "campaign" && lead.campaign)
        out.push({ key, text: lead.campaign });
      else if (key === "source" && lead.source)
        out.push({ key, text: lead.source });
      else if (key === "package" && lead.package)
        out.push({ key, text: lead.package });
      else if (key === "email" && lead.email)
        out.push({ key, text: lead.email });
      else if (key === "address" && lead.address)
        out.push({ key, text: lead.address });
    }
    return out;
  }

  return (
    <>
      <div className="topbar">
        <h1>
          לידים
          <span className="count">
            {shown.length === leads.length
              ? `${leads.length}`
              : `${shown.length} מתוך ${leads.length}`}
          </span>
        </h1>
        <input
          className="search"
          placeholder="חיפוש לפי שם או טלפון"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div style={{ padding: "0 16px" }}>
        <LeadStats
          summary={summary}
          active={bucket}
          onPick={setBucket}
          periodLabel={periodLabel(period, rangeFrom, rangeTo)}
        />
      </div>

      {anyFilter && (
        <div style={{ margin: "10px 16px 0" }}>
          <button
            className="btn"
            style={{ height: 40, fontSize: 14 }}
            onClick={clearAll}
          >
            נקה את כל הסינון
          </button>
        </div>
      )}

      <div className="filters periods">
        {(
          [
            { key: "all", label: "הכל" },
            { key: "today", label: "היום" },
            { key: "yesterday", label: "אתמול" },
            { key: "week", label: "7 ימים" },
            { key: "month", label: "החודש" },
            { key: "last_month", label: "חודש שעבר" },
            { key: "custom", label: "טווח תאריכים" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.key}
            className="chip period-chip"
            data-active={period === opt.key}
            onClick={() => setPeriod(opt.key)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* שדות התאריך מופיעים רק כשבוחרים טווח, כדי לא לעמס */}
      {period === "custom" && (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
            margin: "2px 0 10px",
            fontSize: 13.5,
          }}
        >
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ color: "#475467" }}>מ־</span>
            <input
              type="date"
              className="search"
              style={{ padding: "6px 9px" }}
              value={rangeFrom}
              onChange={(e) => setRangeFrom(e.target.value)}
            />
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ color: "#475467" }}>עד</span>
            <input
              type="date"
              className="search"
              style={{ padding: "6px 9px" }}
              value={rangeTo}
              onChange={(e) => setRangeTo(e.target.value)}
            />
          </label>
          {(rangeFrom || rangeTo) && (
            <button
              className="chip"
              onClick={() => {
                setRangeFrom("");
                setRangeTo("");
              }}
            >
              נקה
            </button>
          )}
        </div>
      )}

      <div className="filters">
        {campaigns.length > 0 && (
          <button
            className="chip campaign-chip"
            data-active={campaign !== null}
            onClick={() => setCampaignOpen(true)}
          >
            <span>{campaign ? `קמפיין: ${campaign}` : "כל הקמפיינים"}</span>
            <span className="chev" aria-hidden="true">
              ⌄
            </span>
          </button>
        )}

        <button
          className="chip"
          data-active={filter.length === 0}
          onClick={() => setFilter([])}
        >
          הכל
        </button>

        {usedStatuses.map((st) => (
          <button
            key={st.name}
            className="chip"
            data-active={filter.includes(st.name)}
            onClick={() =>
              setFilter(
                filter.includes(st.name)
                  ? filter.filter((f) => f !== st.name)
                  : [...filter, st.name]
              )
            }
          >
            {st.name}
            <span style={{ opacity: 0.55, marginInlineStart: 5 }}>
              {st.count}
            </span>
          </button>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <strong style={{ fontSize: 17 }}>{selected.size} נבחרו</strong>
            <button
              className="btn"
              style={{
                marginInlineStart: "auto",
                height: 34,
                flex: "0 0 auto",
                fontSize: 13,
              }}
              onClick={() => setSelected(new Set())}
            >
              נקה
            </button>
          </div>

          <select
            value={bulkTemplate}
            onChange={(e) => setBulkTemplate(e.target.value)}
          >
            <option value="">— בחר תבנית לשליחה —</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.displayName || t.name}
              </option>
            ))}
          </select>

          <button
            className="status-option"
            data-current={sendNow}
            onClick={() => setSendNow(!sendNow)}
            style={{ marginBottom: 8 }}
          >
            <span
              className="dot"
              style={{ background: sendNow ? "#12805c" : "#dbe3ea" }}
            />
            <span style={{ textAlign: "start", fontSize: 14 }}>
              שלח עכשיו, גם מחוץ לשעות הפעילות
              <span
                style={{ display: "block", fontSize: 12, opacity: 0.75 }}
              >
                {sendNow
                  ? "ההודעות יצאו מיד, אחת כל 8 שניות"
                  : "כבוי: ידחה לשעות הפעילות"}
              </span>
            </span>
          </button>

          {bulkConfirm ? (
            <div className="actions">
              <button className="btn" onClick={() => setBulkConfirm(false)}>
                ביטול
              </button>
              <button
                className="btn"
                style={{ background: "#b54708", color: "#fff", border: "none" }}
                onClick={bulkSend}
                disabled={bulkBusy}
              >
                {bulkBusy ? "שולח..." : `כן, שלח ל-${selected.size}`}
              </button>
            </div>
          ) : (
            <button
              className="btn"
              onClick={() => setBulkConfirm(true)}
              disabled={!bulkTemplate}
            >
              שלח דיוור ל-{selected.size} לידים
            </button>
          )}

          {saleCampaigns.length > 0 && (
            <>
              <div
                style={{
                  borderTop: "1px solid rgba(255,255,255,0.25)",
                  margin: "12px 0 8px",
                  paddingTop: 10,
                  fontSize: 13,
                  opacity: 0.9,
                }}
              >
                או להעביר אותם למכירת לידים
              </div>

              <select
                value={saleCampaign}
                onChange={(e) => setSaleCampaign(e.target.value)}
              >
                <option value="">— בחר קמפיין מכירה —</option>
                {saleCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · ₪{c.pricePerLead}
                  </option>
                ))}
              </select>

              {saleConfirm ? (
                <div className="actions">
                  <button
                    className="btn"
                    onClick={() => setSaleConfirm(false)}
                  >
                    ביטול
                  </button>
                  <button
                    className="btn"
                    style={{
                      background: "#12805c",
                      color: "#fff",
                      border: "none",
                    }}
                    onClick={moveToSale}
                    disabled={bulkBusy}
                  >
                    {bulkBusy ? "מעביר..." : `כן, העבר ${selected.size}`}
                  </button>
                </div>
              ) : (
                <button
                  className="btn"
                  onClick={() => setSaleConfirm(true)}
                  disabled={!saleCampaign}
                >
                  העבר {selected.size} למכירת לידים
                </button>
              )}
            </>
          )}

          {/**
            * מחיקה.
            *
            * הפעולה היחידה שאי אפשר לבטל, ולכן היא דורשת אישור
            * מפורש ואומרת בדיוק מה נמחק איתה.
            */}
          {deleteConfirm ? (
            <div style={{ marginTop: 10 }}>
              <div
                style={{
                  fontSize: 13.5,
                  color: "#b42318",
                  marginBottom: 8,
                  lineHeight: 1.6,
                }}
              >
                למחוק {selected.size} לידים? נמחקים איתם גם ההודעות,
                הכניסות, המשימות וכל ההיסטוריה שלהם.
                <strong> אי אפשר לבטל.</strong>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn"
                  style={{ background: "#b42318", color: "#fff", border: "none" }}
                  onClick={bulkDelete}
                  disabled={bulkBusy}
                >
                  {bulkBusy ? "מוחק..." : `כן, מחק ${selected.size}`}
                </button>
                <button className="btn" onClick={() => setDeleteConfirm(false)}>
                  בטל
                </button>
              </div>
            </div>
          ) : (
            <button
              className="btn"
              style={{ marginTop: 10, color: "#b42318" }}
              onClick={() => setDeleteConfirm(true)}
              disabled={bulkBusy}
            >
              מחק {selected.size} לידים
            </button>
          )}

          {bulkMessage && (
            <div style={{ marginTop: 8, fontSize: 13.5 }}>{bulkMessage}</div>
          )}
        </div>
      )}

      {shown.length > 0 && templates.length > 0 && (
        <div style={{ margin: "0 16px 8px" }}>
          <button
            className="btn"
            style={{ height: 40, fontSize: 14 }}
            onClick={() =>
              setSelected(
                selected.size === shown.length
                  ? new Set()
                  : new Set(shown.map((l) => l.id))
              )
            }
          >
            {selected.size === shown.length
              ? "בטל בחירת הכל"
              : `בחר את כל ${shown.length} המוצגים`}
          </button>
        </div>
      )}

      {shown.length > 0 && (
        <div className="card" style={{ padding: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div style={{ flex: 1, minWidth: 160 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                ייצוא {shown.length} הלידים המסוננים
              </div>
              <div style={{ fontSize: 12.5, color: "#98a2b3", marginTop: 2 }}>
                {filter.length > 0
                  ? filter.join(" · ")
                  : "כל הסטטוסים"}
                {campaign ? ` · ${campaign}` : ""}
              </div>
            </div>

            <a
              className="btn"
              href={`/api/leads/export?${new URLSearchParams({
                ...(filter.length ? { status: filter.join(",") } : {}),
                ...(campaign ? { campaign } : {}),
                ...(period !== "all" ? { period } : {}),
                ...(period === "custom" && rangeFrom ? { from: rangeFrom } : {}),
                ...(period === "custom" && rangeTo ? { to: rangeTo } : {}),
                ...(query.trim() ? { q: query.trim() } : {}),
              }).toString()}`}
              style={{
                flex: "0 0 auto",
                height: 44,
                textDecoration: "none",
                paddingInline: 18,
              }}
            >
              הורד קובץ
            </a>
          </div>

          <div style={{ fontSize: 12, color: "#98a2b3", marginTop: 10 }}>
            הקובץ מכיל שם, טלפון בפורמט בינלאומי, מייל וכל שאר הפרטים —
            מוכן להעלאה לפייסבוק כקהל מותאם ל-Lookalike.
          </div>
        </div>
      )}

      {campaignSummary && (
        <div className="campaign-summary">
          <div className="campaign-summary-name">{campaign}</div>
          <div className="campaign-summary-nums">
            <span>
              <strong>{campaignSummary.total}</strong> לידים
            </span>
            <span>
              <strong>{campaignSummary.won}</strong> נסגרו
            </span>
            <span>
              <strong>{campaignSummary.declined}</strong> לא מעוניין
            </span>
            <span>
              <strong>{campaignSummary.existing}</strong> לקוח קיים
            </span>
          </div>
          <button className="btn" onClick={() => setCampaign(null)}>
            נקה סינון
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="empty">
          <strong>אין לידים להצגה</strong>
          {anyFilter
            ? "נסה לנקות את הסינון."
            : "לידים חדשים יופיעו כאן ברגע שייכנסו."}
        </div>
      ) : (
        <div className="list">
          {shown.map((lead) => {
            const name =
              `${lead.firstName ?? ""} ${lead.lastName ?? ""}`.trim() ||
              displayPhone(lead.phone);

            return (
              <div className="lead" key={lead.id}>
                <span
                  className="bar"
                  style={{ background: statusColor(lead.status, statuses) }}
                />

                {/**
                  * תיבת הסימון מוצגת תמיד.
                  *
                  * קודם היא הופיעה רק כשיש תבניות, כי היא נבנתה
                  * לדיוור - ולכן לא היה אפשר לסמן לידים כדי
                  * למחוק אותם.
                  */}
                {(
                  <button
                    className="lead-check"
                    data-on={selected.has(lead.id)}
                    aria-label="בחר ליד"
                    onClick={() => toggleOne(lead.id)}
                  >
                    {selected.has(lead.id) ? "☑" : "☐"}
                  </button>
                )}

                <Link href={`/leads/${lead.id}`} className="body">
                  <div className="name">
                    {name}
                    {lead.isSale && (
                      <span
                        className="existing-tag"
                        style={{
                          background: "#fff7ed",
                          borderColor: "#c2410c",
                          color: "#9a3412",
                        }}
                      >
                        מכירה
                      </span>
                    )}
                    {lead.existingCustomer && (
                      <span className="existing-tag">לקוח קיים</span>
                    )}

                    {/*
                      ליד שעבר לקונה מופיע כאן רק בתצוגה
                      שסימנת בה "כולל מכירה". בלי התווית
                      הזו לא הייתה שום דרך להבדיל אותו
                      מליד שלך, והיית מתקשר ללקוח של אלעד.
                    */}
                    {lead.origin === "sale" && (
                      <span
                        className="dup-tag"
                        style={{ background: "#fef0c7", color: "#b54708" }}
                      >
                        עבר לאלעד
                      </span>
                    )}
                    {(lead.duplicateOf || lead.entryCount > 1) && (
                      <span className="dup-tag">
                        {lead.entryCount > 1
                          ? `כפול · ${lead.entryCount}`
                          : "כפול"}
                      </span>
                    )}

                    {/*
                      ============================================
                       מספר שלא יכול להיות אמיתי
                      ============================================

                      ליד עם מספר שגוי הוא ליד אבוד: מתקשרים
                      ולא עונים, שולחים וואטסאפ ולא מגיע, ואין
                      שום סימן שהבעיה במספר ולא בלקוח.

                      התווית אומרת **מה** לא בסדר, כדי שתדע
                      מיד אם חסרה ספרה או שהקידומת שגויה.
                    */}
                    {badPhone(lead.phone) && (
                      <span
                        className="dup-tag"
                        style={{ background: "#fee4e2", color: "#b42318" }}
                        title={checkPhone(lead.phone).reason ?? ""}
                      >
                        מספר לא תקין
                      </span>
                    )}

                    {/* הערה שכתבת - כדי שתדע לפני שאתה מתקשר */}
                    {lead.hasNote && (
                      <span
                        className="dup-tag"
                        style={{ background: "#eef2f7", color: "#1b4d8f" }}
                      >
                        הערה
                      </span>
                    )}
                  </div>

                  {inlineFor(lead).length > 0 && (
                    <div className="meta">
                      {inlineFor(lead).map((part, i) => (
                        <span key={part.key} style={{ display: "contents" }}>
                          {i > 0 && <span>·</span>}
                          <span
                            className={
                              part.key === "status" ? "status-text" : ""
                            }
                            style={
                              part.key === "status"
                                ? { color: statusColor(lead.status, statuses) }
                                : undefined
                            }
                          >
                            {part.text}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {tagsFor(lead).length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {tagsFor(lead).map((tag) => (
                        <div
                          key={tag.key}
                          className="supplier-tag"
                          style={
                            tag.key === "subStatus"
                              ? { borderColor: "#1b4d8f", color: "#1b4d8f" }
                              : undefined
                          }
                        >
                          {tag.text}
                        </div>
                      ))}
                    </div>
                  )}
                </Link>

                <div className="row-actions">
                  <span onClick={(e) => e.stopPropagation()}>
                  <CallLink
                    className="row-btn call"
                    phone={dialPhone(lead.phone)}
                    mobileTemplate={dialerMobile}
                    desktopTemplate={dialerDesktop}
                    title="התקשר"
                  >
                    ✆
                  </CallLink>
                  </span>

                  {/*
                    צ'אט בוואטסאפ ישירות מהשורה, בלי להיכנס
                    לכרטיס ובלי להעתיק מספר.
                  */}
                  {waLink(lead.phone) && (
                    <span onClick={(e) => e.stopPropagation()}>
                      <a
                        className="row-btn"
                        href={waLink(lead.phone)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="פתח צ'אט בוואטסאפ"
                        style={{ color: "#1a7f37" }}
                      >
                        ⌨
                      </a>
                    </span>
                  )}

                  <button
                    className="row-btn"
                    aria-label="שנה סטטוס"
                    onClick={() => setSheetFor(lead)}
                  >
                    ⇄
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {campaignOpen && (
        <CampaignPicker
          campaigns={campaigns}
          selected={campaign}
          onSelect={setCampaign}
          onArchive={archiveCampaign}
          onClose={() => setCampaignOpen(false)}
          totalLabel={`${leads.length} לידים`}
          moneyTotals={money.totals}
          moneyLabel={
            money.totals
              ? `הוצאה, הכנסה ורווח לפי ${periodLabel(period, rangeFrom, rangeTo)}`
              : null
          }
        />
      )}

      {sheetFor && (
        <StatusSheet
          leadId={sheetFor.id}
          current={sheetFor.status}
          currentSub={sheetFor.subStatus}
          statuses={statuses}
          subStatuses={subStatuses}
          onClose={() => setSheetFor(null)}
        />
      )}
    </>
  );
}
