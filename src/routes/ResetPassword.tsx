import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { resetPassword } from "@/lib/auth-api";
import { isPasswordValid } from "@/lib/password-policy";

export function ResetPassword() {
	const [searchParams] = useSearchParams();
	const token = searchParams.get("token") ?? "";

	const [password, setPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);

	const passwordsMatch = password.length > 0 && password === confirmPassword;
	const canSubmit = isPasswordValid(password) && passwordsMatch;

	async function onSubmit(e: FormEvent) {
		e.preventDefault();
		setError(null);
		setSubmitting(true);
		try {
			const result = await resetPassword(token, password);
			setMessage(result.message);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not reset password");
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<main className="relative flex min-h-screen flex-col items-center justify-center px-6 py-14">
			<div className="absolute inset-0 bg-blueprint opacity-40" aria-hidden />

			<div className="relative w-full max-w-sm">
				<div className="mb-10 flex flex-col items-center gap-3 text-center">
					<Logo />
					<div className="flex items-center gap-2">
						<span className="font-display text-lg font-semibold tracking-tight">Synergy</span>
					</div>
				</div>

				<div className="rounded-xl border border-border bg-card p-8 shadow-lift">
					{!token ? (
						<>
							<h2 className="font-display text-2xl font-semibold">Invalid reset link</h2>
							<p className="mt-2 text-sm text-muted-foreground">
								This password reset link is missing or malformed. Request a new one to continue.
							</p>
							<p className="mt-7 text-center text-sm text-muted-foreground">
								<Link
									to="/forgot-password"
									className="underline-offset-4 transition-colors hover:text-primary hover:underline"
								>
									Request a new link
								</Link>
							</p>
						</>
					) : message ? (
						<>
							<h2 className="font-display text-2xl font-semibold">Password updated</h2>
							<p className="mt-2 text-sm text-muted-foreground">{message}</p>
							<Link to="/login">
								<Button className="mt-7 h-11 w-full">
									Sign in <ArrowRight className="size-4" />
								</Button>
							</Link>
						</>
					) : (
						<>
							<h2 className="font-display text-2xl font-semibold">Choose a new password</h2>
							<p className="mt-2 text-sm text-muted-foreground">
								Your new password must meet all of the requirements below.
							</p>

							<form className="mt-7 space-y-5" onSubmit={onSubmit}>
								<NewPasswordFields
									password={password}
									confirmPassword={confirmPassword}
									onPasswordChange={setPassword}
									onConfirmPasswordChange={setConfirmPassword}
									passwordsMatch={passwordsMatch}
									autoFocus
								/>

								{error && <p className="text-sm text-destructive">{error}</p>}

								<Button type="submit" disabled={submitting || !canSubmit} className="h-11 w-full">
									{submitting ? (
										<>
											<Loader2 className="size-4 animate-spin" /> Updating…
										</>
									) : (
										<>
											Update password <ArrowRight className="size-4" />
										</>
									)}
								</Button>
							</form>
						</>
					)}
				</div>

				<p className="mt-10 text-center text-xs text-muted-foreground">
					© {new Date().getFullYear()} Synergy
				</p>
			</div>
		</main>
	);
}
