import nextra from "nextra";

const withNextra = nextra({ themeConfig: "./theme.config.tsx" });

export default withNextra({
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  i18n: { locales: ["zh", "en"], defaultLocale: "zh" },
});
