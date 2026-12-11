"use client";

import React, { useId, useState } from "react";
import { useCurrency, type Currency } from "@/app/context/Curency/CurrencyContext";
import type { NewSchedule, ScheduleFrequency } from "@/app/lib/api/priceSchedules";
import Choice from "@/app/components/Alerts/Choice";
import { OrderReason } from "@/app/components/Simulation/OrderParts";
import {
  CoinSearchField,
  useCoinSearch,
  type CoinChoice,
} from "@/app/components/SimulationPro/ProTradeForm";
import { browserTimeZone, parseTime, WEEKDAYS } from "./scheduleHelpers";

const CURRENCIES: { value: Currency; label: string }[] = [
  { value: "eur", label: "EUR" },
  { value: "usd", label: "USD" },
];

const FREQUENCIES: { value: ScheduleFrequency; label: string }[] = [
  { value: "daily", label: "Chaque jour" },
  { value: "weekly", label: "Chaque semaine" },
];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface ScheduleFormProps {
  onCreate: (schedule: NewSchedule) => Promise<void>;
  /** The account already has as many schedules as allowed. */
  limitReached: boolean;
  maxSchedules: number;
}

export default function ScheduleForm({
  onCreate,
  limitReached,
  maxSchedules,
}: Readonly<ScheduleFormProps>) {
  const { currency: displayCurrency } = useCurrency();
  const ids = { search: useId(), weekday: useId(), time: useId(), reason: useId() };

  const [coin, setCoin] = useState<CoinChoice | null>(null);
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState<Currency>(displayCurrency);
  const [frequency, setFrequency] = useState<ScheduleFrequency>("daily");
  const [weekday, setWeekday] = useState(0);
  const [timeText, setTimeText] = useState("10:00");
  // Read once: the form only renders in the browser, after the list has loaded.
  const [timeZone] = useState(browserTimeZone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = useCoinSearch(query, coin === null);
  const time = parseTime(timeText);

  let reason: string | null = null;
  if (limitReached) {
    reason = `Limite de ${maxSchedules} envois programmés atteinte. Supprimez-en un pour en créer un nouveau.`;
  } else if (coin === null) {
    reason = "Cherchez et choisissez une crypto.";
  } else if (time === null) {
    reason = "Choisissez une heure.";
  }
  const canSubmit = coin !== null && time !== null && reason === null && !saving;

  const choose = (next: CoinChoice | null) => {
    setCoin(next);
    setQuery("");
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || !coin || !time) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate({
        coin_id: coin.id,
        currency,
        frequency,
        weekday: frequency === "weekly" ? weekday : null,
        hour: time.hour,
        minute: time.minute,
        timezone: timeZone,
      });
      setCoin(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="n-panel flex flex-col gap-4 p-4.5"
      aria-labelledby="schedule-form-title"
    >
      <h3 id="schedule-form-title" className="m-0 text-base">
        Nouvel envoi programmé
      </h3>

      <CoinSearchField
        inputId={ids.search}
        reasonId={ids.reason}
        selected={coin}
        query={query}
        onQueryChange={setQuery}
        search={search}
        onChoose={choose}
      />

      <Choice
        label="Devise de l’envoi"
        options={CURRENCIES}
        value={currency}
        onChange={setCurrency}
      />

      <Choice
        label="Fréquence de l’envoi"
        options={FREQUENCIES}
        value={frequency}
        onChange={setFrequency}
      />

      {frequency === "weekly" && (
        <div className="n-field">
          <label htmlFor={ids.weekday}>Jour de l’envoi</label>
          <select
            id={ids.weekday}
            value={weekday}
            onChange={(e) => setWeekday(Number(e.target.value))}
            className="n-text-input"
          >
            {WEEKDAYS.map((day, index) => (
              <option key={day} value={index}>
                {capitalize(day)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="n-field">
        <label htmlFor={ids.time}>Heure</label>
        <input
          id={ids.time}
          type="time"
          value={timeText}
          onChange={(e) => {
            setTimeText(e.target.value);
            setError(null);
          }}
          className="n-text-input n-tnum"
          aria-invalid={time === null}
          aria-describedby={reason ? ids.reason : undefined}
        />
        <p className="m-0 mt-1 text-xs text-(--n-neutral-400)">Heure de {timeZone}</p>
      </div>

      <button
        type="submit"
        disabled={!canSubmit}
        className="n-btn n-btn-primary w-full min-h-12 lg:min-h-10.5 max-lg:text-[15px]!"
      >
        {saving ? "Programmation…" : "Programmer l’envoi"}
      </button>

      {error ? (
        <p role="alert" className="m-0 text-[13px] text-(--n-down)">
          {error}
        </p>
      ) : (
        <OrderReason id={ids.reason} reason={reason} />
      )}
    </form>
  );
}
