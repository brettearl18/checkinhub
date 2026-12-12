/** Client date of birth helpers. Stored as YYYY-MM-DD on the clients doc. */

const DOB_RE = /^\d{4}-\d{2}-\d{2}$/;

export const DOB_MIN_AGE = 13;
export const DOB_MAX_AGE = 120;

export function isValidDateOfBirthFormat(value: string): boolean {
  if (!DOB_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function ageFromDateOfBirth(
  dateOfBirth: string,
  asOf: Date = new Date()
): number | null {
  if (!isValidDateOfBirthFormat(dateOfBirth)) return null;
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  let age = asOf.getFullYear() - y;
  const month = asOf.getMonth() + 1;
  const day = asOf.getDate();
  if (month < m || (month === m && day < d)) age -= 1;
  return age;
}

export function normalizeDateOfBirthInput(
  value: unknown
): { ok: true; dateOfBirth: string } | { ok: false; error: string } {
  if (value == null || value === "") {
    return { ok: false, error: "Date of birth is required." };
  }
  const raw = String(value).trim().slice(0, 10);
  if (!isValidDateOfBirthFormat(raw)) {
    return { ok: false, error: "Enter a valid date of birth." };
  }
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  if (raw > todayStr) {
    return { ok: false, error: "Date of birth can’t be in the future." };
  }
  const age = ageFromDateOfBirth(raw, today);
  if (age == null || age < DOB_MIN_AGE) {
    return { ok: false, error: `You must be at least ${DOB_MIN_AGE} years old.` };
  }
  if (age > DOB_MAX_AGE) {
    return { ok: false, error: "Please check the year on your date of birth." };
  }
  return { ok: true, dateOfBirth: raw };
}

export function parseDateOfBirth(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().slice(0, 10);
  return isValidDateOfBirthFormat(raw) ? raw : null;
}
