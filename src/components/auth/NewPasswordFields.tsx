import { Check, Circle, Lock } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PASSWORD_MAX_LENGTH, PASSWORD_REQUIREMENTS } from "@/lib/password-policy";

interface NewPasswordFieldsProps {
	password: string;
	confirmPassword: string;
	onPasswordChange: (value: string) => void;
	onConfirmPasswordChange: (value: string) => void;
	/** Whether the two entries currently match (drives the inline hint). */
	passwordsMatch: boolean;
	autoFocus?: boolean;
}

/**
 * New-password + confirm inputs with a live requirements checklist. Shared by the
 * token-based reset screen and the first-login forced-change step so both stay in
 * sync with the password policy.
 */
export function NewPasswordFields({
	password,
	confirmPassword,
	onPasswordChange,
	onConfirmPasswordChange,
	passwordsMatch,
	autoFocus,
}: NewPasswordFieldsProps) {
	return (
		<>
			<div className="space-y-2">
				<Label htmlFor="password">New password</Label>
				<div className="relative">
					<Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						id="password"
						type="password"
						required
						autoComplete="new-password"
						maxLength={PASSWORD_MAX_LENGTH}
						autoFocus={autoFocus}
						placeholder="••••••••"
						className="h-11 pl-10"
						value={password}
						onChange={(e) => onPasswordChange(e.target.value)}
					/>
				</div>
			</div>

			<div className="space-y-2">
				<Label htmlFor="confirmPassword">Confirm password</Label>
				<div className="relative">
					<Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						id="confirmPassword"
						type="password"
						required
						autoComplete="new-password"
						maxLength={PASSWORD_MAX_LENGTH}
						placeholder="••••••••"
						className="h-11 pl-10"
						value={confirmPassword}
						onChange={(e) => onConfirmPasswordChange(e.target.value)}
					/>
				</div>
				{confirmPassword.length > 0 && !passwordsMatch && (
					<p className="text-xs text-destructive">Passwords do not match</p>
				)}
			</div>

			<ul className="space-y-1.5">
				{PASSWORD_REQUIREMENTS.map((req) => {
					const met = req.test(password);
					return (
						<li
							key={req.label}
							className={`flex items-center gap-2 text-xs ${met ? "text-primary" : "text-muted-foreground"}`}
						>
							{met ? <Check className="size-3.5" /> : <Circle className="size-3.5" />}
							{req.label}
						</li>
					);
				})}
			</ul>
		</>
	);
}
