import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { executeWithRetry, writeDeadLetter } from "../../src/scheduler/retry.ts";

const deadLetters = [];
const env = {
  DB: {
    prepare() {
      return {
        bind(...binds) {
          return {
            async run() {
              deadLetters.push(binds);
              return { meta: { last_row_id: deadLetters.length, changes: 1 } };
            },
          };
        },
      };
    },
  },
};

let recovered = 0;
let exhausted = 0;
for (let iteration = 0; iteration < 50; iteration += 1) {
  const fault = randomInt(0, 3);
  let calls = 0;
  const outcome = await executeWithRetry(
    async () => {
      calls += 1;
      if (fault === 0) throw new Error("KV unavailable");
      if (fault === 1) throw new Error("D1 unavailable");
      if (fault === 2) throw new Error("network reset");
      return "ok";
    },
    { policy: { maxAttempts: 2, baseMs: 1, maxDelayMs: 2 }, sleep: async () => undefined },
  );
  if (outcome.result) {
    recovered += 1;
    assert.equal(calls, 1);
  } else {
    exhausted += 1;
    assert.equal(calls, 2);
    await writeDeadLetter(env, {
      taskId: iteration + 1,
      projectId: "chaos-project",
      channel: "chaos",
      payload: { iteration },
      attempt: outcome.attempts,
      reason: String(outcome.error),
    });
  }
}
assert.equal(recovered + exhausted, 50);
assert.equal(deadLetters.length, exhausted);
console.log(JSON.stringify({ iterations: 50, recovered, exhausted, deadLetters: deadLetters.length }));
