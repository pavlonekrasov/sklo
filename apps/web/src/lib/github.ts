const GITHUB_REPO = "pavlonekrasov/liquid-glass-web";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
export const NPM_URL = "https://www.npmjs.com/package/@pavlonekrasov/liquid-glass-web";
export const SITE_URL = "https://liquidglass.pavlonekrasov.com";
export const PACKAGE_VERSION = "3.0.0";

/**
 * How long a star count lasts, in seconds. GitHub answers 60 requests an hour from one address, and
 * every copy of the site behind that address asks on its own.
 */
export const STARS_LAST_SEC = 600;

interface GitHubRepoResponse {
  stargazers_count?: unknown;
}

/**
 * Fetches the live GitHub star count on the server (cached via ISR).
 * Returns null if offline, timed out, or rate-limited — never fabricates a number.
 */
export async function getGitHubStars(): Promise<number | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "liquid-glass-web-docs",
      },
      next: { revalidate: STARS_LAST_SEC },
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GitHubRepoResponse;
    return typeof data.stargazers_count === "number" && Number.isFinite(data.stargazers_count)
      ? data.stargazers_count
      : null;
  } catch {
    return null;
  }
}

