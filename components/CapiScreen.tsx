"use client";

import { useEffect, useState } from "react";

/**
 * ============================================================
 *  פייסבוק · החזרת תוצאות
 * ============================================================
 *
 *  **מה שהמסך הזה עונה עליו:** האם מטא באמת יודעת מה קרה
 *  עם הלידים שהיא שלחה.
 *
 *  ============================================================
 *   למה מוצגות גם השורות שלא נשלחו
 *  ============================================================
 *
 *  מסך שמראה רק הצלחות הוא מסך שמרגיע. השאלה האמיתית
 *  היא תמיד "למה דווקא הליד הזה לא" - ולכן כישלון, המתנה
 *  וליד בלי מזהה פייסבוק מופיעים באותה טבלה, עם הסיבה
 *  כתובה לידם.
 */

type Row = {
  id: string;
  at: string;
  sentAt: string | null;
  state: string;
  eventName: string;
  stageLabel: string | null;
  status: string | null;
  reason: string | null;
  error: string | null;
  attempts: number;
  test: boolean;
  name: string;
  phone: string;
};

type Funnel = {
  bucket: string;
  event: string;
  label: string;
  count: number;
};

type Data = {
  configured: boolean;
  pixelId: string;
  apiVersion: string;
  crmName: string;
  lastSentAt: string | null;
  counts: { sent30: number; pending: number; failed: number; skipped: number };
  funnel: Funnel[];
  events: Row[];
};

const CARD: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #dbe3ea",
  borderRadius: 14,
  padding: "13px 14px",
  marginBottom: 11,
  position: "relative",
  overflow: "hidden",
};

const STRIP: React.CSSProperties = {
  position: "absolute",
  insetInlineStart: 0,
  top: 0,
  bottom: 0,
  width: 4,
};

const FUNNEL_COLOR: Record<string, string> = {
  relevant: "#2563eb",
  working: "#7c3aed",
  won: "#15803d",
  out: "#b42318",
};

const TILES: Array<{
  key: keyof Data["counts"];
  label: string;
  note: string;
  color: string;
}> = [
  { key: "sent30", label: "נשלחו", note: "30 יום אחרונים", color: "#16a34a" },
  { key: "pending", label: "ממתינים", note: "יוצאים בסבב הקרוב", color: "#f59e0b" },
  { key: "failed", label: "נכשלו", note: "אחרי כל הניסיונות", color: "#dc2626" },
  { key: "skipped", label: "לא נשלחים", note: "ליד בלי מזהה פייסבוק", color: "#94a3b8" },
];

function clock(value: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

function day(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "numeric",
  });
}

function ago(value: string | null) {
  if (!value) return "עדיין לא נשלח כלום";

  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);

  if (minutes < 1) return "שליחה אחרונה ממש עכשיו";
  if (minutes < 60) return `שליחה אחרונה לפני ${minutes} דקות`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `שליחה אחרונה לפני ${hours} שעות`;

  return `שליחה אחרונה ב-${day(value)}`;
}

