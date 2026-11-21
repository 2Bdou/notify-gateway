import { connect } from "cloudflare:sockets";
import type { SmtpConfig } from "../settings";
import type { ChannelResult, NotifyPayload } from "../types";
import { withRetry } from "../rate-limit";
import { emailHtml, emailSubject, emailText } from "./format";
import { parseAuthMechanisms, pickAuthMechanism } from "./smtp-auth";
import type { ConfigValidation } from "./types";

export function mockResult(): ChannelResult {
  return {
    status: "sent",
    messageId: `mock_email_${crypto.randomUUID()}`,
    mock: true,
  };
}

export function validateConfig(smtp: SmtpConfig): ConfigValidation {
  const errors: string[] = [];
  if (!smtp.host) errors.push("SMTP Host 必填");
  if (!smtp.user) errors.push("SMTP 用户名必填");
  if (!smtp.password) errors.push("SMTP 密码必填");
  if (!["465", "587", "2525"].includes(smtp.port)) errors.push("SMTP 端口只支持 465 / 587 / 2525");
  return { ok: errors.length === 0, errors };
}

export async function sendEmail(smtp: SmtpConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();

  const mail = {
    from: smtp.from || smtp.user,
    to: smtp.to || smtp.user,
    subject: emailSubject(payload),
    text: payload.rendered?.format === "text" ? payload.rendered.content : emailText(payload),
    html: payload.rendered?.format === "html" ? payload.rendered.content : emailHtml(payload),
  };

  return withRetry(
    async () => {
      const messageId = await withTimeout(smtpSend(smtp, mail), 8000, "SMTP timeout");
      return { status: "sent" as const, messageId };
    },
    2,
    200,
  ).catch((err: unknown) => ({
    status: "failed" as const,
    error: err instanceof Error ? err.message : String(err),
  }));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

async function smtpSend(smtp: SmtpConfig, mail: Mail): Promise<string> {
  const host = smtp.host;
  const port = Number(smtp.port || "587");
  const secure = port === 465;
  const socket = connect(
    { hostname: host, port },
    { secureTransport: secure ? "on" : "starttls", allowHalfOpen: false },
  );

  let reader = socket.readable.getReader();
  let writer = socket.writable.getWriter();
  const decoder = new TextDecoder();
  let buffer = "";

  const readLine = async (): Promise<string> => {
    while (true) {
      const idx = buffer.indexOf("\n");
      if (idx >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, "");
        buffer = buffer.slice(idx + 1);
        return line;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("SMTP connection closed");
      buffer += decoder.decode(value, { stream: true });
    }
  };

  const readCode = async (): Promise<{ code: number; text: string }> => {
    const lines: string[] = [];
    while (true) {
      const line = await readLine();
      lines.push(line);
      const code = Number(line.slice(0, 3));
      if (!Number.isFinite(code)) throw new Error(`Bad SMTP line: ${line}`);
      if (line[3] === " ") return { code, text: lines.join("\n") };
    }
  };

  const expect = async (ok: number[]) => {
    const res = await readCode();
    if (!ok.includes(res.code)) throw new Error(`SMTP ${res.text}`);
    return res;
  };

  const send = async (line: string) => {
    await writer.write(new TextEncoder().encode(line + "\r\n"));
  };

  try {
    await expect([220]);
    await send(`EHLO notify-gateway`);
    let ehlo = await expect([250]);

    if (!secure) {
      await send("STARTTLS");
      await expect([220]);
      try {
        reader.releaseLock();
      } catch {
        /* the pre-TLS reader is closed by startTls() */
      }
      const tls = socket.startTls();
      writer = tls.writable.getWriter();
      reader = tls.readable.getReader();
      await send(`EHLO notify-gateway`);
      ehlo = await expect([250]);
    }

    const mechanisms = parseAuthMechanisms(ehlo.text);
    const mechanism = pickAuthMechanism(mechanisms);
    if (!mechanism) {
      throw new Error(`SMTP 服务器不支持 AUTH PLAIN/LOGIN（服务器广播：${mechanisms.join(", ") || "无 AUTH"}）`);
    }

    if (mechanism === "PLAIN") {
      const token = b64(`\0${smtp.user}\0${smtp.password}`);
      await send(`AUTH PLAIN ${token}`);
      const res = await readCode();
      if (res.code === 334) {
        await send(token);
        await expect([235]);
      } else if (res.code !== 235) {
        throw new Error(`SMTP ${res.text}`);
      }
    } else {
      await send("AUTH LOGIN");
      await expect([334]);
      await send(b64(smtp.user));
      await expect([334]);
      await send(b64(smtp.password));
      await expect([235]);
    }

    await send(`MAIL FROM:<${extractAddr(mail.from)}>`);
    await expect([250]);
    await send(`RCPT TO:<${extractAddr(mail.to)}>`);
    await expect([250, 251]);
    await send("DATA");
    await expect([354]);

    const messageId = `<${crypto.randomUUID()}@notify-gateway>`;
    const body = buildMime(mail, messageId);
    await writer.write(new TextEncoder().encode(body.replace(/\n/g, "\r\n") + "\r\n.\r\n"));
    await expect([250]);
    await send("QUIT");
    return messageId;
  } finally {
    try {
      writer.releaseLock();
      reader.releaseLock();
      socket.close();
    } catch {
      /* ignore */
    }
  }
}

function b64(value: string): string {
  // SASL strings are UTF-8; btoa() alone throws on anything outside Latin-1.
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function extractAddr(value: string): string {
  const m = value.match(/<([^>]+)>/);
  return m ? m[1] : value;
}

function buildMime(mail: Mail, messageId: string): string {
  const boundary = `ng_${crypto.randomUUID().replace(/-/g, "")}`;
  return [
    `From: ${mail.from}`,
    `To: ${mail.to}`,
    `Subject: ${encodeSubject(mail.subject)}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    mail.text,
    `--${boundary}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    mail.html,
    `--${boundary}--`,
    "",
  ].join("\n");
}

function encodeSubject(subject: string): string {
  if (/^[\x20-\x7e]*$/.test(subject)) return subject;
  return `=?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`;
}
