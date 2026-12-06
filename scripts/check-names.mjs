/**
 * ============================================================
 *  בדיקת שמות: האם כל מה שהקוד קורא לו בכלל קיים
 * ============================================================
 *
 *  **הבאג שבגללו הקובץ הזה נולד.**
 *
 *  בטופס הציבורי נכתב `requireEmail` ו-`requireSupplier`
 *  בתוך הפונקציה, אבל הם לא הוכרזו ברשימת התכונות שלה.
 *  הקוד היה תקין תחבירית לחלוטין, עבר את כל הבדיקות,
 *  ונארז - ואז **הדף של הלקוחות נפל** עם
 *  "Application error" ברגע שמישהו פתח אותו.
 *
 *  ------------------------------------------------------------
 *   למה שום בדיקה קיימת לא תפסה את זה
 *  ------------------------------------------------------------
 *
 *   - בדיקת תחביר עוברת: זה JavaScript חוקי לגמרי.
 *   - בדיקת ייבוא/ייצוא עוברת: אין כאן שום ייבוא חסר.
 *   - הבדיקות ההתנהגותיות קוראות קבצים כטקסט, והטקסט
 *     "requireEmail" אכן מופיע בקובץ.
 *
 *  שם שלא הוכרז הוא שגיאה שמתגלה **רק כשהקוד רץ** - ולכן
 *  היא תמיד תתגלה אצל הלקוח, אף פעם לא אצלי.
 *
 *  ------------------------------------------------------------
 *   מה הבדיקה הזו עושה
 *  ------------------------------------------------------------
 *
 *  מריצה את המהדר של TypeScript ולוקחת ממנו **רק** את
 *  שגיאות "שם לא מוכר" (2304, 2552, 2663, 2686). אלה
 *  שגיאות של הקשר ושיוך שמות, והן לא תלויות בחבילות
 *  המותקנות - ולכן הן אמינות גם בלי node_modules.
 *
 *  כל השאר - טיפוסים, מודולים חסרים - מסונן בכוונה, כי
 *  בלי החבילות הוא רועש ולא אומר כלום.
 */

import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const ROOT = process.cwd();

/** התיקיות שבהן יושב קוד שרץ */
const DIRS = ["app", "lib", "components", "scripts", "tests"];

/**
 * שמות שהסביבה מספקת ושאין עליהם הגדרות כאן.
 *
 * בלי node_modules אין @types/node ואין טיפוסי react, ולכן
 * המהדר לא מכיר אותם. הם לא באגים.
 */
const KNOWN = new Set([
  "React",
  "JSX",
  "process",
  "Buffer",
  "require",
  "module",
  "__dirname",
  "__filename",
  "global",
  "globalThis",
  "NodeJS",
  "BufferEncoding",
]);

/** שגיאות של שיוך שמות - אלה ורק אלה */
const NAME_ERRORS = new Set([
  2304, // Cannot find name 'X'
  2552, // Cannot find name 'X'. Did you mean 'Y'?
  2663, // Cannot find name 'X'. Did you mean the instance member?
  2686, // 'X' refers to a UMD global
]);

function walk(dir) {
  const out = [];

  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }

  for (const entry of entries) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;

    const full = join(dir, entry);
    const info = statSync(full);

    if (info.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|mts)$/.test(entry)) out.push(full);
  }

  return out;
}

let ts;
try {
  ts = require("/opt/npm-tools/node_modules/typescript/lib/typescript.js");
} catch {
  try {
    ts = require("typescript");
  } catch {
    console.log("בדיקת שמות: המהדר אינו זמין כאן - מדלג.");
    process.exit(0);
  }
}

const files = DIRS.flatMap((d) => walk(join(ROOT, d)));

if (files.length === 0) {
  console.log("בדיקת שמות: לא נמצאו קבצים.");
  process.exit(0);
}

const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  allowJs: false,
  noEmit: true,
  skipLibCheck: true,
  strict: false,
  /** בלי החבילות, פתרון מודולים רק ירעיש */
  noResolve: false,
  baseUrl: ROOT,
  paths: { "@/*": ["./*"] },
});

const found = [];

for (const file of files) {
  const source = program.getSourceFile(file);
  if (!source) continue;

  /**
   * שגיאות תחביר נבדקות כאן גם כן.
   *
   * בדיקת התחביר הנפרדת נשענת על esbuild, וכשהוא לא
   * מותקן היא מדלגת בשקט. מהדר הטיפוסים קורא את אותם
   * קבצים ממילא, ולכן אין סיבה שתישאר פרצה.
   */
  for (const d of source.parseDiagnostics ?? []) {
    const { line } = source.getLineAndCharacterOfPosition(d.start ?? 0);
    found.push({
      file: relative(ROOT, file),
      line: line + 1,
      name: "תחביר",
      text: ts.flattenDiagnosticMessageText(d.messageText, " "),
    });
  }

  for (const d of program.getSemanticDiagnostics(source)) {
    if (!NAME_ERRORS.has(d.code)) continue;

    const text = ts.flattenDiagnosticMessageText(d.messageText, " ");
    const name = text.match(/Cannot find name '([^']+)'/)?.[1];

    if (name && KNOWN.has(name)) continue;

    const { line } = source.getLineAndCharacterOfPosition(d.start ?? 0);

    found.push({
      file: relative(ROOT, file),
      line: line + 1,
      name: name ?? "?",
      text,
    });
  }
}

if (found.length === 0) {
  console.log(`בדיקת שמות ותחביר: ${files.length} קבצים, הכל תקין.`);
  process.exit(0);
}

console.error(`\nבדיקת שמות ותחביר: ${found.length} בעיות\n`);
console.error(
  "שם שלא הוכרז עובר את בדיקת התחביר ונופל רק כשהקוד רץ -"
);
console.error("כלומר אצל הלקוח, ולא כאן.\n");

for (const f of found) {
  console.error(`  ${f.file}:${f.line}  →  ${f.text}`);
}

console.error("");
process.exit(1);
