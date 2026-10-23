export type SmtpAuthMechanism = "PLAIN" | "LOGIN";

/** Pull the SASL mechanisms out of an EHLO reply (`250-AUTH PLAIN LOGIN`, legacy `250-AUTH=PLAIN`). */
export function parseAuthMechanisms(ehloText: string): string[] {
  const mechanisms = new Set<string>();
  for (const line of ehloText.split("\n")) {
    const match = line.match(/^250[- ]AUTH[= ](.+)$/i);
    if (!match) continue;
    for (const part of match[1].trim().split(/\s+/)) {
      if (part) mechanisms.add(part.toUpperCase());
    }
  }
  return [...mechanisms];
}

/** Prefer PLAIN (single round trip) and fall back to LOGIN. */
export function pickAuthMechanism(mechanisms: readonly string[]): SmtpAuthMechanism | null {
  if (mechanisms.includes("PLAIN")) return "PLAIN";
  if (mechanisms.includes("LOGIN")) return "LOGIN";
  return null;
}
