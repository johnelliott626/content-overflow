// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import starlight from "@astrojs/starlight";

import { sources } from "./docs.sources.mjs";
import { buildSidebar } from "./scripts/sidebar.mjs";
import { base, repositoryUrl, site, siteName } from "./site.config.mjs";

import starlightThemeNova from "starlight-theme-nova";

// General is authored in this repository. Remote groups come from the sync
// manifest and follow each repository's directory layout. See scripts/sidebar.mjs.
const remoteSections = buildSidebar(sources);

export default defineConfig({
  site,
  base: base || undefined,
  trailingSlash: "always",
  vite: {
    optimizeDeps: {
      // React ships `react-dom/client` as CommonJS. The production build
      // converts it, but `astro dev` serves modules as native ESM, and without
      // pre-bundling the browser cannot read a named `createRoot` export off a
      // CJS file -- every React island then fails to hydrate in dev only.
      include: ["react", "react-dom", "react-dom/client"],
    },
  },
  integrations: [
    // Interactive diagrams are React islands; see src/components/diagram/.
    react(),
    starlight({
      title: siteName,
      description:
        "Documentation gathered from across the Content Services repositories.",
      plugins: [starlightThemeNova()],
      favicon: "/favicon.svg",
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: repositoryUrl,
        },
      ],
      sidebar: [
        {
          label: "General",
          items: [{
            autogenerate: {
              directory: "general",
              collapsed: true,
            },
          }],
        },
        ...remoteSections,
      ],
      lastUpdated: true,
      pagination: true,
      credits: false,
      components: {
        // Shows which upstream repository a page came from.
        Footer: "./src/components/Footer.astro",
      },
    }),
  ],
});
