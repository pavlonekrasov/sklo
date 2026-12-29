import assert from "node:assert/strict";
import test from "node:test";

const { getGitHubStars } = await import("../../../apps/web/src/lib/github.ts");

/** What the site makes of GitHub's `answer`, and how it asked. */
async function ask(t, answer) {
  const fetch = t.mock.method(globalThis, "fetch", async () => answer());
  const stars = await getGitHubStars();
  return { stars, request: fetch.mock.calls[0].arguments[1] };
}

test("several copies of the site behind one address stay within GitHub's 60 requests an hour", async (t) => {
  const { stars, request } = await ask(t, () => Response.json({ stargazers_count: 34 }));
  assert.equal(stars, 34);
  // Builds, previews and dev servers each start with an empty cache and ask on their own.
  const copies = 8;
  assert.ok((copies * 3600) / request.next.revalidate <= 60, `asked every ${request.next.revalidate} s`);
});

test("a count that GitHub doesn't give is unknown, never made up", async (t) => {
  for (const answer of [
    () => new Response("{}", { status: 403 }),
    () => Response.json({ stargazers_count: "34" }),
    () => new Response("<html>"),
    () => Promise.reject(new TypeError("offline")),
  ]) {
    assert.equal((await ask(t, answer)).stars, null);
    t.mock.restoreAll();
  }
});
