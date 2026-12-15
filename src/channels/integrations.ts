import { CHANNEL_LABELS } from "./names";
import type { IntegrationRegistry } from "./types";
import { mockResult as barkMock, sendBark, validateConfig as validateBark } from "./bark";
import { mockResult as dingTalkMock, sendDingTalk, validateConfig as validateDingTalk } from "./dingtalk";
import { mockResult as discordMock, sendDiscord, validateConfig as validateDiscord } from "./discord";
import { mockResult as feishuMock, sendFeishu, validateConfig as validateFeishu } from "./feishu";
import { mockResult as matrixMock, sendMatrix, validateConfig as validateMatrix } from "./matrix";
import { mockResult as pushDeerMock, sendPushDeer, validateConfig as validatePushDeer } from "./pushdeer";
import { mockResult as serverChanMock, sendServerChan, validateConfig as validateServerChan } from "./serverchan";
import { mockResult as slackMock, sendSlack, validateConfig as validateSlack } from "./slack";
import { mockResult as webhookMock, sendWebhook, validateConfig as validateWebhook } from "./webhook";
import { mockResult as weWorkMock, sendWeWork, validateConfig as validateWeWork } from "./wework";

export const integrationRegistry: IntegrationRegistry = {
  slack: { label: CHANNEL_LABELS.slack, send: sendSlack, validateConfig: validateSlack, mockResult: slackMock },
  discord: {
    label: CHANNEL_LABELS.discord,
    send: sendDiscord,
    validateConfig: validateDiscord,
    mockResult: discordMock,
  },
  webhook: {
    label: CHANNEL_LABELS.webhook,
    send: sendWebhook,
    validateConfig: validateWebhook,
    mockResult: webhookMock,
  },
  pushdeer: {
    label: CHANNEL_LABELS.pushdeer,
    send: sendPushDeer,
    validateConfig: validatePushDeer,
    mockResult: pushDeerMock,
  },
  serverchan: {
    label: CHANNEL_LABELS.serverchan,
    send: sendServerChan,
    validateConfig: validateServerChan,
    mockResult: serverChanMock,
  },
  bark: { label: CHANNEL_LABELS.bark, send: sendBark, validateConfig: validateBark, mockResult: barkMock },
  feishu: { label: CHANNEL_LABELS.feishu, send: sendFeishu, validateConfig: validateFeishu, mockResult: feishuMock },
  dingtalk: {
    label: CHANNEL_LABELS.dingtalk,
    send: sendDingTalk,
    validateConfig: validateDingTalk,
    mockResult: dingTalkMock,
  },
  wework: { label: CHANNEL_LABELS.wework, send: sendWeWork, validateConfig: validateWeWork, mockResult: weWorkMock },
  matrix: { label: CHANNEL_LABELS.matrix, send: sendMatrix, validateConfig: validateMatrix, mockResult: matrixMock },
};
