import http from "k6/http";
import { check } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8000";
const LINK_COUNT = 20;

export const options = {
  vus: Number(__ENV.VUS || 30),
  duration: __ENV.DURATION || "20s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
  },
};

export function setup() {
  const codes = [];
  for (let i = 0; i < LINK_COUNT; i++) {
    const res = http.post(
      `${BASE_URL}/api/v1/links`,
      JSON.stringify({
        target_url: `https://docs.python.org/3/library/asyncio.html#bench-${i}`,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
    if (res.status !== 201) {
      throw new Error(`Setup failed creating link ${i}: status=${res.status} body=${res.body}`);
    }
    const code = res.json("code");
    codes.push(code);
    // Warm the cache once during setup.
    http.get(`${BASE_URL}/${code}`, { redirects: 0 });
  }
  return { codes };
}

export default function (data) {
  const code = data.codes[Math.floor(Math.random() * data.codes.length)];
  const res = http.get(`${BASE_URL}/${code}`, {
    redirects: 0,
    tags: { endpoint: "redirect" },
  });
  check(res, {
    "status is 302": (r) => r.status === 302,
    "has Location header": (r) => Boolean(r.headers.Location || r.headers.location),
  });
}
