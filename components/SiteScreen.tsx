"use client";

import { useEffect, useState } from "react";

/**
 * ============================================================
 *  לידים מהאתר
 * ============================================================
 *
 *  **הרעיון בשורה אחת:** האתר שולח ליד עם קטגוריה וחברה,
 *  וכאן אתה קובע לאן כל שילוב כזה עובר.
 *
 *  ============================================================
 *   למה אין כאן שדות של כתובת וטוקן
 *  ============================================================
 *
 *  **כי זה היה מנגנון שליחה שני.** היעדים כבר קיימים
 *  במערכת כ"קונים", עם הכתובת, הטוקן, מיפוי השדות
 *  והבדיקות. כאן רק בוחרים לאיזה מהם לשלוח.
 *
 *  זה גם מה שהופך את **השכפול** לזול ובטוח: הוא לא מעתיק
 *  הגדרות, הוא מצביע על אותו קונה. שינוי אחד בכתובת
 *  מתעדכן בכל הקטגוריות יחד, ואין עותקים שמתחילים זהים
 *  ונפרדים עם כל עדכון.
 */

type Buyer = {
  id: string;
  name: string;
  webhookUrl: string | null;
  sendEnabled: boolean;
};

type Company = {
  id: string;
  name: string;
  aliases: string | null;
  active: boolean;
  buyerId: string | null;
  buyer: Buyer | null;
};

type Category = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  companies: Company[];
};

