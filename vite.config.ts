import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Cloudflare Worker build (`npm run build:worker`): the Worker serves the API on the
  // same origin, so the app must call /api — never an API URL from a local .env file
  // (a real environment variable outranks every .env file in Vite).
  if (mode === "worker") process.env.VITE_API_URL = "/api";

  return {
  server: {
    host: "::",
    port: 8080,
    proxy: {
      '/api': {
        target: 'http://localhost:5003',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),
    VitePWA({
      // New SW waits until the user taps "Update now" in PWAUpdatePrompt
      registerType: "prompt",
      includeAssets: ["favicon.png", "logo-icon.png", "apple-touch-icon.png", "robots.txt"],
      manifest: {
        name: "Solidarity Connect",
        short_name: "SOLIDARITY",
        description: "Official member portal of Solidarity Youth Movement Kerala",
        id: "/",
        lang: "en-IN",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        theme_color: "#dc2626",
        background_color: "#ffffff",
        categories: ["productivity", "utilities"],
        // Full-bleed opaque squares — transparent-corner logo-icon.png gets black
        // corners when iOS/Android apply their own mask
        icons: [
          {
            src: "/icon-192.png?v=2",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png?v=2",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-maskable-192.png?v=2",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "/icon-maskable-512.png?v=2",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          {
            name: "Members",
            short_name: "Members",
            url: "/members",
            icons: [{ src: "/icon-192.png?v=2", sizes: "192x192" }],
          },
          {
            name: "Dashboard",
            short_name: "Dashboard",
            url: "/",
            icons: [{ src: "/icon-192.png?v=2", sizes: "192x192" }],
          },
        ],
      },
      workbox: {
        // Cache static assets (cache-first)
        globPatterns: ["**/*.{js,css,html,ico,png,jpg,svg,woff,woff2}"],
        runtimeCaching: [
          {
            // API calls — network-first, fall back to cache
            urlPattern: /^https?:\/\/.*\/api\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "api-cache",
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24, // 24 hours
              },
              networkTimeoutSeconds: 10,
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Google Fonts — stale-while-revalidate
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "google-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Font files — cache-first
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "gstatic-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Images — cache-first with 30-day expiry
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "image-cache",
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
        // Offline fallback — serve /index.html for navigation requests
        navigateFallback: "/index.html",
        // Same-origin server paths: /cdn/* serves uploaded files (opened in iframes and
        // new tabs, which are navigations) — never answer those with the app shell.
        // Real files, not SPA routes: the static About page and the crawler files
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn\//, /^\/health$/, /^\/about(\/|$)/, /^\/(robots\.txt|sitemap\.xml|llms\.txt)$/],
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        // Enable SW in dev so you can test locally
        enabled: false,
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  };
});
