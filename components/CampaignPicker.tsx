"use client";

import { useMemo, useState } from "react";

/**
 * ============================================================
 *  בחירת קמפיין
 * ============================================================
 *
 *  **הבעיה שזה פותר.** רשימת הקמפיינים גדלה עם כל חודש,
 *  ואחרי שנה יש בה עשרות שמות - רובם של קמפיינים שכבר
 *  לא רצים. הקמפיין שהעלית הבוקר נקבר באמצע.
 *
 *  ============================================================
 *   שלוש החלטות שקובעות את כל המסך
 *  ============================================================
 *
 *  **המיון הוא לפי הליד האחרון, לא לפי תאריך הפתיחה.**
 *  קמפיין ישן שעדיין מביא לידים חשוב לך יותר מקמפיין
 *  חדש שמת. המיון צריך לשקף מה רץ, לא מה נפתח.
 *
 *  **הארכיון מסתיר מהרשימה ולא מוחק כלום.** הלידים
 *  נשארים, נספרים בכל הדוחות, ומופיעים בסינון אם תחזיר
 *  את הקמפיין. זו הסתרה, לא פעולה הרסנית.
 *
 *  **אותו רכיב משרת את מסך הלידים ואת מסך המכירה.** שתי
 *  רשימות קמפיינים נפרדות היו מתחילות זהות ונפרדות עם
 *  כל עדכון - וזו הטעות שכבר עלתה כאן ביוקר יותר מפעם
 *  אחת.
 */

export type CampaignRow = {
  name: string;
  count: number;
  /** מתי נכנס הליד האחרון. ריק = לא ידוע */
  lastAt?: string | null;
  /** מתי נכנס הליד הראשון */
  firstAt?: string | null;
  /** בארכיון = לא מופיע ברשימה הרגילה */
  archived?: boolean;
  /** תווית נוספת לצד השם, למשל מחיר לליד */
  note?: string | null;
};

const MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
];

