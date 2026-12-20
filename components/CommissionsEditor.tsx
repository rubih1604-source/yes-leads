"use client";

import { useMemo, useState } from "react";
import { CAT_CLOSED } from "@/lib/statuses";

/**
 * ============================================================
 *  עמלות
 * ============================================================
 *
 *  **מה שזה פותר.**
 *
 *  העמלות היו פזורות בין שני מסכים: עמלת הסטטוס בעורך
 *  הסטטוסים, ועמלת סוג הסגירה בעורך תתי-הסטטוסים. כדי
 *  לתמחר "2 ממירים" היית צריך לדעת שהמספר הזה חי בכלל
 *  במסך אחר, ולמצוא שם את השורה הנכונה.
 *
 *  כאן הכל במקום אחד, ומסודר לפי איך שחושבים על זה: סטטוס
 *  סגירה, ומתחתיו סוגי הסגירה שלו.
 *
 *  ============================================================
 *   למה מוצגים רק סטטוסי הסגירה
 *  ============================================================
 *
 *  עמלה על "אין מענה" היא מספר חסר משמעות. הרשימה נגזרת
 *  מהקטגוריה "סגירות", ולכן סטטוס שתוסיף לקטגוריה הזו
 *  יופיע כאן מעצמו - **בלי שאף אחד יצטרך לזכור לעדכן
 *  רשימה שנייה**.
 */

type Status = {
  id?: string;
  name: string;
  color: string;
  category?: string | null;
  won?: boolean;
  commission?: number | null;
};

type Sub = {
  id: string;
  statusName: string;
  name: string;
  commission?: number | null;
};

export default function CommissionsEditor({
  statuses,
  subStatuses,
}: {
  statuses: Status[];
  subStatuses: Sub[];
}) {
  /**
   * ============================================================
   *  שני סימנים לסגירה, ולא אחד
   * ============================================================
   *
   *  **זה לא עודפות - זה מה שמונע מסך ריק.**
   *
   *  סטטוס סגירה מסומן בשתי דרכים במערכת: קטגוריה
   *  "סגירות", וסימון `won`. רובם נושאים את שניהם, אבל
   *  סטטוס ותיק שנוצר לפני שהקטגוריות נכנסו עשוי לשאת רק
   *  את הסימון.
   *
   *  סינון לפי הקטגוריה בלבד היה מסתיר בדיוק אותם - ואתה
   *  היית פותח מסך עמלות ריק בלי להבין למה.
   *
   *  זו אותה הכרעה בדיוק שהקוביות עושות ב-`lead-buckets`.
   */
  const closing = useMemo(
    () =>
      statuses.filter(
        (s) => s.id && (s.category === CAT_CLOSED || s.won)
      ),
    [statuses]
  );

  /** מה ששונה ועוד לא נשמר. ריק = אין מה לשמור. */
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  const valueOf = (key: string, current: number | null | undefined) =>
    edits[key] ?? String(current ?? 0);

  function change(key: string, value: string) {
    setEdits((prev) => ({ ...prev, [key]: value }));
    setNote("");
  }

  /**
   * שומר רק את מה שבאמת השתנה.
   *
   * שמירה של כל השדות בכל לחיצה הייתה כותבת מחדש ערכים
   * שלא נגעת בהם, ומוחקת שינוי שנעשה במקביל ממכשיר אחר.
   */
  async function save() {
    const keys = Object.keys(edits);
    if (keys.length === 0) {
      setNote("אין שינויים לשמור");
      return;
    }

    setBusy(true);
    let saved = 0;
    let failed = 0;

    for (const key of keys) {
      const [kind, id] = key.split(":");
      const amount = Number(edits[key]);

      if (!Number.isFinite(amount) || amount < 0) {
        failed++;
        continue;
      }

      const url =
        kind === "status" ? `/api/statuses/${id}` : `/api/substatuses/${id}`;

      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commission: amount }),
      }).catch(() => null);

      if (res?.ok) saved++;
      else failed++;
    }

    setBusy(false);

    /**
     * **נאמר במפורש כמה נשמרו וכמה לא.** "נשמר" כללי על
     * פעולה שנכשלה חלקית הוא בדיוק הסוג של שקט שגרם כאן
     * בעבר לחפש שעות משהו שפשוט לא קרה.
     */
    if (failed === 0) {
      setEdits({});
      setNote(`נשמרו ${saved} עמלות`);
      setTimeout(() => location.reload(), 600);
    } else {
      setNote(`נשמרו ${saved}, נכשלו ${failed}. נסה שוב.`);
    }
  }

  async function addSub(statusName: string) {
    const name = newName.trim();
    if (!name) return;

    setBusy(true);

    const res = await fetch("/api/substatuses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statusName, name }),
    }).catch(() => null);

    setBusy(false);

    if (res?.ok) {
      setNewName("");
      setAdding(null);
      location.reload();
    } else {
      setNote("לא הצלחתי להוסיף. אולי השם כבר קיים.");
    }
  }

  if (closing.length === 0) {
    return (
      <>
        <div className="section-title">עמלות</div>
        <div style={CARD}>
          <div style={{ fontSize: 13, color: "#64748b" }}>
            אין סטטוסים בקטגוריית &quot;סגירות&quot;. שייך סטטוס לקטגוריה הזו
            בעורך הסטטוסים, והוא יופיע כאן.
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="section-title">עמלות</div>

      <div style={CARD}>
        <div
          style={{
            fontSize: 12.5,
            color: "#64748b",
            marginBottom: 13,
            lineHeight: 1.55,
          }}
        >
          כמה כסף אתה מקבל על כל סוג סגירה. המספרים האלה הם מה שמחשב את ההכנסה
          והרווח במסך ביצועי הקמפיינים וברשימת הקמפיינים.
          <br />
          <b>מוצגים כאן רק הסטטוסים שבקטגוריית &quot;סגירות&quot;.</b> סטטוס
          שתוסיף לקטגוריה הזו יופיע כאן לבד.
        </div>

        {closing.map((status) => {
          const subs = subStatuses.filter((s) => s.statusName === status.name);
          const base = Number(
            valueOf(`status:${status.id}`, status.commission) || 0
          );

          return (
            <div key={status.id} style={BOX}>
              <div style={HEAD}>
                <i
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    background: status.color,
                    flexShrink: 0,
                  }}
                />
                <b style={{ fontSize: 14, flex: 1 }}>{status.name}</b>

                <Field
                  value={valueOf(`status:${status.id}`, status.commission)}
                  onChange={(v) => change(`status:${status.id}`, v)}
                  suffix="ברירת מחדל"
                  warn={base === 0}
                />
              </div>

              {subs.map((sub) => (
                <div key={sub.id} style={ROW}>
                  <div style={{ flex: 1, fontSize: 13.5 }}>{sub.name}</div>
                  <Field
                    value={valueOf(`sub:${sub.id}`, sub.commission)}
                    onChange={(v) => change(`sub:${sub.id}`, v)}
                  />
                </div>
              ))}

              {adding === status.name ? (
                <div style={{ ...ROW, gap: 7 }}>
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addSub(status.name);
                      if (e.key === "Escape") setAdding(null);
                    }}
                    placeholder="למשל: 2 ממירים"
                    style={{
                      flex: 1,
                      border: "1px solid #cbd5e1",
                      borderRadius: 9,
                      padding: "6px 9px",
                      fontSize: 13.5,
                      fontFamily: "inherit",
                    }}
                  />
                  <button
                    onClick={() => addSub(status.name)}
                    disabled={busy}
                    style={SMALL_BTN}
                  >
                    הוסף
                  </button>
                  <button onClick={() => setAdding(null)} style={SMALL_BTN}>
                    ביטול
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setAdding(status.name);
                    setNewName("");
                  }}
                  style={ADD_BTN}
                >
                  + הוסף סוג סגירה
                </button>
              )}

              <div
                style={{
                  ...NOTE,
                  color: base === 0 ? "#92400e" : "#64748b",
                  background: base === 0 ? "#fffbeb" : "#f8fafc",
                }}
              >
                {base === 0
                  ? "לא הוגדרה עמלה — סגירות בסטטוס הזה נספרות, אבל מחושבות כ-₪0"
                  : `סוג שתשאיר ריק יקבל את ברירת המחדל של הסטטוס — ₪${base.toLocaleString("he-IL")}`}
              </div>
            </div>
          );
        })}

        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            marginTop: 12,
            flexWrap: "wrap",
          }}
        >
          <button
            onClick={save}
            disabled={busy}
            style={{
              border: 0,
              background: busy ? "#94a3b8" : "#1b4d8f",
              color: "#fff",
              borderRadius: 10,
              padding: "9px 18px",
              fontSize: 13.5,
              fontWeight: 600,
              fontFamily: "inherit",
              cursor: busy ? "default" : "pointer",
            }}
          >
            {busy ? "שומר…" : "שמור עמלות"}
          </button>

          {Object.keys(edits).length > 0 ? (
            <span style={{ fontSize: 12, color: "#92400e" }}>
              {Object.keys(edits).length} שינויים שלא נשמרו
            </span>
          ) : null}

          {note ? (
            <span style={{ fontSize: 12.5, color: "#334155" }}>{note}</span>
          ) : null}
        </div>
      </div>
    </>
  );
}

