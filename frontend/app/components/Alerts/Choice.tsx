"use client";

/** A segmented control: one button per option, the chosen one pressed. */
export default function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: Readonly<{
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}>) {
  return (
    <fieldset className="n-seg flex! min-w-0" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="n-seg-btn"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
