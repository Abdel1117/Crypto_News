import type { Metadata } from "next";
import AuthGuard from "@/app/components/AuthGuard/AuthGuard";
import AlertsPanel from "@/app/components/Alerts/AlertsPanel";
import SchedulesSection from "@/app/components/PriceSchedules/SchedulesSection";

export const metadata: Metadata = {
  title: "Alertes et envois programmés",
  robots: { index: false, follow: false },
};

export default function AlertsPage() {
  return (
    <AuthGuard>
      <div className="flex flex-col gap-10">
        <AlertsPanel />
        <SchedulesSection />
      </div>
    </AuthGuard>
  );
}
