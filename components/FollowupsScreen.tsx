"use client";

import { useMemo, useState } from "react";

/**
 * ============================================================
 *  הודעות אוטומטיות ללקוח
 * ============================================================
 *
 *  **ארבעה דברים שהמסך הזה עושה אחרת מהמסך הישן, וכל
 *  אחד מהם סוגר תקלה שקרתה באמת:**
 *
 *  1. **הסטטוס נבחר מרשימה.** חוק שהצביע על שם שלא
 *     קיים לא ירה לעולם, בלי שום שגיאה.
 *  2. **התבנית נבחרת מרשימה**, ותבנית שנעלמה מסומנת
 *     באדום. `FOLLOWUP_2_TBD` נראה שם בדיוק כמו תבנית
 *     תקינה.
 *  3. **אין הערה חופשית.** במסך הישן הטקסט האפור אמר
 *     "אחרי 5 דקות" בזמן שהחוק היה מוגדר ל-0. קראת את
 *     ההערה והאמנת לה; המערכת הריצה את המספר.
 *  4. **משפט חי מתחת לכל סטטוס** שמראה מה באמת יקרה
 *     ללקוח, לפי שעה, מחושב מהנתונים עצמם.
 */

type Status = { name: string; color: string; category: string | null };
type Template = { name: string; label: string; preview: string };

type Step = {
  id: string;
  status: string;
  stepIndex: number;
  delayMinutes: number;
  templateName: string;
  pool: string;
  active: boolean;
  /** התבנית שהחוק מצביע עליה כבר לא קיימת */
  missing: boolean;
};

const UNITS: Array<{ key: string; label: string; minutes: number }> = [
  { key: "m", label: "דקות", minutes: 1 },
  { key: "h", label: "שעות", minutes: 60 },
  { key: "d", label: "ימים", minutes: 1440 },
];

function splitDelay(minutes: number): { amount: number; unit: string } {
  if (minutes > 0 && minutes % 1440 === 0)
    return { amount: minutes / 1440, unit: "d" };
  if (minutes > 0 && minutes % 60 === 0)
    return { amount: minutes / 60, unit: "h" };
  return { amount: minutes, unit: "m" };
}

function humanDelay(minutes: number): string {
  if (minutes === 0) return "מיד";
  const { amount, unit } = splitDelay(minutes);
  const label = UNITS.find((u) => u.key === unit)?.label ?? "דקות";
  return `אחרי ${amount} ${label}`;
}

/**
 * ============================================================
 *  המשפט החי
 * ============================================================
 *
 *  **זה מה שמחליף את ההערה החופשית ששיקרה.**
 *
 *  מחושב מהזמנים עצמם, ולכן אי אפשר שהוא יסתור את מה
 *  שיקרה בפועל. לקוח שעבר לסטטוס ב-10:00 - מתי בדיוק
 *  כל הודעה תצא אליו.
 */
function whenFrom(base: Date, minutes: number): string {
  const at = new Date(base.getTime() + minutes * 60_000);
  const clock = at.toLocaleTimeString("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const days = Math.floor(
    (new Date(at.toDateString()).getTime() -
      new Date(base.toDateString()).getTime()) /
      86_400_000
  );

  if (days === 0) return clock;
  if (days === 1) return `מחר ${clock}`;
  return `בעוד ${days} ימים ${clock}`;
}

