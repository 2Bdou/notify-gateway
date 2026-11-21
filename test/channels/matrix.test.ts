import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMatrixMessage, getMatrixRoomHistory, sendMatrix, validateConfig } from "../../src/channels/matrix";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody } from "../helpers/http";

const config = {
  homeserver: "https://matrix.example.org",
  accessToken: "token",
  roomId: "!room:example.org",
  maxAttempts: "1",
};

afterEach(() => vi.unstubAllGlobals());

describe("Matrix channel", () => {
  it("validates room configuration and refuses plaintext E2EE substitution", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    expect(validateConfig({ ...config, encryption: "megolm" }).ok).toBe(false);
    expect((await sendMatrix({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends HTML-escaped room messages with transaction ids", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ event_id: "$event" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendMatrix(config, true, notifyFixture({ content: "<script>alert(1)</script>" }));
    expect(result).toEqual({ status: "sent", messageId: "$event" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/send/m.room.message/");
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body.formatted_body).not.toContain("<script>");
    expect(buildMatrixMessage(notifyFixture()).msgtype).toBe("m.text");
  });

  it("reads room history and reports send failures", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ chunk: [{ event_id: "$1" }, null] }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getMatrixRoomHistory(config, 5)).toEqual([{ event_id: "$1" }]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("limit=5");

    fetchMock.mockResolvedValueOnce(jsonResponse({ errcode: "M_FORBIDDEN" }, 403));
    expect((await sendMatrix(config, true, notifyFixture())).status).toBe("failed");
  });
});