export default function CapiScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function load() {
    const res = await fetch("/api/capi").catch(() => null);
    const json = await res?.json().catch(() => null);
    if (json && !json.error) setData(json as Data);
  }

  useEffect(() => {
    load();
  }, []);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setNote("");

    const res = await fetch("/api/capi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);

    const json = (await res?.json().catch(() => ({}))) ?? {};
    setNote(typeof json.note === "string" ? json.note : "");

    await load();
    setBusy(false);
  }

  if (!data) {
    return (
      <div style={{ padding: 18, color: "#64748b" }}>טוען…</div>
    );
  }

  const total = data.funnel.reduce((sum, f) => sum + f.count, 0);

  return (
    /**
     * ============================================================
     *  המעטפת היא `app`, כמו בכל מסך אחר
     * ============================================================
     *
     *  **כאן הייתה מעטפת משלי עם רוחב ומרכוז משלה**, והיא
     *  נכנסה מתחת לסרגל הצד. הסרגל הוא רצועה קבועה בצד
     *  ההתחלתי במסך רחב, ו-`globals.css` מזיז בשבילו את
     *  `.app` - מי שלא משתמש במחלקה הזו פשוט לא מוזז.
     *
     *  זו הסיבה שאין כאן רוחב כתוב ביד: שינוי ברוחב הסרגל
     *  צריך להזיז את כל המסכים יחד, ולא את כולם חוץ מזה.
     */
    <div className="app">
      <div className="topbar">
        <h1>
          פייסבוק
          <span className="count">החזרת תוצאות</span>
        </h1>
      </div>

      <div style={{ padding: "14px 16px 24px" }}>
      <div style={{ color: "#64748b", fontSize: 13, marginBottom: 14 }}>
        מה שהמערכת מחזירה למטא על כל ליד, כדי שהיא תביא עוד כאלה שנסגרים
      </div>

      {/* ---------- מצב החיבור ---------- */}
      <div style={CARD}>
        <i
          style={{ ...STRIP, background: data.configured ? "#16a34a" : "#dc2626" }}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: data.configured ? "#16a34a" : "#dc2626",
            }}
          />
          <b style={{ fontSize: 14.5 }}>
            {data.configured ? "מחובר" : "לא מחובר"}
          </b>

          {data.configured ? (
            <span
              style={{
                fontFamily: "ui-monospace, Menlo, monospace",
                fontSize: 12.5,
                color: "#334155",
              }}
            >
              ערכת נתונים {data.pixelId} · {data.apiVersion}
            </span>
          ) : (
            <span style={{ fontSize: 13, color: "#b42318" }}>
              חסרים FB_PIXEL_ID או FB_CAPI_TOKEN ברנדר. עד שיוגדרו, שום דבר לא
              נשלח ולא נרשם.
            </span>
          )}

          <span
            style={{
              marginInlineStart: "auto",
              fontSize: 12.5,
              color: "#64748b",
            }}
          >
            {ago(data.lastSentAt)}
          </span>
        </div>
      </div>

      {/* ---------- הקוביות ---------- */}
      <div
        style={{
          display: "grid",
          /**
           * ארבע קוביות במסך רחב, שתיים בטלפון - בלי
           * שאילתת מדיה. ארבע קוביות ברוחב טלפון הופכות
           * את המספרים לבלתי קריאים.
           */
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: 8,
          marginBottom: 11,
        }}
      >
        {TILES.map((tile) => (
          <div key={tile.key} style={{ ...CARD, marginBottom: 0, padding: "11px 11px 10px" }}>
            <i style={{ ...STRIP, background: tile.color }} />
            <b style={{ display: "block", fontSize: 25, lineHeight: 1.1 }}>
              {data.counts[tile.key]}
            </b>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{tile.label}</div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 3 }}>
              {tile.note}
            </div>
          </div>
        ))}
      </div>

      {/* ---------- הפאנל ---------- */}
      <div style={CARD}>
        <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 9 }}>
          מה מטא יודעת על החודש הזה
        </div>

        {total === 0 ? (
          <div style={{ fontSize: 13, color: "#64748b" }}>
            עדיין לא נשלח אף אירוע החודש. כל שינוי סטטוס מכאן והלאה נרשם ויוצא
            בסבב הקרוב של המנוע.
          </div>
        ) : (
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            {data.funnel.map((step) => (
              <div
                key={step.event}
                style={{
                  flex: "1 1 120px",
                  borderRadius: 11,
                  padding: "9px 10px",
                  color: "#fff",
                  background: FUNNEL_COLOR[step.bucket] ?? "#64748b",
                }}
              >
                <b style={{ display: "block", fontSize: 21, lineHeight: 1.15 }}>
                  {step.count}
                </b>
                <span style={{ fontSize: 11.5, opacity: 0.93 }}>{step.label}</span>
                <span
                  style={{
                    display: "block",
                    marginTop: 3,
                    fontSize: 10,
                    opacity: 0.9,
                    fontFamily: "ui-monospace, Menlo, monospace",
                  }}
                >
                  {step.event}
                </span>
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: 12, color: "#64748b", marginTop: 9 }}>
          בפייסבוק בוחרים <b>Converted</b> כאירוע שהקמפיין מתכוון אליו. משם היא
          לומדת להביא לידים שדומים לאלה שסגרת, ולא לאלה שרק השאירו פרטים.
        </div>
      </div>

      {/* ---------- האירועים ---------- */}
      <div style={CARD}>
        <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 9 }}>
          אירועים אחרונים
        </div>

        {data.events.length === 0 ? (
          <div style={{ fontSize: 13, color: "#64748b" }}>
            אין עדיין אירועים.
          </div>
        ) : (
          /** בטלפון הטבלה נגללת לצדדים ולא שוברת את המסך */
          <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 420 }}>
            <thead>
              <tr>
                {["מתי", "ליד", "שלב", "תוצאה"].map((head, i) => (
                  <th
                    key={head}
                    style={{
                      textAlign: "start",
                      fontSize: 11.5,
                      color: "#64748b",
                      fontWeight: 600,
                      padding: "0 6px 7px",
                      borderBottom: "1px solid #eef2f6",
                      width: i === 0 ? 92 : i === 2 ? 170 : undefined,
                    }}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.events.map((row) => (
                <tr key={row.id}>
                  <td style={CELL}>
                    {clock(row.at)}
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>
                      {day(row.at)}
                    </div>
                  </td>

                  <td style={CELL}>
                    <span style={{ fontWeight: 600 }}>{row.name}</span>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "#64748b",
                        fontFamily: "ui-monospace, Menlo, monospace",
                      }}
                    >
                      {row.phone}
                    </div>
                  </td>

                  <td style={CELL}>
                    {row.stageLabel ?? "—"}
                    {row.stageLabel ? (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "#475569",
                          fontFamily: "ui-monospace, Menlo, monospace",
                        }}
                      >
                        {row.eventName}
                        {row.test ? " · בדיקה" : ""}
                      </div>
                    ) : null}
                  </td>

                  <td style={CELL}>
                    <Verdict row={row} busy={busy} onRetry={() => act({ action: "retry", id: row.id })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* ---------- בדיקה ---------- */}
      <div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }}>
        <button
          onClick={() => act({ action: "test" })}
          disabled={busy}
          style={{
            border: 0,
            background: busy ? "#94a3b8" : "#1b4d8f",
            color: "#fff",
            borderRadius: 10,
            padding: "9px 16px",
            fontSize: 13.5,
            fontWeight: 600,
            fontFamily: "inherit",
            cursor: busy ? "default" : "pointer",
          }}
        >
          {busy ? "שולח…" : "שלח אירוע בדיקה למטא"}
        </button>

        <span style={{ fontSize: 12, color: "#64748b" }}>
          מאמת שהחיבור חי, בלי לזהם את הנתונים האמיתיים
        </span>
      </div>

      {note ? (
        <div
          style={{
            marginTop: 10,
            background: "#f1f5f9",
            border: "1px solid #dbe3ea",
            borderRadius: 10,
            padding: "9px 11px",
            fontSize: 13,
          }}
        >
          {note}
        </div>
      ) : null}
      </div>
    </div>
  );
}