export default function FollowupsScreen({
  statuses,
  templates,
  steps,
}: {
  statuses: Status[];
  templates: Template[];
  steps: Step[];
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState({ amount: "1", unit: "h", template: "" });
  const [draft, setDraft] = useState({ amount: "1", unit: "h", template: "" });

  const labelOf = useMemo(() => {
    const map = new Map(templates.map((t) => [t.name, t.label]));
    return (name: string) => map.get(name) ?? name;
  }, [templates]);

  /**
   * הסדר נגזר מהזמן ולא ממספר השלב.
   *
   * `stepIndex` משותף גם להתראות ולהעברות שחיות במסך
   * החוקים, ולכן הוא לא מתאר את סדר ההודעות.
   */
  const byStatus = useMemo(() => {
    const map = new Map<string, Step[]>();

    for (const step of steps) {
      const list = map.get(step.status) ?? [];
      list.push(step);
      map.set(step.status, list);
    }

    for (const list of map.values()) {
      list.sort((a, b) => a.delayMinutes - b.delayMinutes);
    }

    return map;
  }, [steps]);

  /**
   * סטטוסים שיש להם הודעות מוצגים ראשונים, ואחריהם כל
   * השאר - כדי שתוכל להוסיף הודעה לסטטוס שעדיין אין לו.
   */
  const ordered = useMemo(() => {
    const withSteps = statuses.filter((s) => byStatus.has(s.name));
    const without = statuses.filter((s) => !byStatus.has(s.name));
    return [...withSteps, ...without];
  }, [statuses, byStatus]);

  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setNote("");

    const res = await fetch("/api/followups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);

    const json = (await res?.json().catch(() => ({}))) ?? {};
    setBusy(false);

    if (res?.ok) {
      location.reload();
      return true;
    }

    setNote(typeof json.error === "string" ? json.error : "הפעולה נכשלה");
    return false;
  }

  const base = new Date();
  base.setHours(10, 0, 0, 0);

  return (
    <div className="app">
      <div className="topbar">
        <h1>
          הודעות אוטומטיות
          <span className="count">{steps.length} הודעות</span>
        </h1>
      </div>

      <div style={{ padding: "14px 16px 30px" }}>
        <div style={{ ...CARD, fontSize: 12.5, color: "#475569", lineHeight: 1.6 }}>
          מה נשלח ללקוח אחרי שינוי סטטוס, ומתי. הסטטוס נבחר מהרשימה שלך והתבנית
          מהתבניות שלך — <b>אי אפשר להצביע כאן על משהו שלא קיים.</b>
          <br />
          <span style={{ color: "#64748b" }}>
            המסך הזה מטפל <b>רק בהודעות ללקוח</b>. התראות אליך והעברות סטטוס
            אוטומטיות נשארו במסך החוקים.
          </span>
        </div>

        {note ? (
          <div
            style={{
              ...CARD,
              background: "#fef2f2",
              borderColor: "#fecaca",
              color: "#b42318",
              fontSize: 13,
            }}
          >
            {note}
          </div>
        ) : null}

        {ordered.map((status) => {
          const list = byStatus.get(status.name) ?? [];
          const live = list.filter((s) => s.active && !s.missing);

          return (
            <div key={status.name} style={BOX}>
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
                <span style={{ fontSize: 11.5, color: "#64748b" }}>
                  {list.length === 0
                    ? "אין הודעות"
                    : `${live.length} מתוך ${list.length} פעילות`}
                </span>
              </div>

              {list.map((step, i) =>
                editing === step.id ? (
                  /**
                   * ============================================================
                   *  עריכה במקום, בלי לפתוח מסך אחר
                   * ============================================================
                   *
                   *  אותם שדות בדיוק של ההוספה. שדה שלא תיגע בו
                   *  נשאר כפי שהוא - אין כאן "שמירה" שדורסת גם
                   *  את מה שלא שינית.
                   */
                  <div key={step.id} style={{ ...ROW, flexWrap: "wrap" }}>
                    <span style={NUM}>{i + 1}</span>
                    <span style={{ fontSize: 13 }}>אחרי</span>

                    <input
                      autoFocus
                      value={edit.amount}
                      inputMode="numeric"
                      onChange={(e) =>
                        setEdit((d) => ({
                          ...d,
                          amount: e.target.value.replace(/[^\d]/g, ""),
                        }))
                      }
                      style={{ ...INPUT, width: 56, textAlign: "center" }}
                    />

                    <select
                      value={edit.unit}
                      onChange={(e) =>
                        setEdit((d) => ({ ...d, unit: e.target.value }))
                      }
                      style={INPUT}
                    >
                      {UNITS.map((u) => (
                        <option key={u.key} value={u.key}>
                          {u.label}
                        </option>
                      ))}
                    </select>

                    {step.pool ? (
                      /**
                       * **שלב עם סבב תבניות לא מקבל כאן בחירת
                       * תבנית.** בחירה אחת הייתה מוחקת בשקט את
                       * כל הסבב, ואת ההשוואה בין הניסוחים שהוא
                       * קיים בשבילה. הזמן כן ניתן לשינוי.
                       */
                      <span
                        style={{
                          flex: 1,
                          fontSize: 12,
                          color: "#64748b",
                          minWidth: 170,
                        }}
                      >
                        {step.pool.split(",").length} תבניות בסבב — הסבב נערך
                        במסך החוקים
                      </span>
                    ) : (
                      <select
                        value={edit.template}
                        onChange={(e) =>
                          setEdit((d) => ({ ...d, template: e.target.value }))
                        }
                        style={{ ...INPUT, flex: 1, minWidth: 170 }}
                      >
                        {templates.map((t) => (
                          <option key={t.name} value={t.name}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      onClick={async () => {
                        const unit =
                          UNITS.find((u) => u.key === edit.unit)?.minutes ?? 1;

                        const ok = await call({
                          action: "update",
                          id: step.id,
                          delayMinutes: Number(edit.amount || 0) * unit,
                          ...(step.pool ? {} : { templateName: edit.template }),
                        });

                        if (ok) setEditing(null);
                      }}
                      disabled={busy}
                      style={{ ...PILL, background: "#1b4d8f", color: "#fff" }}
                    >
                      שמור
                    </button>

                    <button onClick={() => setEditing(null)} style={DEL}>
                      ביטול
                    </button>
                  </div>
                ) : (
                <div key={step.id} style={ROW}>
                  <span style={NUM}>{i + 1}</span>

                  <span style={{ fontSize: 13, minWidth: 94 }}>
                    {humanDelay(step.delayMinutes)}
                  </span>

                  <span style={{ flex: 1, fontSize: 13 }}>
                    {step.pool ? (
                      <span style={{ color: "#475569" }}>
                        {step.pool.split(",").length} תבניות בסבב
                      </span>
                    ) : (
                      <span style={{ color: step.missing ? "#b42318" : "#0f172a" }}>
                        {labelOf(step.templateName)}
                      </span>
                    )}

                    {step.missing ? (
                      <span
                        style={{
                          display: "block",
                          fontSize: 11.5,
                          color: "#b42318",
                          marginTop: 2,
                        }}
                      >
                        התבנית לא קיימת — ההודעה הזו לא תישלח לעולם
                      </span>
                    ) : null}
                  </span>

                  <button
                    onClick={() => call({ action: "toggle", id: step.id })}
                    disabled={busy}
                    style={{
                      ...PILL,
                      background: step.active ? "#dcfce7" : "#eef2f6",
                      color: step.active ? "#15803d" : "#64748b",
                    }}
                  >
                    {step.active ? "פעיל" : "כבוי"}
                  </button>

                  <button
                    onClick={() => {
                      const split = splitDelay(step.delayMinutes);
                      setEditing(step.id);
                      setEdit({
                        amount: String(split.amount),
                        unit: split.unit,
                        template: step.templateName,
                      });
                      setNote("");
                    }}
                    disabled={busy}
                    style={{ ...DEL, color: "#1b4d8f" }}
                  >
                    ערוך
                  </button>

                  <button
                    onClick={() => call({ action: "delete", id: step.id })}
                    disabled={busy}
                    style={DEL}
                  >
                    מחק
                  </button>
                </div>
                )
              )}

              {adding === status.name ? (
                <div style={{ ...ROW, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13 }}>אחרי</span>

                  <input
                    autoFocus
                    value={draft.amount}
                    inputMode="numeric"
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        amount: e.target.value.replace(/[^\d]/g, ""),
                      }))
                    }
                    style={{ ...INPUT, width: 56, textAlign: "center" }}
                  />

                  <select
                    value={draft.unit}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, unit: e.target.value }))
                    }
                    style={INPUT}
                  >
                    {UNITS.map((u) => (
                      <option key={u.key} value={u.key}>
                        {u.label}
                      </option>
                    ))}
                  </select>

                  <span style={{ fontSize: 13 }}>שלח</span>

                  <select
                    value={draft.template}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, template: e.target.value }))
                    }
                    style={{ ...INPUT, flex: 1, minWidth: 170 }}
                  >
                    <option value="">בחר תבנית…</option>
                    {templates.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={async () => {
                      const unit =
                        UNITS.find((u) => u.key === draft.unit)?.minutes ?? 1;

                      const ok = await call({
                        action: "create",
                        status: status.name,
                        templateName: draft.template,
                        delayMinutes: Number(draft.amount || 0) * unit,
                      });

                      if (ok) setAdding(null);
                    }}
                    disabled={busy || !draft.template}
                    style={{
                      ...PILL,
                      background: draft.template ? "#1b4d8f" : "#cbd5e1",
                      color: "#fff",
                    }}
                  >
                    הוסף
                  </button>

                  <button onClick={() => setAdding(null)} style={DEL}>
                    ביטול
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setAdding(status.name);
                    setDraft({ amount: "1", unit: "h", template: "" });
                    setNote("");
                  }}
                  style={ADD}
                >
                  + הוסף הודעה
                </button>
              )}

              <div style={SUMMARY}>
                {live.length === 0 ? (
                  <span style={{ color: "#92400e" }}>
                    לקוח שעובר לסטטוס הזה <b>לא יקבל שום הודעה</b>.
                  </span>
                ) : (
                  <>
                    לקוח שעבר ל<b>{status.name}</b> ב-10:00 יקבל:{" "}
                    {live.map((s, i) => (
                      <span key={s.id}>
                        {i > 0 ? " · " : ""}
                        <b>{whenFrom(base, s.delayMinutes)}</b>{" "}
                        {s.pool ? "אחת מהתבניות בסבב" : labelOf(s.templateName)}
                      </span>
                    ))}
                    .
                    <br />
                    אם הוא יענה באמצע — השליחה נדחית, והמערכת קוראת מה הוא כתב.
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================
 *  סגנונות
 * ========================================================= */

const CARD: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #dbe3ea",
  borderRadius: 14,
  padding: 13,
  marginBottom: 11,
};

const BOX: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #dbe3ea",
  borderRadius: 14,
  marginBottom: 11,
  overflow: "hidden",
};

