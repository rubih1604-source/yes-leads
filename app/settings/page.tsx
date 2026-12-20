import { getSettings } from "@/lib/settings";
import SettingsScreen, { type SettingsRow } from "@/components/SettingsScreen";
import StatusesEditor from "@/components/StatusesEditor";
import SubStatusEditor, { type SubStatusRow } from "@/components/SubStatusEditor";
import { getSubStatuses } from "@/lib/substatus";
import MaintenanceCard from "@/components/MaintenanceCard";
import RowFieldsEditor from "@/components/RowFieldsEditor";
import CommissionsEditor from "@/components/CommissionsEditor";
import CallbackSettings from "@/components/CallbackSettings";
import BotSettings from "@/components/BotSettings";
import { db } from "@/lib/db";
import { getStatuses } from "@/lib/status-store";
import PushSetup from "@/components/PushSetup";
import LeadEmailSetting from "@/components/LeadEmailSetting";
import NotifyChannels from "@/components/NotifyChannels";
import PreCallSettings from "@/components/PreCallSettings";
import DialerSettings from "@/components/DialerSettings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, statuses, whatsappLeads, subStatuses, buyers, channels] =
    await Promise.all([
      getSettings(),
      getStatuses(true),
      db.lead
        .count({ where: { source: "הודעה נכנסת", origin: "leadmanager" } })
        .catch(() => 0),
      getSubStatuses(),
      // לבחירת הקונה שאליו סטטוס מעביר ליד (הגדרות ותיקות)
      db.leadBuyer
        .findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
        .catch(() => []),
      // הערוצים - זו הדרך המועדפת להעביר ליד לפי סטטוס
      db.channel
        .findMany({
          where: { active: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true, campaign: { select: { name: true } } },
        })
        .catch(() => []),
    ]);

  // כמה לידים נראים ככפילות ועדיין לא סומנו
  const dupCandidates = await db.lead
    .findMany({
      /**
       * בלי סינון duplicateOf.
       *
       * ליד שסומן בעבר ככפול לפי שם נעלם מהספירה הזו, ולכן
       * המספר שראית היה קטן מהאמת ולא היה שום רמז לכך.
       */
      where: { origin: "leadmanager" },
      orderBy: { intakeAt: "asc" },
      select: { firstName: true, lastName: true },
    })
    .catch(() => []);

  const seenNames = new Set<string>();
  let duplicates = 0;
  for (const l of dupCandidates) {
    const n = `${l.firstName ?? ""} ${l.lastName ?? ""}`
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (n.split(" ").length < 2) continue;
    if (seenNames.has(n)) duplicates++;
    else seenNames.add(n);
  }

  return (
    <div className="app">
      <div className="topbar">
        <h1>הגדרות</h1>
      </div>

      <div className="section-title">התראות</div>
      <NotifyChannels
        email={settings.notifyEmail}
        push={settings.notifyPush}
        banner={settings.notifyBanner}
      />
      <PreCallSettings on={settings.preCallNudge} />
      <LeadEmailSetting mode={settings.leadEmailMode} />
      <PushSetup />

      <DialerSettings
        mobile={settings.dialerMobile}
        desktop={settings.dialerDesktop}
      />

      <div className="section-title">העוזר</div>
      <BotSettings
        campaignBot={settings.campaignBot}
        campaignText={settings.campaignText}
      />

      <SettingsScreen settings={settings as SettingsRow} />
      <div className="section-title">רשימת חזרה</div>
      <CallbackSettings
        statuses={statuses}
        enabled={settings.callbackEnabled}
        selected={settings.callbackStatuses}
        morningHour={settings.callbackMorningHour}
        afternoonHour={settings.callbackAfternoonHour}
        cutoffHour={settings.callbackCutoffHour}
      />

      <div className="section-title">תצוגה</div>
      <RowFieldsEditor current={settings.leadRowFields} />

      {/**
        * העמלות יושבות לפני עורכי הסטטוסים בכוונה: זה מה
        * שמעדכנים כל כמה חודשים, בעוד שעריכת הסטטוסים
        * עצמם נדירה.
        */}
      <CommissionsEditor
        statuses={statuses}
        subStatuses={subStatuses as SubStatusRow[]}
      />

      <MaintenanceCard count={whatsappLeads} duplicates={duplicates} />
      <StatusesEditor
        statuses={statuses}
        buyers={buyers}
        channels={channels.map((c) => ({
          id: c.id,
          label: `${c.campaign.name} · ${c.name}`,
        }))}
      />
      <SubStatusEditor
        statuses={statuses}
        subStatuses={subStatuses as SubStatusRow[]}
      />
    </div>
  );
}