const CELL: React.CSSProperties = {
  padding: "9px 6px",
  borderBottom: "1px solid #f1f5f9",
  verticalAlign: "middle",
};

const PILL: React.CSSProperties = {
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11.5,
  fontWeight: 600,
};

function Verdict({
  row,
  busy,
  onRetry,
}: {
  row: Row;
  busy: boolean;
  onRetry: () => void;
}) {
  if (row.state === "sent") {
    return <span style={{ ...PILL, background: "#dcfce7", color: "#15803d" }}>✓ נשלח</span>;
  }

  if (row.state === "pending") {
    return (
      <>
        <span style={{ ...PILL, background: "#fef3c7", color: "#92400e" }}>
          ⏳ ממתין
        </span>
        {row.error ? (
          <div style={{ fontSize: 11.5, color: "#92400e", marginTop: 2 }}>
            ניסיון {row.attempts} · {row.error}
          </div>
        ) : null}
      </>
    );
  }

  if (row.state === "failed") {
    return (
      <>
        <span style={{ ...PILL, background: "#fee2e2", color: "#b42318" }}>
          ✗ נכשל
        </span>
        <button
          onClick={onRetry}
          disabled={busy}
          style={{
            marginInlineStart: 6,
            border: "1px solid #cbd5e1",
            background: "#fff",
            borderRadius: 9,
            padding: "4px 10px",
            fontSize: 12,
            fontFamily: "inherit",
            cursor: busy ? "default" : "pointer",
          }}
        >
          נסה שוב
        </button>
        {row.error ? (
          <div style={{ fontSize: 11.5, color: "#b42318", marginTop: 2 }}>
            {row.error}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      <span style={{ ...PILL, background: "#eef2f6", color: "#64748b" }}>
        לא נשלח
      </span>
      {row.reason ? (
        <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
          {row.reason}
        </div>
      ) : null}
    </>
  );
}
