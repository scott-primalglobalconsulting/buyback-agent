'use client';

// Magic-link sign-in form. Client component: it holds the email field state and
// calls the browser (anon) Supabase client's signInWithOtp. No server secrets
// here by construction (createBrowserClient reads only NEXT_PUBLIC_* env).
import { useState } from 'react';
import { createBrowserClient } from '@/lib/db/browser-client';
import { Turnstile } from './turnstile';

// The Inbucket hint only applies to the LOCAL Supabase stack (which captures
// outbound mail in Inbucket). On a hosted project mail is really delivered, so
// the hint is hidden. NEXT_PUBLIC_SUPABASE_URL is inlined at build time.
const USES_LOCAL_INBUCKET = /localhost|127\.0\.0\.1/.test(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
);

// Public Turnstile site key. Unset (or empty) renders no widget, which is the
// local default: local Supabase has captcha off (supabase/config.toml).
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined;

type Status = 'idle' | 'sending' | 'sent' | 'error';

export function otpOptions(
  origin: string,
  captchaToken: string | null,
): { emailRedirectTo: string; captchaToken?: string } {
  const options: { emailRedirectTo: string; captchaToken?: string } = {
    emailRedirectTo: `${origin}/auth/callback`,
  };
  if (captchaToken !== null) options.captchaToken = captchaToken;
  return options;
}

// What the captcha means for submit. A pending token holds it; a widget that
// failed (script blocked, widget error) does not, because Supabase's captcha
// setting is the enforcer and a load failure must not become a sign-in outage.
export function captchaGate(
  siteKey: string | undefined,
  captchaToken: string | null,
  captchaFailed: boolean,
): { holdSubmit: boolean; notice: string | null } {
  if (siteKey === undefined) return { holdSubmit: false, notice: null };
  if (captchaFailed) {
    return {
      holdSubmit: false,
      notice: 'The security check did not load. If sign-in fails, reload the page.',
    };
  }
  return { holdSubmit: !captchaToken, notice: null };
}

export function SignInForm({ initialError }: { initialError?: string }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [message, setMessage] = useState<string | null>(
    initialError ? 'That sign-in link did not work. Request a new one below.' : null,
  );
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [widgetKey, setWidgetKey] = useState(0);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const captcha = captchaGate(TURNSTILE_SITE_KEY, captchaToken, captchaFailed);

  function onToken(token: string | null) {
    setCaptchaToken(token);
    if (token) setCaptchaFailed(false);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('sending');
    setMessage(null);

    const supabase = createBrowserClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: otpOptions(window.location.origin, captchaToken),
    });
    // A Turnstile token is single-use: remount the widget for a fresh one.
    setCaptchaToken(null);
    setWidgetKey((k) => k + 1);

    if (error) {
      setStatus('error');
      setMessage('We could not send the link. Check the address and try again.');
      return;
    }
    setStatus('sent');
  }

  if (status === 'sent') {
    return (
      <div className="state-card">
        <span className="state-badge">
          <span className="dot" />
          Link sent
        </span>
        <h2>Check your email</h2>
        <p>
          We sent a magic sign-in link to <b>{email.trim()}</b>. Open it to
          finish signing in. The link lands you back here automatically.
        </p>
        {USES_LOCAL_INBUCKET ? (
          <p className="disclaimer">
            Local dev: outbound mail is captured by the local inbox (Inbucket)
            at http://127.0.0.1:56324 rather than actually delivered.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="state-card">
      <span className="eyebrow">Sign in</span>
      <h2>Get a magic link</h2>
      <p>
        Enter your email and we will send a one-time sign-in link. No password.
      </p>
      <form onSubmit={onSubmit} className="signin-form">
        <label className="signin-label" htmlFor="email">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="signin-input"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={status === 'sending'}
        />
        {message ? <p className="signin-error">{message}</p> : null}
        {TURNSTILE_SITE_KEY ? (
          <Turnstile
            key={widgetKey}
            siteKey={TURNSTILE_SITE_KEY}
            onToken={onToken}
            onError={() => setCaptchaFailed(true)}
          />
        ) : null}
        {captcha.notice ? <p className="signin-error">{captcha.notice}</p> : null}
        <div className="state-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={status === 'sending' || captcha.holdSubmit}
          >
            {status === 'sending' ? 'Sending...' : 'Send magic link'}
          </button>
        </div>
      </form>
      {USES_LOCAL_INBUCKET ? (
        <p className="disclaimer">
          Local dev: the magic link is captured by the local mail inbox
          (Inbucket) at http://127.0.0.1:56324, not sent to a real mailbox.
        </p>
      ) : null}
    </div>
  );
}
