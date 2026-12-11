"use client";

import ScheduleForm from "./ScheduleForm";
import ScheduleList from "./ScheduleList";
import { useSchedules } from "./useSchedules";

/** The scheduled price emails, under the alerts: create them, see and manage them. */
export default function SchedulesSection() {
  const { overview, loadError, reload, add, setActive, remove } = useSchedules();

  let content: React.ReactNode;
  if (!overview) {
    content = loadError ? (
      <div className="n-panel flex flex-col items-start gap-3 p-4.5">
        <p role="alert" className="m-0 text-sm text-(--n-down)">
          {loadError}
        </p>
        <button type="button" className="n-btn n-btn-secondary" onClick={reload}>
          Réessayer
        </button>
      </div>
    ) : (
      <div className="n-skeleton min-h-[200px]" aria-busy="true" aria-label="Chargement" />
    );
  } else {
    const { items, email_verified, schedules_available, max_schedules } = overview;
    const canTurnOn = schedules_available && email_verified;
    let side: React.ReactNode;
    if (!schedules_available) {
      side = (
        <output className="n-panel block m-0 p-4.5 text-sm leading-relaxed text-(--n-neutral-300)">
          Les envois programmés ne sont pas disponibles pour le moment. Vos envois
          existants sont conservés.
        </output>
      );
    } else if (!email_verified) {
      side = (
        <p className="n-panel m-0 p-4.5 text-sm leading-relaxed text-(--n-neutral-300)">
          Confirmez d’abord votre adresse e-mail, en haut de cette page, pour
          programmer un envoi.
        </p>
      );
    } else {
      side = (
        <ScheduleForm
          onCreate={add}
          limitReached={items.length >= max_schedules}
          maxSchedules={max_schedules}
        />
      );
    }
    content = (
      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-3 min-w-0">{side}</div>
        <ScheduleList
          schedules={items}
          maxSchedules={max_schedules}
          canTurnOn={canTurnOn}
          onSetActive={setActive}
          onDelete={remove}
        />
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-3 lg:max-w-[1040px]" aria-labelledby="schedules-title">
      <div className="flex flex-col gap-1">
        <h2 id="schedules-title" className="m-0 text-lg">
          Envois programmés
        </h2>
        <p className="m-0 text-sm leading-relaxed text-(--n-neutral-400)">
          Recevez le cours d’une crypto par e-mail, chaque jour ou chaque semaine, à
          l’heure de votre choix.
        </p>
      </div>
      {content}
    </section>
  );
}
