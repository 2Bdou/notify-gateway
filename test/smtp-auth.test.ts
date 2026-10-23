import { describe, expect, it } from "vitest";
import { parseAuthMechanisms, pickAuthMechanism } from "../src/channels/smtp-auth";

describe("parseAuthMechanisms", () => {
  it("reads AUTH from a multi-line EHLO reply", () => {
    const ehlo = ["250-smtp.example.com", "250-PIPELINING", "250-AUTH PLAIN LOGIN", "250 SIZE 1000"].join(
      "\n",
    );
    expect(parseAuthMechanisms(ehlo)).toEqual(["PLAIN", "LOGIN"]);
  });

  it("reads the legacy AUTH= form", () => {
    expect(parseAuthMechanisms("250-AUTH=PLAIN")).toEqual(["PLAIN"]);
  });

  it("is case-insensitive", () => {
    expect(parseAuthMechanisms("250-auth plain")).toEqual(["PLAIN"]);
  });

  it("returns an empty list when the server advertises no AUTH", () => {
    expect(parseAuthMechanisms("250-smtp.example.com\n250 SIZE 1000")).toEqual([]);
  });
});

describe("pickAuthMechanism", () => {
  it("prefers PLAIN", () => {
    expect(pickAuthMechanism(["LOGIN", "PLAIN"])).toBe("PLAIN");
  });

  it("falls back to LOGIN", () => {
    expect(pickAuthMechanism(["LOGIN"])).toBe("LOGIN");
  });

  it("returns null when neither is offered", () => {
    expect(pickAuthMechanism(["CRAM-MD5", "XOAUTH2"])).toBeNull();
  });
});
