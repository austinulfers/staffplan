import type { Metadata } from "next";
import { ScheduleView } from "@/components/schedule/schedule-view";

export const metadata: Metadata = { title: { absolute: "Schedule · Staffplan" } };

export default function SchedulePage() {
  return <ScheduleView />;
}
