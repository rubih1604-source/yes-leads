/**
 * ============================================================
 *  שם שלא הוכרז
 * ============================================================
 *
 *  **הבאג שבגללו הקובץ הזה נולד, במילים פשוטות:**
 *
 *  בטופס הציבורי נכתב `requireEmail` בתוך הפונקציה, אבל
 *  הוא לא הוכרז ברשימת התכונות שלה. הקוד היה תקין
 *  תחבירית, עבר את כל הבדיקות, נארז ונפרס - ואז **הדף
 *  של הלקוחות נפל** ברגע שמישהו פתח אותו.
 *
 *  הבדיקות שהיו קיימות לא יכלו לתפוס את זה: בדיקת
 *  התחביר עוברת כי זה JavaScript חוקי, ובדיקות ההתנהגות
 *  קוראות קבצים כטקסט - והטקסט "requireEmail" אכן מופיע
 *  בקובץ.
 */

import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error("     " + (err instanceof Error ? err.message : String(err)));
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

console.log("\nשם שלא הוכרז נתפס לפני הפריסה");

test("**הבדיקה קיימת**", () => {
  assert.ok(
    existsSync(join(root, "scripts/check-names.mjs")),
    "אין בדיקת שמות - הבאג הזה יחזור"
  );
});

test("היא רצה כחלק מ-npm run check", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.ok(
    String(pkg.scripts?.check ?? "").includes("check-names"),
    "הבדיקה קיימת אבל אף אחד לא מריץ אותה"
  );
});

test("**היא באמת תופסת שם שלא הוכרז**", () => {
  /**
   * בדיקה שלא הוכח שהיא נכשלת על הבאג שהיא נועדה לתפוס
   * היא בדיקה שלא בדקנו. כאן נוצר הבאג בכוונה, בקובץ
   * זמני, ונבדק שהיא צועקת.
   */
  const { writeFileSync, rmSync, mkdirSync } = require("node:fs") as typeof import("node:fs");

  const dir = join(root, "lib", "__nametest__");
  mkdirSync(dir, { recursive: true });

  const file = join(dir, "broken.ts");
  writeFileSync(
    file,
    "export function f({ a }: { a: number }) {\n  return a + missingOnPurpose;\n}\n",
    "utf8"
  );

  let output = "";
  let threw = false;

  try {
    execFileSync("node", ["scripts/check-names.mjs"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    threw = true;
    const e = err as { stdout?: string; stderr?: string };
    output = (e.stdout ?? "") + (e.stderr ?? "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  assert.ok(threw, "הבדיקה לא נכשלה על שם שלא קיים");
  assert.ok(
    output.includes("missingOnPurpose"),
    "הבדיקה נכשלה אבל לא אמרה על איזה שם"
  );
});

test("הקוד הנוכחי נקי משמות שלא הוכרזו", () => {
  execFileSync("node", ["scripts/check-names.mjs"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
});

test("**התכונות של הטופס הציבורי מוכרזות**", () => {
  /** זה הקובץ שנפל אצל הלקוחות */
  const form = readFileSync(join(root, "components/PublicLeadForm.tsx"), "utf8");
  const head = form.slice(
    form.indexOf("export default function PublicLeadForm"),
    form.indexOf("const [name, setName]")
  );

  for (const prop of [
    "formId",
    "askSupplier",
    "suppliers",
    "brandColor",
    "existingMsg",
    "consentText",
    "requireConsent",
    "requireEmail",
    "requireSupplier",
  ]) {
    assert.ok(head.includes(prop), `התכונה ${prop} לא מוכרזת`);
  }
});

console.log(`\n${passed} בדיקות עברו, ${failed} נכשלו\n`);
if (failed > 0) process.exit(1);
