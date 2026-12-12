import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

import { ArrowRight, KeyRound, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { isPasswordValid } from "@/lib/password-policy";

const RESEND_COOLDOWN_SECONDS = 45;

export function Login() {
	const { user, logoutReason, login, verifyOtp, resendOtp, changePassword } = useAuth();
	const [stage, setStage] = useState<"credentials" | "otp" | "setPassword">("credentials");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [code, setCode] = useState("");
	const [maskedEmail, setMaskedEmail] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);
	const [resendCooldown, setResendCooldown] = useState(0);

	const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
	const canSubmitNewPassword = isPasswordValid(newPassword) && passwordsMatch;

	useEffect(() => {
		if (resendCooldown <= 0) return;
		const timer = setInterval(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
		return () => clearInterval(timer);
	}, [resendCooldown]);

	// After login always land on the home dashboard, never the previously visited page.
	if (user) return <Navigate to="/" replace />;

	async function onSubmitCredentials(e: FormEvent) {
		e.preventDefault();
		setError(null);
		setSubmitting(true);
		try {
			const result = await login(email, password);
			if ("requiresPasswordChange" in result) {
				setStage("setPassword");
			} else if (result.requiresOtp) {
				setMaskedEmail(result.maskedEmail);
				setCode("");
				setResendCooldown(RESEND_COOLDOWN_SECONDS);
				setStage("otp");
			}
			// Otherwise login() already set the user; the redirect guard handles it.
		} catch (err) {
			setError(err instanceof Error ? err.message : "Login failed");
		} finally {
			setSubmitting(false);
		}
	}

	async function onSubmitOtp(e: FormEvent) {
		e.preventDefault();
		setError(null);
		setSubmitting(true);
		try {
			const result = await verifyOtp(code);
			if ("requiresPasswordChange" in result) {
				setStage("setPassword");
			}
			// Otherwise verifyOtp() set the user; the redirect guard handles it.
		} catch (err) {
			setError(err instanceof Error ? err.message : "Verification failed");
		} finally {
			setSubmitting(false);
		}
	}

	async function onSubmitNewPassword(e: FormEvent) {
		e.preventDefault();
		setError(null);
		setSubmitting(true);
		try {
			await changePassword(newPassword);
			// changePassword sets the user on success; the redirect guard takes over.
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not update password");
		} finally {
			setSubmitting(false);
		}
	}

	async function onResend() {
		setError(null);
		try {
			const result = await resendOtp();
			setMaskedEmail(result.maskedEmail);
			setResendCooldown(RESEND_COOLDOWN_SECONDS);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not resend code");
		}
	}

	function useDifferentAccount() {
		setStage("credentials");
		setPassword("");
		setCode("");
		setError(null);
	}

	return (
		<main className="relative flex min-h-screen flex-col items-center justify-center px-6 py-14">
			<div className="absolute inset-0 bg-blueprint opacity-40" aria-hidden />

			<div className="relative w-full max-w-sm">
				<div className="rounded-xl border border-border bg-card p-8 shadow-lift">
					<div className="mb-5 flex flex-col items-center gap-3 text-center">
						<div>
							<img
								src={"https://6340214.app.netsuite.com/core/media/media.nl?id=495677&c=6340214&h=Xi7fuCb1JlwZVIUk_mLLfU6XxDmmukgsZNmvW2_ZAXEdR3Uh"}
								alt="Synergy — manage projects, achieve more"
								className="h-18 w-auto"
							/>
						</div>
					</div>

					{stage === "credentials" ? (
						<>
							<h2 className="font-display text-2xl font-semibold text-center">Sign in to your workspace</h2>
							<p className="mt-2 text-sm text-muted-foreground text-center">
								Use your corporate credentials to continue.
							</p>

							{logoutReason === "inactivity" && (
								<p className="mt-4 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
									You were signed out due to inactivity.
								</p>
							)}

							{logoutReason === "session_replaced" && (
								<p className="mt-4 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
									You were signed out because your account was signed in on another device.
								</p>
							)}

							<form className="mt-7 space-y-5" onSubmit={onSubmitCredentials}>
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

								<div className="space-y-2">
									<div className="flex items-center justify-between">
										<Label htmlFor="password">Password</Label>
										<Link
											to="/forgot-password"
											className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
										>
											Forgot password?
										</Link>
									</div>
									<div className="relative">
										<Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
										<Input
											id="password"
											type="password"
											required
											autoComplete="current-password"
											placeholder="••••••••"
											className="h-11 pl-10"
											value={password}
											onChange={(e) => setPassword(e.target.value)}
										/>
									</div>
								</div>

								{error && <p className="text-sm text-destructive">{error}</p>}

								<Button type="submit" disabled={submitting} className="h-11 w-full">
									{submitting ? (
										<>
											<Loader2 className="size-4 animate-spin" /> Signing in…
										</>
									) : (
										<>
											Sign in <ArrowRight className="size-4" />
										</>
									)}
								</Button>
							</form>
						</>
					) : stage === "otp" ? (
						<>
							<div className="flex items-center gap-2">
								<ShieldCheck className="size-5 text-primary" />
								<h2 className="font-display text-2xl font-semibold">Verify it's you</h2>
							</div>
							<p className="mt-2 text-sm text-muted-foreground">
								We sent a verification code to <span className="font-medium text-foreground">{maskedEmail}</span>.
							</p>

							<form className="mt-7 space-y-5" onSubmit={onSubmitOtp}>
								<div className="space-y-2">
									<Label htmlFor="code">Verification code</Label>
									<Input
										id="code"
										type="text"
										inputMode="numeric"
										pattern="[0-9]*"
										autoComplete="one-time-code"
										autoFocus
										required
										maxLength={6}
										placeholder="000000"
										className="h-11 text-center text-lg tracking-[0.5em]"
										value={code}
										onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
									/>
								</div>

								{error && <p className="text-sm text-destructive">{error}</p>}

								<Button type="submit" disabled={submitting || code.length < 6} className="h-11 w-full">
									{submitting ? (
										<>
											<Loader2 className="size-4 animate-spin" /> Verifying…
										</>
									) : (
										<>
											Verify <ArrowRight className="size-4" />
										</>
									)}
								</Button>

								<div className="flex items-center justify-between text-xs text-muted-foreground">
									<button
										type="button"
										onClick={useDifferentAccount}
										className="underline-offset-4 transition-colors hover:text-primary hover:underline"
									>
										Use a different account
									</button>
									<button
										type="button"
										onClick={onResend}
										disabled={resendCooldown > 0}
										className="underline-offset-4 transition-colors hover:text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
									>
										{resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : "Resend code"}
									</button>
								</div>
							</form>
						</>
					) : (
						<>
							<div className="flex items-center gap-2">
								<KeyRound className="size-5 text-primary" />
								<h2 className="font-display text-2xl font-semibold">Set your password</h2>
							</div>
							<p className="mt-2 text-sm text-muted-foreground">
								Before you continue, choose a new password to replace your temporary one.
							</p>

							<form className="mt-7 space-y-5" onSubmit={onSubmitNewPassword}>
								<NewPasswordFields
									password={newPassword}
									confirmPassword={confirmPassword}
									onPasswordChange={setNewPassword}
									onConfirmPasswordChange={setConfirmPassword}
									passwordsMatch={passwordsMatch}
									autoFocus
								/>

								{error && <p className="text-sm text-destructive">{error}</p>}

								<Button type="submit" disabled={submitting || !canSubmitNewPassword} className="h-11 w-full">
									{submitting ? (
										<>
											<Loader2 className="size-4 animate-spin" /> Saving…
										</>
									) : (
										<>
											Save and continue <ArrowRight className="size-4" />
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
