"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/app/lib/hooks";
import type { ThunkTools } from "@/app/lib/auth/authFetch";
import {
  createSchedule,
  deleteSchedule,
  getSchedules,
  setScheduleActive,
  type NewSchedule,
  type PriceSchedule,
  type SchedulesOverview,
} from "@/app/lib/api/priceSchedules";

/**
 * The user's scheduled price emails, kept in this section's state. Actions
 * reject with the API's message, for the caller to show.
 */
export function useSchedules() {
  const store = useAppStore();
  const tools = useMemo<ThunkTools>(
    () => ({ dispatch: store.dispatch, getState: store.getState }),
    [store],
  );
  const [overview, setOverview] = useState<SchedulesOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(() => {
    getSchedules(tools)
      .then((data) => {
        setOverview(data);
        setLoadError(null);
      })
      .catch((error: Error) => setLoadError(error.message));
  }, [tools]);

  useEffect(load, [load]);

  // The address is confirmed in another tab: coming back here picks it up.
  const unconfirmed = overview !== null && !overview.email_verified;
  useEffect(() => {
    if (!unconfirmed) return;
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [unconfirmed, load]);

  const updateItems = (change: (items: PriceSchedule[]) => PriceSchedule[]) =>
    setOverview((current) =>
      current ? { ...current, items: change(current.items) } : current,
    );

  const add = async (schedule: NewSchedule) => {
    const created = await createSchedule(schedule, tools);
    updateItems((items) => [created, ...items]);
  };

  const setActive = async (schedule: PriceSchedule, isActive: boolean) => {
    const updated = await setScheduleActive(schedule.id, isActive, tools);
    updateItems((items) => items.map((s) => (s.id === updated.id ? updated : s)));
  };

  const remove = async (schedule: PriceSchedule) => {
    await deleteSchedule(schedule.id, tools);
    updateItems((items) => items.filter((s) => s.id !== schedule.id));
  };

  return { overview, loadError, reload: load, add, setActive, remove };
}
