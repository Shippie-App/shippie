<script lang="ts">
	/**
	 * /you/security/verify
	 *
	 * Device approval page — shown when an admin session does not yet hold a
	 * shippie_device_verified cookie.  Two paths:
	 *
	 *   A. "Use your phrase" — links to the phrase login, which can approve this
	 *      browser directly.
	 *
	 *   B. "Approve from another device" — this device is NEW; it shows a code
	 *      (from POST /request) and polls GET /status until an already-verified
	 *      device calls POST /approve with that code.  On approved: true, redirects
	 *      to /admin.
	 *
	 * Approved device affordance: if this device already holds the cookie
	 * (i.e. data.isVerified), it shows an "Approve a new device" panel where
	 * the admin can enter the code shown on the new device's screen.
	 */

	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';

	/** Passed via load — true if the current device is already verified. */
	const isVerified = $derived($page.data?.isVerified ?? false);

	// ---------------------------------------------------------------------------
	// "New device" state — request + polling
	// ---------------------------------------------------------------------------

	let requestId = $state('');
	let code = $state('');
	let polling = $state(false);
	let pollInterval: ReturnType<typeof setInterval> | null = null;
	let requestError = $state('');

	async function startRequest() {
		requestError = '';
		try {
			const res = await fetch('/you/security/verify/request', { method: 'POST' });
			if (!res.ok) {
				requestError = 'Could not create a verification request. Try again.';
				return;
			}
			const data = (await res.json()) as { requestId: string; code: string };
			requestId = data.requestId;
			code = data.code;
			polling = true;
			beginPolling();
		} catch {
			requestError = 'Network error. Please try again.';
		}
	}

	function beginPolling() {
		if (pollInterval) clearInterval(pollInterval);
		pollInterval = setInterval(async () => {
			try {
				const res = await fetch(`/you/security/verify/status?requestId=${encodeURIComponent(requestId)}`);
				if (!res.ok) return;
				const data = (await res.json()) as { verified: boolean };
				if (data.verified) {
					clearInterval(pollInterval!);
					polling = false;
					goto('/admin');
				}
			} catch {
				// network hiccup — keep polling
			}
		}, 2000);
	}

	onMount(() => {
		return () => {
			if (pollInterval) clearInterval(pollInterval);
		};
	});

	// ---------------------------------------------------------------------------
	// "Verified device" state — approve a new device
	// ---------------------------------------------------------------------------

	let approveCode = $state('');
	let approveStatus = $state<'idle' | 'ok' | 'not-found' | 'error'>('idle');
	let approving = $state(false);

	async function submitApprove() {
		if (!approveCode.trim()) return;
		approving = true;
		approveStatus = 'idle';
		try {
			const res = await fetch('/you/security/verify/approve', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ code: approveCode.trim().toUpperCase() }),
			});
			if (res.ok) {
				approveStatus = 'ok';
				approveCode = '';
			} else if (res.status === 404) {
				approveStatus = 'not-found';
			} else {
				approveStatus = 'error';
			}
		} catch {
			approveStatus = 'error';
		} finally {
			approving = false;
		}
	}
</script>

