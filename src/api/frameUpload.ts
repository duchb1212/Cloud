type UploadCapability = {
  upload_id: string;
  upload: { method: string; url: string; headers: Record<string, string> };
};

type UploadOptions = { pageUrl: string; apiBase: string; bucket?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

function validBucket(bucket: string) {
  return bucket.length >= 3 && bucket.length <= 63 && /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(bucket)
    && !bucket.includes("..") && !/^\d+\.\d+\.\d+\.\d+$/.test(bucket);
}

function s3Endpoint(host: string) {
  // Only AWS-owned S3 endpoints; a string containing "s3" is insufficient.
  const match = /^(?:(.+)\.)?s3(?:\.dualstack)?(?:[.-]([a-z]{2}(?:-[a-z]+)+-\d+))?\.amazonaws\.com(\.cn)?$/.exec(host);
  if (!match || (match[3] && !match[2]?.startsWith("cn-")) || (!match[3] && match[2]?.startsWith("cn-"))) return null;
  return { bucket: match[1], region: match[2] };
}

function validSignature(url: URL, region?: string) {
  const query = url.searchParams;
  const keys = [...query.keys()];
  if (new Set(keys.map(key => key.toLowerCase())).size !== keys.length) return false;
  if (query.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256") return false;
  const credential = query.get("X-Amz-Credential")?.split("/");
  const date = query.get("X-Amz-Date") || "";
  const expiry = query.get("X-Amz-Expires") || "";
  const signedHeaders = query.get("X-Amz-SignedHeaders")?.split(";") || [];
  return !!credential && credential.length === 5 && !!credential[0]
    && /^\d{8}T\d{6}Z$/.test(date) && credential[1] === date.slice(0, 8)
    && /^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(credential[2]) && (!region || credential[2] === region)
    && credential[3] === "s3" && credential[4] === "aws4_request"
    && /^\d+$/.test(expiry) && Number(expiry) >= 1 && Number(expiry) <= 604800
    && signedHeaders.includes("host") && signedHeaders.includes("content-type")
    && /^[0-9a-f]{64}$/i.test(query.get("X-Amz-Signature") || "");
}

/** Validate the short-lived upload capability returned by the authenticated API.
 * Bucket configuration is an optional pin: the API already chooses the bucket.
 * This checks URL structure, not the cryptographic signature (S3 verifies that).
 */
export function resolveFrameUpload(capability: UploadCapability, options: UploadOptions): { url: URL; kind: "local" | "s3" } {
  const invalid = () => { throw new Error("INVALID_FRAME_UPLOAD"); };
  if (capability.upload?.method !== "PUT" || !uuid.test(capability.upload_id)) return invalid();
  let url: URL;
  let api: URL;
  let page: URL;
  try {
    page = new URL(options.pageUrl);
    api = new URL(options.apiBase, page);
    url = new URL(capability.upload.url, api);
  } catch { return invalid(); }
  if (url.username || url.password || url.hash || /[\s\\]/.test(capability.upload.url)) return invalid();
  const headers = Object.entries(capability.upload.headers || {});
  const names = headers.map(([name]) => name.toLowerCase());
  if (new Set(names).size !== names.length || headers.some(([, value]) => /[\r\n]/.test(value))) return invalid();
  const contentType = headers.find(([name]) => name.toLowerCase() === "content-type")?.[1];
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType || "")) return invalid();

  const trustedOrigin = url.origin === page.origin || url.origin === api.origin
    || (url.protocol === "http:" && loopback.has(url.hostname) && loopback.has(page.hostname));
  if (trustedOrigin && ["http:", "https:"].includes(url.protocol)
    && url.pathname === `/local-uploads/${capability.upload_id}` && !url.search) {
    if (names.some(name => !["content-type", "x-upload-token"].includes(name))
      || !/^[0-9a-f]{64}$/i.test(headers.find(([name]) => name.toLowerCase() === "x-upload-token")?.[1] || "")) return invalid();
    return { url, kind: "local" };
  }

  if (url.protocol !== "https:" || url.port || names.some(name => name !== "content-type")) return invalid();
  const endpoint = s3Endpoint(url.hostname);
  if (!endpoint) return invalid();
  const segments = url.pathname.split("/").slice(1);
  const bucket = endpoint.bucket || segments.shift() || "";
  if (!validBucket(bucket) || (options.bucket?.trim() && options.bucket.trim() !== bucket)
    || segments.length !== 4 || segments[0] !== "frames" || segments[1] !== "tmp"
    || !uuid.test(segments[2]) || segments[3] !== capability.upload_id || !validSignature(url, endpoint.region)) return invalid();
  return { url, kind: "s3" };
}
