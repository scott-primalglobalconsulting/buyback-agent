import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

// The site key is read at module load, so each render case stubs the env,
// resets the module cache and imports the form fresh.
async function renderForm(siteKey: string) {
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', siteKey);
  vi.resetModules();
  const { SignInForm } = await import('@/app/sign-in/sign-in-form');
  return renderToStaticMarkup(<SignInForm />);
}

function submitTag(html: string): string {
  const tag = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0];
  if (!tag) throw new Error('no submit button rendered');
  return tag;
}

afterEach(() => vi.unstubAllEnvs());

describe('sign-in captcha', () => {
  it('otpOptions passes the captcha token to Supabase', async () => {
    const { otpOptions } = await import('@/app/sign-in/sign-in-form');
    expect(otpOptions('https://x.test', 'tok')).toEqual({
      emailRedirectTo: 'https://x.test/auth/callback',
      captchaToken: 'tok',
    });
  });

  it('otpOptions omits captchaToken when there is none', async () => {
    const { otpOptions } = await import('@/app/sign-in/sign-in-form');
    const result = otpOptions('https://x.test', null);
    expect(result).toEqual({ emailRedirectTo: 'https://x.test/auth/callback' });
    expect('captchaToken' in result).toBe(false);
  });

  it('renders no captcha and an enabled submit when no site key is set', async () => {
    const html = await renderForm('');
    expect(html).not.toContain('data-turnstile');
    expect(submitTag(html)).not.toContain('disabled');
  });

  it('renders the captcha and holds submit until a token arrives when a site key is set', async () => {
    const html = await renderForm('1x00000000000000000000AA');
    expect(html).toContain('data-turnstile');
    expect(submitTag(html)).toContain('disabled');
  });

  it('captchaGate holds submit while a token is pending', async () => {
    const { captchaGate } = await import('@/app/sign-in/sign-in-form');
    expect(captchaGate('1x00000000000000000000AA', null, false)).toEqual({ holdSubmit: true, notice: null });
    expect(captchaGate('1x00000000000000000000AA', 'tok', false)).toEqual({ holdSubmit: false, notice: null });
  });

  it('captchaGate releases submit and shows the reload line when the widget fails', async () => {
    const { captchaGate } = await import('@/app/sign-in/sign-in-form');
    const gate = captchaGate('1x00000000000000000000AA', null, true);
    expect(gate.holdSubmit).toBe(false);
    expect(gate.notice).toMatch(/reload the page/i);
    expect(gate.notice).not.toContain('!');
  });

  it('captchaGate with no site key never holds submit or shows a notice', async () => {
    const { captchaGate } = await import('@/app/sign-in/sign-in-form');
    expect(captchaGate(undefined, null, false)).toEqual({ holdSubmit: false, notice: null });
  });

  it('loads Turnstile only from challenges.cloudflare.com', () => {
    const src = readFileSync(join(process.cwd(), 'app/sign-in/turnstile.tsx'), 'utf8');
    const urls = src.match(/https:\/\/[^\s'"`)]+/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url.startsWith('https://challenges.cloudflare.com/')).toBe(true);
  });
});
