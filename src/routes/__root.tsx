import { Outlet, createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { useState, useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import RouteTransition from "@/components/RouteTransition";
import LoadingScreen from "@/components/LoadingScreen";
import NotFound from "@/pages/NotFound";
import appCss from "@/index.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0" },
      { title: "ADHAR - The Open Foundation for Cloud-Native Development" },
      {
        name: "description",
        content:
          "ADHAR streamlines cloud-native application development with integrated Define, Design, Develop, Deliver, Discover, and Decide workflows.",
      },
      { name: "author", content: "ADHAR Platform" },
      { name: "theme-color", content: "#6366F1" },
      { property: "og:title", content: "ADHAR - The Open Foundation" },
      {
        property: "og:description",
        content:
          "Streamline cloud-native application development with the best open-source tools integrated into one platform.",
      },
      { property: "og:type", content: "website" },
      // 1200x630 render of public/brand/banner-og.svg: the current logo.
      { property: "og:image", content: "https://adhar.io/og-image.png" },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Adhar logo: Open Cloud-Native Foundation" },
      { property: "og:site_name", content: "Adhar" },
      { property: "og:url", content: "https://adhar.io/" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@adhar_platform" },
      { name: "twitter:image", content: "https://adhar.io/og-image.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // The Adhar Console's favicon (adhar-console apps/console/public/favicon.svg).
      // The SVG is the only `icon`, as in the Console, so browsers never fall back to
      // a raster copy. /favicon.ico (same mark) serves clients that request it directly.
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml", sizes: "any" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Work+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@300;400;500;600;700&family=Sora:wght@200;300;400;500;600;700&family=Inter:wght@300;400;500;600;700&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
});

function RootComponent() {
  return (
    <RootDocument>
      <AppShell />
    </RootDocument>
  );
}

/** Hosts the global providers and the branded intro splash, wrapping the route Outlet. */
function AppShell() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Branded intro splash on first load.
    const timer = setTimeout(() => setIsLoading(false), 1500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      {isLoading ? (
            <LoadingScreen />
          ) : (
            <>
              <a href="#main-content" className="skip-to-content">
                Skip to content
              </a>
              <RouteTransition>
                <Outlet />
              </RouteTransition>
              <Toaster />
              <SonnerToaster />
            </>
      )}
    </ThemeProvider>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  // next-themes stamps the theme class on <html> before hydration, so the server
  // and client markup intentionally differ there — suppressHydrationWarning silences it.
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