export default function SiteScreen({ origin }: { origin: string }) {
  const [siteName, setSiteName] = useState("האתר");
  const [tokenSet, setTokenSet] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Company | null>(null);
  const [dupTo, setDupTo] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  async function load() {
    const res = await fetch("/api/site").catch(() => null);
    const data = (await res?.json().catch(() => ({}))) ?? {};

    setSiteName(data.siteName ?? "האתר");
    setTokenSet(Boolean(data.tokenSet));
    setCategories(Array.isArray(data.categories) ? data.categories : []);
    setBuyers(Array.isArray(data.buyers) ? data.buyers : []);
  }

  useEffect(() => {
    load();
  }, []);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setNote("");

    const res = await fetch("/api/site", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);

    const data = (await res?.json().catch(() => ({}))) ?? {};

    setBusy(false);

    if (!res?.ok || data.error) {
      setNote(data.error || "הפעולה נכשלה");
      return null;
    }

    await load();
    return data as Record<string, unknown>;
  }

  const hookUrl = `${origin}/api/webhooks/site?token=הטוקן-שלך`;

  const connected = (c: Category) =>
    c.companies.filter((x) => x.buyerId).length;

  return (
    <div className="app">
      <div className="topbar">
        <h1>
          אתר
          <span className="count">{siteName}</span>
        </h1>
      </div>

      <div
        style={{
          fontSize: 13.5,
          color: "#475467",
          lineHeight: 1.7,
          margin: "4px 0 14px",
        }}
      >
        לידים מהאתר נכנסים לכאן, ומכאן עוברים לספק לפי הקטגוריה והחברה
        שהלקוח בחר. הם נכנסים <strong>בדיוק כמו ליד מפייסבוק</strong> —
        אותן התראות, אותם חוקים, אותו בוט.
      </div>

      {/* ---------- הכתובת הנכנסת ---------- */}
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12.5, color: "#667085", marginBottom: 6 }}>
          הכתובת שמדביקים באתר
        </div>

        <div
          style={{
            direction: "ltr",
            textAlign: "left",
            fontSize: 12,
            color: "#475467",
            background: "#f7f9fb",
            border: "1px solid #dbe3ea",
            borderRadius: 8,
            padding: "9px 10px",
            wordBreak: "break-all",
          }}
        >
          {hookUrl}
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button
            className="btn"
            style={{ fontSize: 13 }}
            onClick={() => {
              navigator.clipboard?.writeText(hookUrl).catch(() => null);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? "הועתק" : "העתק"}
          </button>
        </div>

        {!tokenSet ? (
          <div
            style={{
              marginTop: 10,
              fontSize: 12.5,
              background: "#fef3f2",
              color: "#b42318",
              padding: "9px 11px",
              borderRadius: 8,
              lineHeight: 1.6,
            }}
          >
            <strong>הדלת סגורה.</strong> צריך להגדיר ברנדר משתנה בשם{" "}
            <code>SITE_WEBHOOK_TOKEN</code> ולהשתמש בערך שלו ככתובת. בלי זה
            כל פנייה נדחית — וזה בכוונה, כדי שכתובת ציבורית לא תמלא לך את
            הרשימה בזבל.
          </div>
        ) : null}
      </div>

      {/* ---------- הקטגוריות ---------- */}
      <div style={{ fontSize: 12.5, color: "#98a2b3", margin: "0 2px 8px" }}>
        לחיצה על קטגוריה פותחת את החברות שבה. לכל חברה יעד משלה.
      </div>

      {categories.map((cat) => (
        <div className="card" key={cat.id} style={{ marginBottom: 10, padding: 0 }}>
          <button
            onClick={() => setOpen(open === cat.id ? null : cat.id)}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: 13,
              background: "none",
              border: "none",
              fontFamily: "inherit",
              cursor: "pointer",
              textAlign: "start",
            }}
          >
            <span style={{ color: "#98a2b3", fontSize: 13 }}>
              {open === cat.id ? "▾" : "▸"}
            </span>
            <span style={{ fontWeight: 600, fontSize: 15.5 }}>{cat.name}</span>
            <span
              style={{
                marginInlineStart: "auto",
                fontSize: 12.5,
                color: "#98a2b3",
              }}
            >
              {connected(cat)} מתוך {cat.companies.length} מחוברות
            </span>
          </button>

          {open === cat.id ? (
            <>
              {cat.companies.map((co) => (
                <div
                  key={co.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "11px 13px",
                    borderTop: "1px solid #dbe3ea",
                    background: "#f7f9fb",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 500 }}>
                      {co.name}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        marginTop: 2,
                        color: co.buyer ? "#98a2b3" : "#b42318",
                      }}
                    >
                      {co.buyer
                        ? co.buyer.name
                        : "אין יעד — הליד יישאר אצלך"}
                    </div>
                  </div>

                  <span
                    style={{
                      marginInlineStart: "auto",
                      fontSize: 11.5,
                      padding: "3px 9px",
                      borderRadius: 999,
                      fontWeight: 600,
                      background: co.buyerId ? "#ecfdf3" : "#f2f4f7",
                      color: co.buyerId ? "#12805c" : "#98a2b3",
                    }}
                  >
                    {co.buyerId ? "מחובר" : "לא מחובר"}
                  </span>

                  <button
                    className="btn"
                    style={{ fontSize: 12.5, padding: "6px 10px" }}
                    onClick={() => {
                      setEditing(co);
                      setDupTo([]);
                      setNote("");
                    }}
                  >
                    {co.buyerId ? "ערוך" : "חבר"}
                  </button>
                </div>
              ))}

              <div
                style={{
                  borderTop: "1px solid #dbe3ea",
                  padding: 11,
                  background: "#f7f9fb",
                }}
              >
                {adding === cat.id ? (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      autoFocus
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="שם החברה"
                      style={{
                        flex: 1,
                        padding: "8px 10px",
                        border: "1px solid #dbe3ea",
                        borderRadius: 8,
                        fontSize: 14,
                        fontFamily: "inherit",
                      }}
                    />
                    <button
                      className="btn primary"
                      style={{ fontSize: 13 }}
                      disabled={busy}
                      onClick={async () => {
                        if (!newName.trim()) return;
                        await send({
                          action: "company",
                          categoryId: cat.id,
                          name: newName,
                        });
                        setNewName("");
                        setAdding(null);
                      }}
                    >
                      הוסף
                    </button>
                    <button
                      className="btn"
                      style={{ fontSize: 13 }}
                      onClick={() => {
                        setAdding(null);
                        setNewName("");
                      }}
                    >
                      ביטול
                    </button>
                  </div>
                ) : (
                  <button
                    className="btn"
                    style={{ fontSize: 13 }}
                    onClick={() => setAdding(cat.id)}
                  >
                    הוסף חברה
                  </button>
                )}
              </div>
            </>
          ) : null}
        </div>
      ))}

      {note && !editing ? (
        <div style={{ color: "#b42318", fontSize: 13, marginTop: 8 }}>
          {note}
        </div>
      ) : null}

      {/* ============================================================
       *  חיבור חברה ליעד
       * ========================================================= */}
      {editing ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(16,24,40,.45)",
            display: "flex",
            alignItems: "flex-end",
            zIndex: 50,
          }}
          onClick={() => setEditing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              width: "100%",
              maxHeight: "88vh",
              overflow: "auto",
              borderRadius: "16px 16px 0 0",
              padding: "16px 16px 28px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 19 }}>{editing.name}</h2>
              <button
                className="btn"
                style={{ marginInlineStart: "auto", fontSize: 13 }}
                onClick={() => setEditing(null)}
              >
                סגור
              </button>
            </div>

            <label style={{ fontSize: 12.5, color: "#667085" }}>
              לאן הליד עובר
            </label>
            <select
              value={editing.buyerId ?? ""}
              onChange={async (e) => {
                const buyerId = e.target.value || null;
                setEditing({ ...editing, buyerId });
                await send({
                  action: "set_buyer",
                  companyId: editing.id,
                  buyerId,
                });
              }}
              style={{
                width: "100%",
                padding: "11px 12px",
                border: "1px solid #dbe3ea",
                borderRadius: 9,
                fontSize: 14.5,
                fontFamily: "inherit",
                margin: "6px 0 4px",
              }}
            >
              <option value="">נשאר אצלי — לא עובר לאף אחד</option>
              {buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.webhookUrl ? "" : " (בלי כתובת)"}
                  {b.sendEnabled ? "" : " (שליחה כבויה)"}
                </option>
              ))}
            </select>

            <div
              style={{
                fontSize: 12.5,
                color: "#667085",
                lineHeight: 1.6,
                marginBottom: 12,
              }}
            >
              הכתובת, הטוקן ומיפוי השדות יושבים על הקונה עצמו, במסך
              &quot;קונים&quot;. <strong>כאן רק בוחרים לאיזה מהם לשלוח</strong>
              {" "}— ככה אין שתי הגדרות שמתחילות זהות ונפרדות.
            </div>

            <label style={{ fontSize: 12.5, color: "#667085" }}>
              שמות נוספים שהאתר עשוי לשלוח (מופרדים בפסיק)
            </label>
            <input
              defaultValue={editing.aliases ?? ""}
              placeholder="HOT, hot mobile, הוט־מובייל"
              onBlur={async (e) => {
                await send({
                  action: "company",
                  companyId: editing.id,
                  aliases: e.target.value,
                });
              }}
              style={{
                width: "100%",
                padding: "10px 12px",
                border: "1px solid #dbe3ea",
                borderRadius: 9,
                fontSize: 14,
                fontFamily: "inherit",
                margin: "6px 0 4px",
              }}
            />
            <div
              style={{
                fontSize: 12,
                color: "#98a2b3",
                lineHeight: 1.6,
                marginBottom: 12,
              }}
            >
              ההתאמה ממילא מתעלמת מרישיות, רווחים ומקפים. זה נועד לשמות
              שונים ממש.
            </div>

            {/* ---------- שכפול ---------- */}
            {editing.buyerId ? (
              <div
                style={{
                  border: "1.5px dashed #1b4d8f",
                  background: "#f5f9ff",
                  borderRadius: 12,
                  padding: 13,
                  marginTop: 6,
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 14.5,
                    color: "#1b4d8f",
                    marginBottom: 4,
                  }}
                >
                  ⧉ שכפל את היעד הזה
                </div>

                <div
                  style={{
                    fontSize: 12.5,
                    color: "#475467",
                    lineHeight: 1.6,
                    marginBottom: 10,
                  }}
                >
                  אותו ספק מקבל כמה קטגוריות? סמן לאן, וכל החברות שם יצביעו
                  על אותו קונה. <strong>זה לא מעתיק הגדרות</strong> — שינוי
                  אחד בכתובת של הקונה מתעדכן בכולן יחד.
                </div>

                {categories.map((c) => (
                  <label
                    key={c.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 13.5,
                      marginBottom: 7,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={dupTo.includes(c.id)}
                      onChange={(e) =>
                        setDupTo(
                          e.target.checked
                            ? [...dupTo, c.id]
                            : dupTo.filter((x) => x !== c.id)
                        )
                      }
                    />
                    כל החברות ב<strong>{c.name}</strong> ({c.companies.length})
                  </label>
                ))}

                <button
                  className="btn primary"
                  style={{ fontSize: 13, marginTop: 6 }}
                  disabled={busy || dupTo.length === 0}
                  onClick={async () => {
                    const res = await send({
                      action: "duplicate",
                      companyId: editing.id,
                      toCategoryIds: dupTo,
                    });
                    if (res) {
                      setNote(`שוכפל ל-${res.changed} חברות`);
                      setDupTo([]);
                    }
                  }}
                >
                  {busy ? "משכפל..." : "שכפל"}
                </button>
              </div>
            ) : null}

            {note ? (
              <div
                style={{
                  marginTop: 12,
                  fontSize: 13.5,
                  color: note.includes("שוכפל") ? "#12805c" : "#b42318",
                }}
              >
                {note}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
