import { useMemo, useState } from "react";

/**
 * Declarative required-field validation for hand-rolled useState forms.
 *
 * Each entry maps a field key to an error message string when that field is
 * invalid, or a falsy value when it is valid. Because the rules object is
 * rebuilt from the form's live state on every render, `isValid` always
 * reflects the current values.
 *
 * value = error message when invalid, falsy when valid
 */
export type ValidationRules = Record<string, string | false | null | undefined>;

export function useFormValidation(rules: ValidationRules) {
	const [touched, setTouched] = useState<Record<string, boolean>>({});
	const [attempted, setAttempted] = useState(false);

	const allErrors = useMemo(
		() =>
			Object.fromEntries(
				Object.entries(rules).filter(([, msg]) => Boolean(msg)),
			) as Record<string, string>,
		[rules],
	);

	const isValid = Object.keys(allErrors).length === 0;

	// An error is only surfaced once its field has been touched (blurred) or a
	// submit has been attempted — so the form doesn't show red on first load.
	const errors: Record<string, string> = {};
	for (const key of Object.keys(allErrors)) {
		if (attempted || touched[key]) errors[key] = allErrors[key];
	}

	return {
		/** Visible errors (field key -> message). */
		errors,
		/** True when every rule passes. Use to gate the submit button. */
		isValid,
		/** Mark a field touched so its error can surface (call on blur). */
		touch: (key: string) => setTouched((t) => ({ ...t, [key]: true })),
		/** Reveal every outstanding error at once (defensive submit fallback). */
		touchAll: () => setAttempted(true),
	};
}
