/** Live client/coach portal — used for emails and invite links. */
export const CANONICAL_PUBLIC_APP_URL = "https://checkin.vanahealth.com.au";

function hostnameOf(url: string): string | null {
  try {
    const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    return new URL(withScheme).hostname;
  } catch {
    return null;
  }
}

/**
 * Resolve public app base URL for emails and invite links.
 * Never points clients at *.vercel.app preview/alpha hosts — those break
 * sign-in and look wrong in email. Prefer env, else request origin, else canonical.
 */
export function resolveAppBaseUrl(requestUrl?: string): string {
  let baseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
  if (!baseUrl && requestUrl) {
    try {
      baseUrl = new URL(requestUrl).origin;
    } catch {
      // ignore
    }
  }
  baseUrl = baseUrl.replace(/\/$/, "");

  const host = baseUrl ? hostnameOf(baseUrl) : null;
  if (!host || host.endsWith(".vercel.app")) {
    return CANONICAL_PUBLIC_APP_URL;
  }

  return baseUrl || CANONICAL_PUBLIC_APP_URL;
}
