import { NextResponse } from "next/server";

const ALLOWED_HOSTS = new Set([
  "community.fastly.steamstatic.com",
  "community.cloudflare.steamstatic.com",
  "community.akamai.steamstatic.com",
]);

const FALLBACK_HOSTS = [
  "community.fastly.steamstatic.com",
  "community.cloudflare.steamstatic.com",
];

/**
 * Proxy Steam economy item images with same-origin headers so WebGL2 can safely
 * bind them as textures without CORS canvas tainting.
 */
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url");

  if (!rawUrl) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }

  if (
    parsed.protocol !== "https:" ||
    !ALLOWED_HOSTS.has(parsed.hostname) ||
    !parsed.pathname.startsWith("/economy/image/")
  ) {
    return NextResponse.json({ error: "Disallowed image source" }, { status: 403 });
  }

  const candidateUrls = [
    parsed.toString(),
    ...FALLBACK_HOSTS.filter((h) => h !== parsed.hostname).map((host) => {
      const alt = new URL(parsed.toString());
      alt.hostname = host;
      return alt.toString();
    }),
  ];

  for (const targetUrl of candidateUrls) {
    try {
      const upstream = await fetch(targetUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0",
        },
        next: { revalidate: 86400 },
      });
      if (!upstream.ok) continue;

      const contentType = upstream.headers.get("content-type") || "image/png";
      if (!contentType.startsWith("image/")) continue;

      const buffer = await upstream.arrayBuffer();
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=86400, immutable",
        },
      });
    } catch {
      // Try next CDN mirror
    }
  }

  return NextResponse.json({ error: "Failed to fetch upstream image" }, { status: 502 });
}
