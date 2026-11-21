import en from "../../i18n/en.json";
import zh from "../../i18n/zh.json";

export type Locale = "zh" | "en";

export const I18N_MESSAGES: Record<Locale, Record<string, string>> = { zh, en };

export function useTranslation(locale: Locale = "zh") {
  return {
    locale,
    t(key: string): string {
      return I18N_MESSAGES[locale][key] || I18N_MESSAGES.zh[key] || key;
    },
  };
}
