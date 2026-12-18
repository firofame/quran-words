import { useState } from "react";
import type { FormEvent } from "react";
import { isValidSyncEmail, normalizeSyncEmail } from "../lib/sync";
import type { SyncStatus } from "../hooks/use-words-sync";

export interface SyncCardProps {
	/** The email this device syncs with, or null when sync is off. */
	email: string | null;
	status: SyncStatus;
	onLink: (code: string, email: string) => string | null;
	onStop: () => void;
}

const STATUS_TEXT: Record<SyncStatus, string> = {
	off: "",
	syncing: "Syncing…",
	synced: "Up to date",
	offline: "Offline. Words will sync when the connection returns.",
};

const OTP_TIMEOUT_MS = 10_000;

interface OtpResult {
	status: number;
	error: string | null;
	code: string | null;
}

async function postOtp(path: string, body: Record<string, string>): Promise<OtpResult> {
	const response = await fetch(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
		cache: "no-store",
		signal: AbortSignal.timeout(OTP_TIMEOUT_MS),
	});
	let data: unknown = null;
	try {
		data = await response.json();
	} catch {
		// A body that is not JSON is handled by the status below.
	}
	const error = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : null;
	const code = data && typeof data === "object" && "code" in data && typeof data.code === "string" ? data.code : null;
	return { status: response.status, error, code };
}

/** Opt-in sync of the words between devices, through the same email sign-in as the reader. */
export function SyncCard({ email, status, onLink, onStop }: SyncCardProps) {
	const [enteredEmail, setEnteredEmail] = useState("");
	const [otp, setOtp] = useState("");
	const [awaitingCode, setAwaitingCode] = useState(false);
	const [otpError, setOtpError] = useState<string | null>(null);
	const [sending, setSending] = useState(false);
	const [verifying, setVerifying] = useState(false);

	const requestCode = async () => {
		if (!isValidSyncEmail(enteredEmail)) {
			setOtpError("Enter a valid email address.");
			return;
		}
		setOtpError(null);
		setSending(true);
		try {
			const result = await postOtp("/api/sync/otp/request", { email: normalizeSyncEmail(enteredEmail) });
			if (result.status === 503) {
				setOtpError("Email login isn't set up yet.");
				return;
			}
			if (result.status !== 200) {
				setOtpError(result.error ?? "Couldn't send the code. Try again later.");
				return;
			}
			setOtp("");
			setAwaitingCode(true);
		} catch {
			setOtpError("The sync service couldn't be reached. Check your connection and try again.");
		} finally {
			setSending(false);
		}
	};

	const verifyCode = async () => {
		if (!/^\d{6}$/.test(otp)) {
			setOtpError("Enter the 6-digit code from your email.");
			return;
		}
		setOtpError(null);
		setVerifying(true);
		try {
			const normalizedEmail = normalizeSyncEmail(enteredEmail);
			const result = await postOtp("/api/sync/otp/verify", { email: normalizedEmail, code: otp });
			if (result.status === 503) {
				setOtpError("Email login isn't set up yet.");
				return;
			}
			if (result.status !== 200 || !result.code) {
				setOtpError(result.error ?? "That code didn't work. Try again.");
				if (result.error?.startsWith("Code expired")) {
					setAwaitingCode(false);
					setOtp("");
				}
				return;
			}
			const problem = onLink(result.code, normalizedEmail);
			if (problem) {
				setOtpError(problem);
				return;
			}
			setEnteredEmail("");
			setOtp("");
			setAwaitingCode(false);
		} catch {
			setOtpError("The sync service couldn't be reached. Check your connection and try again.");
		} finally {
			setVerifying(false);
		}
	};

	const submitOtpForm = (event: FormEvent) => {
		event.preventDefault();
		void (awaitingCode ? verifyCode() : requestCode());
	};

	return (
		<section id="sync-settings" className="page-card">
			<div className="card-heading-row">
				<div>
					<h2>Sync with the reader</h2>
					<p>Sign in with the email you use in the Quran reader: your words follow you to every device, and new words come from the ayahs you just read. Nothing leaves this device until you turn this on.</p>
				</div>
			</div>
			{email ? (
				<div className="sync-body">
					<p className="muted-copy">Syncing with {email}. New words come from the ayahs you just read in the reader.</p>
					<div className="sync-row">
						<span className="sync-status" data-status={status} role="status">{STATUS_TEXT[status]}</span>
						<button type="button" className="text-button" onClick={onStop}>Stop syncing</button>
					</div>
				</div>
			) : (
				<div className="sync-body">
					<form className="sync-email-form" noValidate onSubmit={submitOtpForm}>
						<label htmlFor="sync-email-input">Sign in with your email</label>
						<input
							id="sync-email-input"
							type="email"
							inputMode="email"
							autoComplete="email"
							spellCheck={false}
							placeholder="you@example.com"
							disabled={sending || verifying || awaitingCode}
							value={enteredEmail}
							onChange={event => setEnteredEmail(event.target.value)}
						/>
						{awaitingCode && <>
							<label htmlFor="sync-otp-input">6-digit code</label>
							<input
								id="sync-otp-input"
								type="text"
								inputMode="numeric"
								autoComplete="one-time-code"
								autoCapitalize="none"
								spellCheck={false}
								maxLength={6}
								placeholder="123456"
								disabled={verifying}
								value={otp}
								onChange={event => setOtp(event.target.value.replace(/\D/g, ""))}
							/>
						</>}
						<p className="muted-copy">Enter your email and we&apos;ll send a 6-digit code. Same email = same words on every device. No password to remember.</p>
						{awaitingCode && <p className="muted-copy">We sent a code to {normalizeSyncEmail(enteredEmail)}. It expires in 10 minutes.</p>}
						<div className="sync-row">
							{awaitingCode ? (
								<button type="submit" className="primary-button" disabled={verifying || otp.length !== 6}>{verifying ? "Verifying…" : "Verify"}</button>
							) : (
								<button type="submit" className="primary-button" disabled={sending || !enteredEmail.trim()}>{sending ? "Sending…" : "Send code"}</button>
							)}
						</div>
						{otpError && <p className="sync-error" role="alert">{otpError}</p>}
					</form>
				</div>
			)}
		</section>
	);
}
