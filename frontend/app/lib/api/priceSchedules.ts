import type { Currency } from "@/app/context/Curency/CurrencyContext";
import { authFetchJson, type ThunkTools } from "../auth/authFetch";

const API = process.env.NEXT_PUBLIC_API_BACK_END;

export type ScheduleFrequency = "daily" | "weekly";

export interface PriceSchedule {
  id: number;
  coin_id: string;
  symbol: string;
  name: string;
  image: string;
  currency: Currency;
  frequency: ScheduleFrequency;
  /** Monday = 0; null for a daily schedule. */
  weekday: number | null;
  hour: number;
  minute: number;
  /** IANA name, e.g. "Europe/Paris": hour and minute are local to it. */
  timezone: string;
  is_active: boolean;
  created_at: string;
  next_send_at: string;
  last_sent_at: string | null;
  last_sent_price: number | null;
}

export interface SchedulesOverview {
  items: PriceSchedule[];
  email: string;
  email_verified: boolean;
  /** False when the server can't send emails. */
  schedules_available: boolean;
  max_schedules: number;
}

export interface NewSchedule {
  coin_id: string;
  currency: Currency;
  frequency: ScheduleFrequency;
  weekday: number | null;
  hour: number;
  minute: number;
  timezone: string;
}

export function getSchedules(tools: ThunkTools): Promise<SchedulesOverview> {
  return authFetchJson<SchedulesOverview>(`${API}/price-schedules`, {}, tools);
}

export function createSchedule(schedule: NewSchedule, tools: ThunkTools): Promise<PriceSchedule> {
  return authFetchJson<PriceSchedule>(
    `${API}/price-schedules`,
    { method: "POST", body: JSON.stringify(schedule) },
    tools,
  );
}

export function setScheduleActive(
  id: number,
  isActive: boolean,
  tools: ThunkTools,
): Promise<PriceSchedule> {
  return authFetchJson<PriceSchedule>(
    `${API}/price-schedules/${id}`,
    { method: "PATCH", body: JSON.stringify({ is_active: isActive }) },
    tools,
  );
}

export function deleteSchedule(id: number, tools: ThunkTools): Promise<void> {
  return authFetchJson<void>(`${API}/price-schedules/${id}`, { method: "DELETE" }, tools);
}
