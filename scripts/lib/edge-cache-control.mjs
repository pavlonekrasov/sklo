export const BROWSER_CACHE_CONTROL = "public, max-age=0, must-revalidate";

const SHARED_CACHE_DIRECTIVE = /(?:^|[\s,])s-maxage\s*=/i;

export function edgeCacheControl(value) {
  if (typeof value !== "string" && !Array.isArray(value)) return value;
  const text = Array.isArray(value) ? value.join(", ") : value;
  return SHARED_CACHE_DIRECTIVE.test(text) ? BROWSER_CACHE_CONTROL : value;
}

const isCacheControl = (name) => String(name).toLowerCase() === "cache-control";

function rewriteHeaderList(headers) {
  if (Array.isArray(headers)) {
    if (headers.every(Array.isArray)) {
      return headers.map(([name, value]) => [name, isCacheControl(name) ? edgeCacheControl(value) : value]);
    }
    return headers.map((item, i) => (i % 2 === 1 && isCacheControl(headers[i - 1]) ? edgeCacheControl(item) : item));
  }
  if (headers && typeof headers === "object") {
    const out = { ...headers };
    for (const name of Object.keys(out)) if (isCacheControl(name)) out[name] = edgeCacheControl(out[name]);
    return out;
  }
  return headers;
}

export function withEdgeCacheControl(res) {
  const setHeader = res.setHeader.bind(res);
  res.setHeader = (name, value) => setHeader(name, isCacheControl(name) ? edgeCacheControl(value) : value);
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (statusCode, ...rest) => {
    const i = typeof rest[0] === "string" ? 1 : 0;
    if (rest[i] !== undefined) rest[i] = rewriteHeaderList(rest[i]);
    return writeHead(statusCode, ...rest);
  };
  return res;
}
