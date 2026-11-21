import type { DocsThemeConfig } from "nextra-theme-docs";

const config: DocsThemeConfig = {
  logo: <strong>Notify Gateway</strong>,
  project: { link: "https://github.com/2Bdou/notify-gateway" },
  docsRepositoryBase: "https://github.com/2Bdou/notify-gateway/tree/main/docs",
  footer: { text: "Notify Gateway · multi-channel notifications" },
  i18n: [
    { locale: "zh", text: "中文" },
    { locale: "en", text: "English" },
  ],
};

export default config;
