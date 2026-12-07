"use client";

import type { Bucket, BucketSummary } from "@/lib/lead-buckets";

/**
 * ============================================================
 *  סרגל המספרים מעל הלידים
 * ============================================================
 *
 *  **מה שזה עונה עליו:** מתוך הלידים שנכנסו, כמה באמת
 *  היה איתם מה לעשות, כמה בעבודה עכשיו, וכמה נסגרו.
 *
 *  ============================================================
 *   למה כל קובייה היא כפתור
 *  ============================================================
 *
 *  מספר בלי דרך להגיע אליו הוא מספר שמעורר שאלה ולא
 *  עונה עליה. "18 לא רלוונטיים" מיד מוליד "אילו 18?",
 *  ולחיצה אחת צריכה להראות אותם.
 *
 *  **הלחיצה מסננת את אותה רשימה ולא פותחת מסך שני.** מסך
 *  נפרד היה אומר שתי תצוגות לאותם לידים, שמתחילות זהות
 *  ונפרדות עם כל עדכון - וזו בדיוק הטעות שכבר עלתה כאן
 *  ביוקר. הסינון נשאר חי עם התקופה, הקמפיין והחיפוש.
 */

const TILES: Array<{
  key: Bucket;
  label: string;
  color: string;
  bg: string;
}> = [
  { key: "relevant", label: "רלוונטיים", color: "#15803d", bg: "#16a34a" },
  { key: "working", label: "בטיפול", color: "#7c3aed", bg: "#7c3aed" },
  { key: "out", label: "לא רלוונטיים", color: "#b42318", bg: "#dc2626" },
  { key: "won", label: "סגירות", color: "#1b4d8f", bg: "#1b4d8f" },
];

export default function LeadStats({
  summary,
  active,
  onPick,
  periodLabel,
}: {
  summary: BucketSummary;
  active: Bucket | null;
  onPick: (bucket: Bucket | null) => void;
  periodLabel: string;
}) {
  if (summary.total === 0) return null;

  const value = (key: Bucket) =>
    key === "relevant"
      ? summary.relevant
      : key === "working"
        ? summary.working
        : key === "out"
          ? summary.out
          : summary.won;

  const percent = (key: Bucket) =>
    key === "relevant"
      ? `${summary.relevantPct}%`
      : key === "working"
        ? `${summary.workingPct}%`
        : key === "out"
          ? `${summary.outPct}%`
          : `${summary.wonOfRelevantPct}%`;

  const note = (key: Bucket) =>
    key === "relevant"
      ? `מתוך ${summary.total} לידים`
      : key === "working"
        ? "הצעה · שיחת המשך · פולואפ"
        : key === "out"
          ? "לא מעוניין · לקוח קיים · לא תקין"
          : `מהרלוונטיים · ${summary.wonOfTotalPct}% מהכל`;

  return (
    <div style={{ margin: "10px 0 12px" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: 8,
        }}
      >
        {TILES.map((tile) => {
          const on = active === tile.key;

          return (
            <button
              key={tile.key}
              onClick={() => onPick(on ? null : tile.key)}
              style={{
                position: "relative",
                overflow: "hidden",
                textAlign: "start",
                background: on ? "#f5f9ff" : "#fff",
                border: `1px solid ${on ? tile.bg : "#dbe3ea"}`,
                boxShadow: on ? `inset 0 0 0 1px ${tile.bg}` : "none",
                borderRadius: 14,
                padding: "11px 11px 10px",
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              <i
                style={{
                  position: "absolute",
                  insetInlineStart: 0,
                  top: 0,
                  bottom: 0,
                  width: 4,
                  background: tile.bg,
                }}
              />

              <div
                style={{
                  fontSize: 12.5,
                  color: "#475467",
                  fontWeight: 500,
                  marginBottom: 5,
                }}
              >
                {tile.label}
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 7,
                }}
              >
                <span
                  style={{
                    fontSize: 25,
                    fontWeight: 700,
                    lineHeight: 1,
                    color: tile.color,
                    letterSpacing: "-0.02em",
                  }}
                >
                  {value(tile.key)}
                </span>
                <span
                  style={{ fontSize: 13, fontWeight: 600, color: tile.color }}
                >
                  {percent(tile.key)}
                </span>
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: "#98a2b3",
                  marginTop: 4,
                  lineHeight: 1.35,
                }}
              >
                {note(tile.key)}
              </div>
            </button>
          );
        })}
      </div>

      {/* פס היחס, כדי לראות את התמונה בלי לקרוא מספרים */}
      <div
        style={{
          display: "flex",
          height: 5,
          borderRadius: 999,
          overflow: "hidden",
          background: "#eef2f6",
          marginTop: 9,
        }}
      >
        <i style={{ width: `${summary.relevantPct}%`, background: "#16a34a" }} />
        <i style={{ width: `${summary.outPct}%`, background: "#dc2626" }} />
      </div>

      <div
        style={{
          fontSize: 12,
          color: "#98a2b3",
          marginTop: 7,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span>{periodLabel}</span>

        {/**
         * **הדרך חזרה, תמיד במקום אחד.**
         *
         * בלי כפתור כזה אפשר להישאר בטעות בתוך קובייה,
         * לראות 18 לידים, ולחשוב שאלה כל הלידים.
         */}
        {active ? (
          <button
            onClick={() => onPick(null)}
            style={{
              marginInlineStart: "auto",
              background: "#1b4d8f",
              color: "#fff",
              border: "none",
              borderRadius: 999,
              padding: "6px 13px",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            → חזרה לכל הלידים
          </button>
        ) : null}
      </div>
    </div>
  );
}
