import { useMemo, useState } from "react";
import { validate, isValid, type Validator } from "@/lib/validation";

/**
 * Reusable form-validation hook: runs `schema` against `values` and only surfaces an error for a
 * field once it's been touched (or `touchAll()` was called, e.g. on a blocked submit attempt) —
 * so a fresh form doesn't render red before the user has interacted with it.
 */
export function useFormValidation<T extends object>(
  values: T,
  schema: Partial<Record<keyof T, Validator>>,
) {
  const [touched, setTouched] = useState<Partial<Record<keyof T, boolean>>>({});
  const errors = useMemo(() => validate(values, schema), [values, schema]);
  const valid = isValid(errors);

  function touch(key: keyof T) {
    setTouched((t) => (t[key] ? t : { ...t, [key]: true }));
  }
  function touchAll() {
    setTouched(Object.fromEntries(Object.keys(schema).map((k) => [k, true])) as Partial<Record<keyof T, boolean>>);
  }
  function errorFor(key: keyof T): string | undefined {
    return touched[key] ? errors[key] : undefined;
  }

  return { errors, valid, touch, touchAll, errorFor };
}
