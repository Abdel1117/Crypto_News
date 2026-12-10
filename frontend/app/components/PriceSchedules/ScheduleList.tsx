"use client";

import { useState } from "react";
import type { PriceSchedule } from "@/app/lib/api/priceSchedules";
import CoinAvatar from "@/app/ui/CoinAvatar/CoinAvatar";
import { currencyLabel, describeSchedule, formatInZone } from "./scheduleHelpers";

function ScheduleRow({
  schedule,
  canTurnOn,
  onToggle,
  onDelete,
}: Readonly<{
  schedule: PriceSchedule;
  canTurnOn: boolean;
  onToggle: () => Promise<void>;
  onDelete: () => Promise<void>;
}>) {
  const [busy, setBusy] = useState(false);
  const rule = describeSchedule(schedule);
  const named = `l’envoi ${schedule.symbol} ${rule.toLowerCase()}`;
  const run = (action: () => Promise<void>) => async () => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  return (
    <li className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center lg:px-4.5">
      <div className="flex items-center gap-3 min-w-0 sm:mr-auto">
        <CoinAvatar image={schedule.image} name={schedule.name} symbol={schedule.symbol} size={32} />
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="text-sm font-medium truncate">
            {schedule.name}{" "}
            <span className="font-normal text-(--n-neutral-500)">{schedule.symbol}</span>
          </span>
          <span className="text-sm n-tnum">
            {rule} · {currencyLabel(schedule.currency)}
          </span>
          <span
            className={`text-xs ${schedule.is_active ? "text-(--n-accent-300)" : "text-(--n-neutral-400)"}`}
          >
            {schedule.is_active
              ? `Prochain envoi : ${formatInZone(schedule.next_send_at, schedule.timezone)}`
              : "En pause"}
          </span>
          <span className="text-xs text-(--n-neutral-500)">{schedule.timezone}</span>
        </div>
      </div>
      <div className="flex gap-2 flex-none">
        {(schedule.is_active || canTurnOn) && (
          <button
            type="button"
            className="n-btn n-btn-secondary text-[13px]! max-sm:flex-1"
            disabled={busy}
            aria-label={`${schedule.is_active ? "Mettre en pause" : "Réactiver"} ${named}`}
            onClick={run(onToggle)}
          >
            {schedule.is_active ? "Mettre en pause" : "Réactiver"}
          </button>
        )}
        <button
          type="button"
          className="n-btn n-btn-secondary text-[13px]! max-sm:flex-1"
          disabled={busy}
          aria-label={`Supprimer ${named}`}
          onClick={run(onDelete)}
        >
          Supprimer
        </button>
      </div>
    </li>
  );
}

interface ScheduleListProps {
  schedules: PriceSchedule[];
  maxSchedules: number;
  /** Resuming needs a confirmed address and a working service. */
  canTurnOn: boolean;
  onSetActive: (schedule: PriceSchedule, isActive: boolean) => Promise<void>;
  onDelete: (schedule: PriceSchedule) => Promise<void>;
}

export default function ScheduleList({
  schedules,
  maxSchedules,
  canTurnOn,
  onSetActive,
  onDelete,
}: Readonly<ScheduleListProps>) {
  const [error, setError] = useState<string | null>(null);

  /** Runs an action on a row; a refusal is shown above the list. */
  const guarded = (action: () => Promise<void>) => async () => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="n-panel flex flex-col min-w-0" aria-labelledby="schedule-list-title">
      <header className="flex items-baseline justify-between gap-3 px-3.5 pt-4 pb-2 lg:px-4.5">
        <h3 id="schedule-list-title" className="m-0 text-base">
          Mes envois programmés
        </h3>
        <span className="text-xs n-tnum text-(--n-neutral-500)">
          {schedules.length} / {maxSchedules}
        </span>
      </header>

      {error && (
        <p role="alert" className="m-0 px-3.5 pb-2 text-[13px] text-(--n-down) lg:px-4.5">
          {error}
        </p>
      )}

      {schedules.length === 0 ? (
        <p className="m-0 px-3.5 pb-5 text-sm leading-relaxed text-(--n-neutral-400) lg:px-4.5">
          Aucun envoi programmé. Par exemple : le cours du BTC chaque jour à 10:00.
        </p>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-(--n-divider)">
          {schedules.map((schedule) => (
            <ScheduleRow
              key={schedule.id}
              schedule={schedule}
              canTurnOn={canTurnOn}
              onToggle={guarded(() => onSetActive(schedule, !schedule.is_active))}
              onDelete={guarded(() => onDelete(schedule))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
