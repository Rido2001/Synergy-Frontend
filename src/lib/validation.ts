// Form-agnostic validation primitives, reusable across any form's state shape.
export type Validator<T = unknown> = (value: T) => string | undefined;

/** Required-field check. Handles plain strings, numbers, and NamedRef-like `{ id, name }` objects. */
export function required(message = "Required"): Validator {
  return (value: unknown) => {
    if (value === undefined || value === null) return message;
    if (typeof value === "string") return value.trim() === "" ? message : undefined;
    if (typeof value === "number") return Number.isNaN(value) ? message : undefined;
    if (typeof value === "object" && "id" in (value as Record<string, unknown>)) {
      const id = (value as { id: unknown }).id;
      return id === undefined || id === null || id === "" ? message : undefined;
    }
    return undefined;
  };
}

export function validate<T extends object>(
  values: T,
  schema: Partial<Record<keyof T, Validator>>,
): Partial<Record<keyof T, string>> {
  const errors: Partial<Record<keyof T, string>> = {};
  for (const key of Object.keys(schema) as (keyof T)[]) {
    const validator = schema[key];
    if (!validator) continue;
    const message = validator(values[key]);
    if (message) errors[key] = message;
  }
  return errors;
}

export function isValid(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).every((e) => !e);
}
