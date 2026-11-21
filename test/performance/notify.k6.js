import http from "k6/http";
import { check } from "k6";
import { Rate, Trend } from "k6/metrics";

export const options = {
  scenarios: {
    constant_notify_load: {
      executor: "constant-arrival-rate",
      rate: 1000,
      timeUnit: "1s",
      duration: "5m",
      preAllocatedVUs: 200,
      maxVUs: 2000,
    },
  },
  thresholds: {
    http_req_duration: ["p(99)<200"],
    notify_failures: ["rate==0"],
    checks: ["rate==1"],
  },
  discardResponseBodies: true,
};

const failures = new Rate("notify_failures");
const latency = new Trend("notify_latency_ms", true);

export default function () {
  const payload = JSON.stringify({
    source: "k6",
    title: `load-${__VU}-${__ITER}`,
    content: "performance test",
    level: "success",
    channel: ["email"],
    data: { total: 1, success: 1, failed: 0, details: [] },
  });
  const response = http.post(`${__ENV.NOTIFY_URL}/api/notify`, payload, {
    headers: { Authorization: `Bearer ${__ENV.NOTIFY_TOKEN}`, "Content-Type": "application/json" },
    timeout: "10s",
  });
  latency.add(response.timings.duration);
  const ok = check(response, {
    "status is 200 or 202": (value) => value.status === 200 || value.status === 202,
    "response has no server error": (value) => value.status < 500,
  });
  failures.add(!ok);
}