function monthKey(iso?: string | null): string {
  if (!iso) return "ללא תאריך";

  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "ללא תאריך";

  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function shortDate(iso?: string | null): string {
  if (!iso) return "";

  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  return `${d.getDate()}.${d.getMonth() + 1}`;
}

/** "אתמול", "לפני 3 ימים" - קריא יותר מתאריך כשזה טרי */
function ago(iso?: string | null): string {
  if (!iso) return "";

  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";

  const days = Math.floor((Date.now() - then) / 86_400_000);

  if (days <= 0) return "היום";
  if (days === 1) return "אתמול";
  if (days < 7) return `לפני ${days} ימים`;

  return shortDate(iso);
}

export default function CampaignPicker({
  campaigns,
  selected,
  onSelect,
  onArchive,
  onClose,
  title = "סינון לפי קמפיין",
  totalLabel,
}: {
  campaigns: CampaignRow[];
  selected: string | null;
  onSelect: (name: string | null) => void;
  /** ריק = בלי ארכיון במסך הזה */
  onArchive?: (name: string, archived: boolean) => void;
  onClose: () => void;
  title?: string;
  totalLabel?: string;
}) {
  const [showArchive, setShowArchive] = useState(false);
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState("");

  const { live, archived } = useMemo(() => {
    const needle = q.trim();

    const sorted = [...campaigns]
      .filter((c) => (needle ? c.name.includes(needle) : true))
      .sort((a, b) => {
        /**
         * בלי תאריך יורד לסוף.
         *
         * אחרת קמפיין שלא ידוע מתי קיבל ליד היה קופץ
         * לראש הרשימה ודוחף את מה שבאמת רץ למטה.
         */
        const at = a.lastAt ? new Date(a.lastAt).getTime() : -1;
        const bt = b.lastAt ? new Date(b.lastAt).getTime() : -1;

        if (at !== bt) return bt - at;
        return b.count - a.count;
      });

    return {
      live: sorted.filter((c) => !c.archived),
      archived: sorted.filter((c) => c.archived),
    };
  }, [campaigns, q]);

  /** כותרות חודש, כדי שהסדר יהיה מובן ולא רק נכון */
  const grouped = useMemo(() => {
    const out: Array<{ month: string; rows: CampaignRow[] }> = [];

    for (const row of live) {
      const key = monthKey(row.lastAt);
      const last = out[out.length - 1];

      if (last && last.month === key) last.rows.push(row);
      else out.push({ month: key, rows: [row] });
    }

    return out;
  }, [live]);

  const row = (c: CampaignRow, inArchive: boolean) => (
    <div
      key={c.name}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "11px 12px",
        border: `1px solid ${selected === c.name ? "#1b4d8f" : "#dbe3ea"}`,
        boxShadow: selected === c.name ? "inset 0 0 0 1px #1b4d8f" : "none",
        background: selected === c.name ? "#f5f9ff" : "#fff",
        borderRadius: 12,
        marginBottom: 7,
        opacity: inArchive ? 0.65 : 1,
      }}
    >
      <button
        onClick={() => {
          onSelect(selected === c.name ? null : c.name);
          onClose();
        }}
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: "start",
          background: "none",
          border: "none",
          padding: 0,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        <div style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.3 }}>
          {c.name}
        </div>
        <div style={{ fontSize: 12, color: "#98a2b3", marginTop: 3 }}>
          {c.lastAt ? `אחרון ${ago(c.lastAt)}` : "בלי לידים בטווח"}
          {c.firstAt ? ` · נפתח ${shortDate(c.firstAt)}` : ""}
          {c.note ? ` · ${c.note}` : ""}
        </div>
      </button>

      <span
        style={{
          fontSize: 12.5,
          fontWeight: 700,
          color: "#475467",
          background: "#f7f9fb",
          border: "1px solid #dbe3ea",
          borderRadius: 999,
          padding: "3px 10px",
          flexShrink: 0,
        }}
      >
        {c.count}
      </span>

      {onArchive && (editing || inArchive) ? (
        <button
          onClick={() => onArchive(c.name, !inArchive)}
          title={inArchive ? "החזר לרשימה" : "הסתר מהרשימה"}
          style={{
            width: 34,
            height: 34,
            flexShrink: 0,
            border: "1px solid #dbe3ea",
            background: "#fff",
            borderRadius: 9,
            fontSize: 14,
            color: "#98a2b3",
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          {inArchive ? "↩" : "✕"}
        </button>
      ) : null}
    </div>
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(16,24,40,.45)",
        display: "flex",
        alignItems: "flex-end",
        zIndex: 60,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          width: "100%",
          maxHeight: "88vh",
          overflow: "auto",
          borderRadius: "16px 16px 0 0",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "14px 16px",
            borderBottom: "1px solid #dbe3ea",
            position: "sticky",
            top: 0,
            background: "#fff",
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18.5, fontWeight: 700 }}>{title}</h2>

          {onArchive ? (
            <button
              className="btn"
              onClick={() => setEditing(!editing)}
              style={{
                marginInlineStart: "auto",
                fontSize: 13,
                ...(editing
                  ? { background: "#1b4d8f", color: "#fff", borderColor: "#1b4d8f" }
                  : {}),
              }}
            >
              {editing ? "סיום" : "עריכה"}
            </button>
          ) : null}

          <button
            className="btn"
            onClick={onClose}
            style={{
              fontSize: 13,
              ...(onArchive ? {} : { marginInlineStart: "auto" }),
            }}
          >
            סגור
          </button>
        </div>

        <div style={{ padding: "10px 16px 28px" }}>
          <div style={{ fontSize: 12.5, color: "#98a2b3", marginBottom: 10 }}>
            {editing
              ? "לחיצה על ✕ מסתירה קמפיין מהרשימה. הלידים שלו נשארים ונספרים בדוחות."
              : "ממוין מהחדש לישן — מה שרץ עכשיו תמיד למעלה."}
          </div>

          {campaigns.length > 6 ? (
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="חיפוש קמפיין"
              style={{
                width: "100%",
                padding: "10px 12px",
                border: "1px solid #dbe3ea",
                borderRadius: 10,
                fontSize: 14.5,
                fontFamily: "inherit",
                marginBottom: 10,
                boxSizing: "border-box",
              }}
            />
          ) : null}

          <button
            onClick={() => {
              onSelect(null);
              onClose();
            }}
            style={{
              width: "100%",
              padding: 11,
              border: `1px ${selected === null ? "solid #1b4d8f" : "dashed #dbe3ea"}`,
              background: selected === null ? "#f5f9ff" : "#f7f9fb",
              color: "#475467",
              borderRadius: 12,
              fontSize: 14,
              fontFamily: "inherit",
              cursor: "pointer",
              marginBottom: 4,
            }}
          >
            כל הקמפיינים{totalLabel ? ` · ${totalLabel}` : ""}
          </button>

          {grouped.map((group) => (
            <div key={group.month}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#98a2b3",
                  margin: "14px 0 7px",
                }}
              >
                {group.month}
              </div>
              {group.rows.map((c) => row(c, false))}
            </div>
          ))}

          {live.length === 0 ? (
            <div
              style={{
                fontSize: 13.5,
                color: "#98a2b3",
                textAlign: "center",
                padding: "22px 0",
              }}
            >
              {q.trim() ? "אין קמפיין בשם הזה" : "אין קמפיינים בטווח הזה"}
            </div>
          ) : null}

          {archived.length > 0 ? (
            <>
              <button
                onClick={() => setShowArchive(!showArchive)}
                style={{
                  width: "100%",
                  marginTop: 14,
                  padding: 11,
                  border: "1px solid #dbe3ea",
                  borderRadius: 12,
                  background: "#f7f9fb",
                  color: "#475467",
                  fontSize: 13.5,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                {showArchive ? "▾" : "▸"} קמפיינים בארכיון
                <span
                  style={{
                    marginInlineStart: "auto",
                    background: "#eef2f6",
                    borderRadius: 999,
                    padding: "2px 9px",
                    fontSize: 12,
                    color: "#98a2b3",
                  }}
                >
                  {archived.length}
                </span>
              </button>

              {showArchive ? (
                <div style={{ marginTop: 10 }}>
                  {archived.map((c) => row(c, true))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
