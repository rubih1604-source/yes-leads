import { headers } from "next/headers";
import SiteScreen from "@/components/SiteScreen";

export const dynamic = "force-dynamic";

/**
 * הכתובת נקראת מהבקשה ולא מהגדרה, כדי שמה שמוצג יהיה
 * תמיד הכתובת האמיתית ולא ערך שנשמר פעם.
 */
export default function SitePage() {
  const h = headers();

  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";

  return <SiteScreen origin={host ? `${proto}://${host}` : ""} />;
}
