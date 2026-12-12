export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      name: "Al-Hameed Nexus",
      short_name: "NEXUS",
      description: "Intelligent Construction Management",
      start_url: "/",
      scope: "/",
      lang: "en",
      display: "standalone",
      background_color: "#faf8f5",
      theme_color: "#f06422",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