<main class="verify-page">
	<header class="verify-head">
		<p class="eyebrow">Back up &amp; sync</p>
		<h1>Approve this device.</h1>
	</header>

	{#if isVerified}
		<section class="panel" aria-labelledby="approve-title">
			<h2>Approve another device</h2>
			<p>
				Enter the 6-character code shown on the device you want to add.
			</p>

			<form onsubmit={(e) => { e.preventDefault(); submitApprove(); }}>
				<label for="approve-code">Code from new device</label>
				<input
					id="approve-code"
					type="text"
					maxlength="6"
					placeholder="ABC123"
					bind:value={approveCode}
					class="code-input"
				/>
				<button type="submit" disabled={approving || !approveCode.trim()}>
					{approving ? 'Approving...' : 'Approve device'}
				</button>
			</form>

			{#if approveStatus === 'ok'}
				<p class="status-ok">Device approved. The other device will continue shortly.</p>
			{:else if approveStatus === 'not-found'}
				<p class="status-err">Code not found or expired. Ask the other device to generate a new code.</p>
			{:else if approveStatus === 'error'}
				<p class="status-err">Something went wrong. Please try again.</p>
			{/if}
		</section>

	{:else}
		<p class="intro">
			This browser needs your phrase or another approved device before it can continue.
		</p>

		<section class="panel" aria-labelledby="phrase-title">
			<h2 id="phrase-title">Use your phrase</h2>
			<p>
				Sign in with your Shippie phrase to approve this browser immediately.
			</p>
			<a href="/auth/login?mode=recovery" class="btn-primary">Enter phrase</a>
		</section>

		<section class="panel" aria-labelledby="device-title">
			<h2 id="device-title">Approve from another device</h2>
			<p>
				Generate a short code here, then enter it on a device that already has Back up &amp; sync.
			</p>

			{#if !code}
				<button onclick={startRequest} disabled={polling}>
					{polling ? 'Requesting...' : 'Generate code'}
				</button>
				{#if requestError}
					<p class="status-err">{requestError}</p>
				{/if}
			{:else}
				<p>Show this code on your approved device:</p>
				<p class="approval-code">{code}</p>
				{#if polling}
					<p class="status-waiting">Waiting for approval…</p>
				{/if}
				<button onclick={startRequest} class="btn-secondary">Generate new code</button>
			{/if}
		</section>
	{/if}
</main>

<style>
	.verify-page {
		min-height: 100dvh;
		max-width: 680px;
		margin: 0 auto;
		padding: calc(var(--safe-top, 0px) + var(--space-2xl)) clamp(1rem, 5vw, 2rem)
			calc(var(--safe-bottom, 0px) + var(--space-3xl));
		color: var(--text);
		background: var(--bg);
	}

	.verify-head {
		display: grid;
		gap: var(--space-sm);
		margin-bottom: var(--space-lg);
	}

	.eyebrow {
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-caption);
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--sunset);
	}

	h1 {
		max-width: 9ch;
		margin: 0;
		font-family: var(--font-heading);
		font-size: clamp(3.2rem, 11vw, 6rem);
		line-height: 0.92;
		letter-spacing: 0;
	}

	.intro {
		max-width: 40rem;
		color: var(--text-secondary);
		margin: 0 0 var(--space-lg);
		font-size: var(--text-lede);
		line-height: 1.45;
	}

	.panel {
		display: grid;
		gap: var(--space-sm);
		padding: var(--space-lg) 0;
		border-top: 1px solid var(--border-light);
	}

	h2 {
		margin: 0;
		font-family: var(--font-heading);
		font-size: var(--text-subhead);
		letter-spacing: 0;
	}

	p {
		margin: 0;
		color: var(--text-secondary);
		line-height: 1.6;
	}

	.approval-code {
		width: max-content;
		margin: var(--space-xs) 0;
		padding: 0.45rem 0.7rem;
		border: 1px solid var(--border-light);
		border-radius: var(--lumen-r-sm);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: clamp(1.8rem, 8vw, 2.8rem);
		letter-spacing: 0.18em;
		font-weight: 700;
	}

	.code-input {
		display: block;
		width: min(100%, 13rem);
		min-height: var(--touch-min, 44px);
		margin: 0.5rem 0 0.75rem;
		padding: 0.65rem 0.85rem;
		border: 1px solid var(--border-light);
		border-radius: var(--lumen-r-sm);
		background: var(--surface);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: 1.15rem;
		letter-spacing: 0.15em;
		text-transform: uppercase;
	}

	button,
	.btn-primary,
	.btn-secondary {
		min-height: var(--touch-min, 44px);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: max-content;
		padding: 0 1.05rem;
		border-radius: var(--lumen-r-pill);
		font: inherit;
		font-family: var(--font-mono);
		font-size: var(--text-caption);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-decoration: none;
		cursor: pointer;
		transition:
			transform var(--sg-fast, 120ms) ease,
			border-color var(--sg-fast, 120ms) ease,
			background var(--sg-fast, 120ms) ease;
	}

	button {
		border: 1px solid var(--sunset);
		background: var(--sunset);
		color: #fff;
	}

	button:hover:not(:disabled),
	.btn-primary:hover,
	.btn-secondary:hover {
		transform: translateY(-1px);
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.btn-primary {
		border: 1px solid var(--sunset);
		background: var(--sunset);
		color: #fff;
	}

	.btn-secondary {
		background: transparent;
		color: var(--text);
		border: 1px solid var(--border-light);
		margin-top: 0.5rem;
	}

	button:focus-visible,
	.btn-primary:focus-visible,
	.btn-secondary:focus-visible,
	.code-input:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--sunset) 42%, transparent);
		outline-offset: 3px;
	}

	.status-ok {
		color: var(--success, #2e7d5b);
		margin-top: 0.5rem;
	}

	.status-err {
		color: var(--danger, #b43f2a);
		margin-top: 0.5rem;
	}

	.status-waiting {
		color: var(--text-light);
		font-family: var(--font-mono);
		font-size: var(--text-caption);
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	label {
		display: block;
		color: var(--text-secondary);
		font-family: var(--font-mono);
		font-size: var(--text-caption);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		margin-bottom: 0.25rem;
	}

	form {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
	}
</style>
