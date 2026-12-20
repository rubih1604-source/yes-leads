import Link from "next/link";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function MorePage() {
  const [alerts, rules, templates, knowledge] = await Promise.all([
    db.alert.count().catch(() => 0),
    db.rule.count({ where: { active: true } }).catch(() => 0),
    db.template.count().catch(() => 0),
    db.knowledgeItem.count({ where: { active: true } }).catch(() => 0),
  ]);

  const groups = [
    {
      title: "העוזר האוטומטי",
      items: [
        {
          href: "/broadcast",
          glyph: "✦",
          label: "דאטה לדיוור",
          desc: "טען קובץ ושלח לו תבנית - בלי שייכנס ללידים",
        },
        {
          href: "/broadcast-replies",
          glyph: "◉",
          label: "התעניינות לאחר דיוור",
          desc: "רק מי שקיבל דיוור וענה - בלי מי שביקש להסיר",
        },
        {
          href: "/template-drafts",
          glyph: "✉",
          label: "תבניות להקמה",
          desc: "מה להקים בטקסטר, עם השם המדויק והטקסט להעתקה",
        },
        {
          href: "/health",
          glyph: "♥",
          label: "בריאות המערכת",
          desc: "האם המנוע רץ, יש משימות תקועות, והאם הבוט קרס",
        },
        {
          href: "/diagnostics",
          glyph: "⌕",
          label: "אבחון",
          desc: "למה ליד לא ברשימה · למה הבוט לא שאל",
        },
        {
          href: "/forms",
          glyph: "⊞",
          label: "טופסי לידים",
          desc: "טופס משלך לכל פלטפורמה - עם מקור הגעה אוטומטי",
        },
        {
          href: "/site",
          glyph: "◈",
          label: "אתר",
          desc: "לידים מהאתר שלך — ניתוב לספק לפי קטגוריה וחברה",
        },
        {
          href: "/capi",
          glyph: "⟲",
          label: "החזרת תוצאות לפייסבוק",
          desc: "מה שמטא מקבלת על כל ליד — סגירה, לקוח קיים, לא רלוונטי",
        },
        {
          href: "/transfers",
          glyph: "⇄",
          label: "העברות לקונים",
          desc: "כמה לידים העברת, למי, ובכמה — לפי תקופה",
        },
        {
          href: "/blacklist",
          glyph: "⊘",
          label: "רשימה שחורה",
          desc: "מי ביקש לא לקבל הודעות - ולא יקבל דיוור",
        },
        {
          href: "/import-leads",
          glyph: "⊕",
          label: "ייבוא לידים",
          desc: "העלה קובץ ותוסיף לידים שלא קיימים במערכת",
        },
        {
          href: "/import",
          glyph: "⇪",
          label: "טעינת דוח מכירות",
          desc: "העלה CSV והמערכת תעדכן סטטוסים לפי הצלבה",
        },
        {
          href: "/blacklist",
          glyph: "⊘",
          label: "רשימה שחורה",
          desc: "מי ביקש לא לקבל הודעות - ולא יקבל דיוור",
        },
        {
          href: "/offers",
          glyph: "★",
          label: "מבצעים",
          desc: "הגדר מבצע, סמן למי הוא מתאים, ושלח דיוור",
        },
        {
          href: "/followups",
          glyph: "✉",
          label: "הודעות אוטומטיות",
          desc: "מה נשלח ללקוח אחרי שינוי סטטוס, ומתי",
        },
        {
          href: "/rules",
          glyph: "⚙",
          label: "חוקים",
          desc: `מה קורה בכל סטטוס · ${rules} פעילים`,
        },
        {
          href: "/knowledge",
          glyph: "◈",
          label: "מאגר הידע",
          desc: `תשובות השירות שהעוזר שולח · ${knowledge} נושאים`,
        },
        {
          href: "/templates",
          glyph: "◫",
          label: "תבניות",
          desc: `התבניות המאושרות מטקסטר · ${templates}`,
        },
        {
          href: "/settings",
          glyph: "☰",
          label: "הגדרות",
          desc: "מתי העוזר מדבר ומה הוא אומר",
        },
      ],
    },
    {
      title: "כסף ודוחות",
      items: [
        {
          href: "/tasks",
          glyph: "✓",
          label: "משימות עסק",
          desc: "תזכורות שלא קשורות לליד - ספקים, תשלומים, תקציב",
        },
        {
          href: "/callbacks",
          glyph: "↻",
          label: "רשימת חזרה",
          desc: "לידים שצריך לחזור אליהם - פעמיים ביום",
        },
        {
          href: "/campaign-alerts",
          glyph: "◎",
          label: "יעדי קמפיינים",
          desc: "יעד סגירה, ימי חסד, והתראה כשקמפיין לא עומד",
        },
        {
          href: "/insights",
          glyph: "◈",
          label: "תובנות",
          desc: "מתי נכנסים לידים, מתי עונים, ומה מאפיין סגירה",
        },
        {
          href: "/campaigns",
          glyph: "⊟",
          label: "קמפיינים וערוצים",
          desc: "קטגוריות, ערוצים, שיוך טפסים מפייסבוק ולאן כל ערוץ נשלח",
        },
        {
          href: "/routing",
          glyph: "⇥",
          label: "שידור וניתוב לידים",
          desc: "בשינוי לאיזה סטטוס הליד משודר לאיזה ערוץ",
        },
        {
          href: "/maintenance",
          glyph: "⚙",
          label: "תחזוקה",
          desc: "בדיקת החיבור לפייסבוק, ותיקונים חד-פעמיים על הנתונים",
        },
        {
          href: "/ad-performance",
          glyph: "₪",
          label: "ביצועי קמפיינים",
          desc: "כמה שילמת, כמה נכנס, וכמה נשאר — לכל קמפיין",
        },
        {
          href: "/forms",
          glyph: "⊞",
          label: "התממשקות",
          desc: "הטפסים של פייסבוק, ולמי שייך כל טופס - שלך או של קונה",
        },
        {
          href: "/buyers",
          glyph: "⇄",
          label: "קונים ושליחות",
          desc: "לאן כל קונה מקבל לידים, ויומן של מה נשלח ומה נכשל",
        },
        {
          href: "/competition",
          glyph: "⚑",
          label: "איפה אני מאבד",
          desc: "למה לקוחות סוגרים אצל משווק אחר, ומי בסיכון עכשיו",
        },
        {
          href: "/reports",
          glyph: "▦",
          label: "דוחות",
          desc: "פילוח לפי תקופה, סטטוס וקמפיין · ייצוא לאקסל",
        },
        {
          href: "/expenses",
          glyph: "₪",
          label: "הוצאות ורווח",
          desc: "כמה נכנס, כמה יצא, ומה נשאר",
        },
      ],
    },
    {
      title: "מעקב",
      items: [
        {
          href: "/alerts",
          glyph: "△",
          label: "התראות",
          desc: `כל מה שקרה בלי שהיית מולו · ${alerts}`,
        },
        {
          href: "/bot-log",
          glyph: "◉",
          label: "מה העוזר הבין",
          desc: "איך הוא סיווג כל הודעה - ואיפה הוא טעה",
        },
        {
          href: "/jobs",
          glyph: "⧗",
          label: "מה המנוע עשה",
          desc: "כל שליחה מתוזמנת - מה רץ, מה בוטל ולמה",
        },
        {
          href: "/incoming",
          glyph: "↓",
          label: "יומן קליטה",
          desc: "מה בדיוק הגיע מליד מנגר ומטקסטר",
        },
      ],
    },
  ];

  return (
    <div className="app">
      <div className="topbar">
        <h1>עוד</h1>
      </div>

      <div className="hub">
        {groups.map((group) => (
          <div key={group.title}>
            <div className="hub-group-title">{group.title}</div>
            <div style={{ display: "grid", gap: 8 }}>
              {group.items.map((item) => (
                <Link key={item.href} href={item.href} className="hub-item">
                  <span className="glyph" aria-hidden="true">
                    {item.glyph}
                  </span>
                  <span>
                    <span className="label">{item.label}</span>
                    <span className="desc" style={{ display: "block" }}>
                      {item.desc}
                    </span>
                  </span>
                  <span className="chev" aria-hidden="true">
                    ‹
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