const HEAD: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 9,
  padding: "11px 13px",
  background: "#fafcfd",
  borderBottom: "1px solid #eef2f6",
};

const ROW: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "9px 13px",
  borderBottom: "1px solid #f4f7f9",
};

const NUM: React.CSSProperties = {
  width: 20,
  height: 20,
  borderRadius: "50%",
  background: "#eef2f6",
  color: "#475569",
  fontSize: 11,
  fontWeight: 700,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};

const INPUT: React.CSSProperties = {
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  padding: "5px 8px",
  fontSize: 13,
  fontFamily: "inherit",
  background: "#fff",
};

const PILL: React.CSSProperties = {
  border: 0,
  borderRadius: 999,
  padding: "4px 11px",
  fontSize: 11.5,
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  flexShrink: 0,
};

const DEL: React.CSSProperties = {
  border: 0,
  background: "none",
  color: "#b42318",
  fontSize: 12,
  fontFamily: "inherit",
  cursor: "pointer",
  flexShrink: 0,
};

const ADD: React.CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "start",
  padding: "9px 13px",
  border: 0,
  borderTop: "1px dashed #e6ecf1",
  background: "#fff",
  color: "#1b4d8f",
  fontSize: 12.5,
  fontFamily: "inherit",
  cursor: "pointer",
};

const SUMMARY: React.CSSProperties = {
  fontSize: 11.5,
  color: "#334155",
  background: "#f0f7ff",
  borderTop: "1px solid #dbeafe",
  padding: "9px 13px",
  lineHeight: 1.65,
};
