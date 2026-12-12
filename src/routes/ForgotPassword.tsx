import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Loader2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/logo";
import { requestPasswordReset } from "@/lib/auth-api";

export function ForgotPassword() {
	const [email, setEmail] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);

	async function onSubmit(e: FormEvent) {
		e.preventDefault();
		setError(null);
		setSubmitting(true);
		try {
			const result = await requestPasswordReset(email);
			setMessage(result.message);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not send reset link");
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
					<h2 className="font-display text-2xl font-semibold">Reset your password</h2>
					<p className="mt-2 text-sm text-muted-foreground">
						Enter your work email and we'll send you a link to reset it.
					</p>

					{message ? (
						<p className="mt-7 text-sm text-muted-foreground">{message}</p>
					) : (
						<form className="mt-7 space-y-5" onSubmit={onSubmit}>
							<div className="space-y-2">
								<Label htmlFor="email">Work email</Label>
								<div className="relative">
									<Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
									<Input
										id="email"
										type="email"
										required
										autoComplete="username"
										autoFocus
										placeholder="name@company.com"
										className="h-11 pl-10"
										value={email}
										onChange={(e) => setEmail(e.target.value)}
									/>
								</div>
							</div>

							{error && <p className="text-sm text-destructive">{error}</p>}

							<Button type="submit" disabled={submitting} className="h-11 w-full">
								{submitting ? (
									<>
										<Loader2 className="size-4 animate-spin" /> Sending…
									</>
								) : (
									<>
										Send reset link <ArrowRight className="size-4" />
									</>
								)}
							</Button>
						</form>
					)}

					<p className="mt-7 text-center text-sm text-muted-foreground">
						<Link
							to="/login"
							className="underline-offset-4 transition-colors hover:text-primary hover:underline"
						>
							Back to sign in
						</Link>
					</p>
				</div>

				<p className="mt-10 text-center text-xs text-muted-foreground">
					© {new Date().getFullYear()} Synergy
				</p>
			</div>
		</main>
	);
}
