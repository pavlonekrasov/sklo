import { buildAiMarkdown, buildComponentMarkdown, getComponentDoc } from "@/lib/docsContent";

export const revalidate = 3600;

const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
};

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slug.endsWith(".md")) return new Response("Not found", { status: 404 });
  const name = slug.slice(0, -3);
  if (name === "ai") return new Response(buildAiMarkdown(), { headers: HEADERS });
  const spec = getComponentDoc(name);
  if (!spec) return new Response("Not found", { status: 404 });
  return new Response(buildComponentMarkdown(spec), { headers: HEADERS });
}