/* ============================================================
 *  חלקים קטנים
 * ========================================================= */

function Field({
  value,
  onChange,
  suffix,
  warn,
}: {
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  warn?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span style={{ fontSize: 12, color: "#64748b" }}>₪</span>
      <input
        value={value}
        inputMode="numeric"
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
        style={{
          width: 92,
          border: `1px solid ${warn ? "#f59e0b" : "#cbd5e1"}`,
          background: warn ? "#fffbeb" : "#fff",
          borderRadius: 9,
          padding: "6px 9px",
          fontSize: 13.5,
          fontFamily: "ui-monospace, Menlo, monospace",
        }}
      />
      {suffix ? (
        <span style={{ fontSize: 12, color: "#64748b" }}>{suffix}</span>
      ) : null}
    </div>
  );
}

const CARD: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #dbe3ea",
  borderRadius: 14,
  padding: 14,
  marginBottom: 11,
};

const BOX: React.CSSProperties = {
  border: "1px solid #e6ecf1",
  borderRadius: 12,
  marginBottom: 9,
  overflow: "hidden",
};

const HEAD: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 9,
  padding: "10px 12px",
  background: "#fafcfd",
  borderBottom: "1px solid #eef2f6",
  flexWrap: "wrap",
};

const ROW: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 9,
  padding: "9px 26px 9px 12px",
  borderBottom: "1px solid #f4f7f9",
};

const ADD_BTN: React.CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "start",
  padding: "9px 26px 9px 12px",
  border: 0,
  borderTop: "1px dashed #e6ecf1",
  background: "#fff",
  color: "#1b4d8f",
  fontSize: 12.5,
  fontFamily: "inherit",
  cursor: "pointer",
};

const SMALL_BTN: React.CSSProperties = {
  border: "1px solid #cbd5e1",
  background: "#fff",
  borderRadius: 9,
  padding: "6px 12px",
  fontSize: 12.5,
  fontFamily: "inherit",
  cursor: "pointer",
};

const NOTE: React.CSSProperties = {
  fontSize: 11.5,
  padding: "8px 12px",
  borderTop: "1px solid #eef2f6",
};
