import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

const config: Config = {
  title: "codoc",
  tagline: "Synchronisation de documentation Confluence code",
  favicon: "img/favicon.png",

  future: {
    v4: true,
  },

  url: "https://klee-contrib.github.io",
  baseUrl: "codoc/",

  organizationName: "klee-contrib",
  projectName: "codoc",

  onBrokenLinks: "warn",
  onBrokenAnchors: "warn",

  plugins: [
    [
      "@cmfcmf/docusaurus-search-local",
      {
        language: ["fr"],
        indexBlog: false,
      },
    ],
  ],

  i18n: {
    defaultLocale: "fr",
    locales: ["fr"],
  },

  markdown: {
    mermaid: true,
    format: "detect",
    hooks: {
      onBrokenMarkdownImages: "warn",
    },
  },
  themes: ["@docusaurus/theme-mermaid"],

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          routeBasePath: "/",
          editUrl: "https://github.com/klee-contrib/codoc/edit/main/docs/",
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    colorMode: {
      defaultMode: "dark",
      disableSwitch: true,
      respectPrefersColorScheme: false,
    },
    mermaid: {
      theme: { light: "dark", dark: "dark" },
      options: {
        themeVariables: {
          darkMode: true,
          background: "#0e0e0e",
          primaryColor: "#1c1c1c",
          primaryBorderColor: "#4a4a4a",
          primaryTextColor: "#e6e6e6",
          lineColor: "#8a8a8a",
          clusterBkg: "#141414",
          clusterBorder: "#333333",
          edgeLabelBackground: "#141414",
        },
      },
    },
    docs: {
      sidebar: { hideable: true, autoCollapseCategories: false },
    },
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
    navbar: {
      title: "codoc",
      items: [
        { type: "docSidebar", sidebarId: "guide", position: "left", label: "Guide" },
        { type: "docSidebar", sidebarId: "commandes", position: "left", label: "Commandes" },
        { type: "docSidebar", sidebarId: "composants", position: "left", label: "Composants" },
        { type: "docSidebar", sidebarId: "editeurs", position: "left", label: "Éditeurs" },
        { type: "docSidebar", sidebarId: "configuration", position: "left", label: "Configuration" },
        {
          type: "html",
          value:
            '<a href="https://github.com/klee-contrib/codoc" target="_blank" rel="noopener noreferrer" class="navbar__item navbar__link header-github-link" aria-label="GitHub repository"></a>',
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Documentation",
          items: [
            { label: "Présentation", to: "/" },
            { label: "Premier projet", to: "/guide/premier-projet" },
            { label: "Commandes", to: "/commandes" },
            { label: "Composants", to: "/composants" },
            { label: "Configuration", to: "/configuration" },
          ],
        },
        {
          title: "Dépôt",
          items: [
            { label: "GitHub", href: "https://github.com/klee-contrib/codoc" },
            { label: "npm", href: "https://www.npmjs.com/package/codoc-cli" },
            { label: "Issues", href: "https://github.com/klee-contrib/codoc/issues" },
          ],
        },
      ],
    },
    prism: {
      theme: prismThemes.vsDark,
      darkTheme: prismThemes.vsDark,
      additionalLanguages: ["bash", "yaml"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
