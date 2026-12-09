import { toApiDecimal } from "@/app/components/SimulationPro/format";

/** Rules for the amount fields of the order forms, in both simulations. */

/** Digits allowed before the decimal separator: up to 999 999 999 999. */
export const MAX_INTEGER_DIGITS = 12;
/** An amount of money: to the cent. */
export const MONEY_DECIMALS = 2;
/** A quantity of crypto: as precise as the API stores it. */
export const QUANTITY_DECIMALS = 12;

/**
 * The field's value after an edit: the edited text when it is a number the
 * field accepts (digits and at most one "," or ".", with at most
 * MAX_INTEGER_DIGITS digits before it and `decimals` after it), otherwise the
 * current value, so a stray key or an absurd number is simply not typed.
 * Spaces are dropped: a pasted "1 234,56" becomes "1234,56".
 */
export function nextAmountText(current: string, edited: string, decimals: number): string {
  const text = edited.replace(/\s/g, "");
  const accepted = new RegExp(String.raw`^\d{0,${MAX_INTEGER_DIGITS}}(?:[.,]\d{0,${decimals}})?$`);
  return accepted.test(text) ? text : current;
}

/** What "Max" writes in the field: rounded down, so it never exceeds what is available. */
export function maxAmountText(value: number, decimals: number): string {
  return toApiDecimal(value, decimals).replace(".", ",");
}
