// Run from the repo root: node --experimental-vm-modules --test frontend/tests/api.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Supply Vite's import.meta.env without changing the production module or adding dependencies.
const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const module = new vm.SourceTextModule(outputText, {
  context: vm.createContext({
    Error,
    URLSearchParams,
    fetch: (...args) => globalThis.fetch(...args),
  }),
  initializeImportMeta(meta) {
    meta.env = { PROD: true };
  },
});
await module.link(() => { throw new Error("Unexpected API module dependency"); });
await module.evaluate();
const api = module.namespace;

const endpoints = [
  ["getHealth", "/health", (signal) => api.getHealth(signal)],
  ["getPitchers", "/pitchers", (signal) => api.getPitchers(signal)],
  ["getTeamCoverage", "/teams", (signal) => api.getTeamCoverage(signal)],
  ["getTeamProfile", "/teams/TOR?season=2025", (signal) => api.getTeamProfile("TOR", "2025", signal)],
  ["getCacheMetadata", "/cache/metadata", (signal) => api.getCacheMetadata(signal)],
  ["getPitchFilterOptions", "/pitch-options", (signal) => api.getPitchFilterOptions(undefined, signal)],
  ["searchPitches", "/pitches", (signal) => api.searchPitches({}, signal)],
  ["getPitchSummary", "/pitches/summary", (signal) => api.getPitchSummary({}, signal)],
  ["downloadPitchCsv", "/pitches/export", (signal) => api.downloadPitchCsv({}, signal)],
  ["getProfilePitches", "/pitches/profile", (signal) => api.getProfilePitches({}, signal)],
  ["getProfileSummary", "/pitches/profile/summary", (signal) => api.getProfileSummary({}, signal)],
  ["getPitchDataQuality", "/pitches/data-quality", (signal) => api.getPitchDataQuality({}, signal)],
  ["getPitchHeatmap", "/pitches/heatmap?mode=all", (signal) => api.getPitchHeatmap({}, undefined, signal)],
  ["comparePitcher", "/compare/pitcher?heatmap_mode=all&include_heatmaps=false", (signal) => api.comparePitcher({}, undefined, undefined, signal)],
  ["getQueryCapabilities", "/query/capabilities", (signal) => api.getQueryCapabilities(signal)],
  ["parseNaturalLanguageQuery", "/query", (signal) => api.parseNaturalLanguageQuery("show pitches", signal)],
];

for (const [name, path, call] of endpoints) {
  test(`${name}: preserves successful responses, URL, and signal`, async (t) => {
    const controller = new AbortController();
    const payload = { status: "ok", count: 0, total_count: 0, results: [] };
    const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.equal(url, path);
      assert.equal(options.signal, controller.signal);
      return name === "downloadPitchCsv"
        ? new Response("pitcher,velocity\n1,95\n", { headers: { "Content-Type": "text/csv" } })
        : Response.json(payload);
    });
    const result = await call(controller.signal);
    if (name === "downloadPitchCsv") {
      assert.ok(result instanceof Blob);
      assert.equal(await result.text(), "pitcher,velocity\n1,95\n");
    } else {
      assert.deepEqual(result, payload);
    }
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test(`${name}: network failures have friendly errors and are not retried`, async (t) => {
    const fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed: private-host.internal secret");
    });
    await assert.rejects(call(), (error) => {
      assert.match(error.message, /could not connect to Relay/);
      assert.doesNotMatch(error.message, /private-host|secret|fetch failed/);
      return true;
    });
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test(`${name}: internal backend details are not exposed`, async (t) => {
    t.mock.method(globalThis, "fetch", async () => Response.json({
      detail: "SQL error SELECT secret FROM /private/cache.parquet",
    }, { status: 500 }));
    await assert.rejects(call(), (error) => {
      assert.match(error.message, /temporarily unavailable/);
      assert.doesNotMatch(error.message, /SQL|SELECT|secret|private/);
      return true;
    });
  });

  test(`${name}: an already cancelled call never fetches`, async (t) => {
    const controller = new AbortController();
    const reason = new Error("superseded request");
    controller.abort(reason);
    const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("must not fetch"));
    await assert.rejects(call(controller.signal), (error) => error === reason);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  test(`${name}: cancellation during fetch is preserved`, async (t) => {
    const controller = new AbortController();
    t.mock.method(globalThis, "fetch", async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const pending = call(controller.signal);
    controller.abort();
    await assert.rejects(pending, (error) => error === controller.signal.reason);
  });
}

test("all public runtime exports remain available", () => {
  assert.deepEqual(Object.keys(api).sort(), ["API_URL", ...endpoints.map(([name]) => name)].sort());
  assert.equal(api.API_URL, "");
});

test("invalid successful JSON is rejected safely by every JSON endpoint", async (t) => {
  for (const [name, , call] of endpoints.filter(([name]) => name !== "downloadPitchCsv")) {
    await t.test(name, async (t) => {
      for (const body of ["<html>proxy failure</html>", "", "null", "[]", '"private-path"', "true", "42"]) {
        t.mock.method(globalThis, "fetch", async () => new Response(body));
        await assert.rejects(call(), /returned an unreadable response/);
        t.mock.restoreAll();
      }
    });
  }
});

test("malformed and unknown error bodies use safe status-based fallbacks", async (t) => {
  for (const status of [400, 401, 403, 404, 408, 422, 425, 429, 500, 503]) {
    for (const body of ["", "<html>secret</html>", "null", "[]", '{"detail":null}', '{"detail":[{"msg":"secret"}]}', '{"detail":"secret internal error"}', '{"detail":"toString"}']) {
      t.mock.method(globalThis, "fetch", async () => new Response(body, { status }));
      await assert.rejects(api.searchPitches({}), (error) => {
        assert.match(error.message, /^Pitch search /);
        assert.doesNotMatch(error.message, /secret|TypeError|SyntaxError|toString/);
        if ([408, 425, 429].includes(status)) assert.match(error.message, /taking longer/);
        if (status >= 500) assert.match(error.message, /temporarily unavailable/);
        return true;
      });
      t.mock.restoreAll();
    }
  }
});

test("known missing-data and validation details are mapped to safe messages", async (t) => {
  for (const [status, detail, expected] of [
    [404, "Statcast parquet file not found: C:\\private\\cache.parquet", "The Statcast cache is unavailable. Try again once the dataset is available."],
    [422, "min_velocity must be less than or equal to max_velocity", "Minimum velocity must not exceed maximum velocity."],
    [422, "a_start must be before or equal to a_end", "Period A must start on or before its end date."],
    [422, "b_start must be before or equal to b_end", "Period B must start on or before its end date."],
    [422, "pitcher_id or pitcher_name is required", "Select a pitcher first."],
    [422, "pitcher_id or pitcher_name is required for profile pitches", "Select a pitcher first."],
    [422, "pitcher_id or pitcher_name is required for profile summary", "Select a pitcher first."],
    [422, "season is required for profile pitches", "Select a season first."],
    [422, "season is required for profile summary", "Select a season first."],
  ]) {
    t.mock.method(globalThis, "fetch", async () => Response.json({ detail }, { status }));
    await assert.rejects(api.searchPitches({}), { message: expected });
    t.mock.restoreAll();
  }
});

test("JSON and CSV body read failures are friendly and preserve aborts", async (t) => {
  for (const [method, call] of [
    ["json", (signal) => api.searchPitches({}, signal)],
    ["blob", (signal) => api.downloadPitchCsv({}, signal)],
  ]) {
    t.mock.method(globalThis, "fetch", async () => ({
      ok: true,
      [method]: async () => { throw new Error("private stream failure"); },
    }));
    await assert.rejects(call(), /returned an unreadable response/);
    t.mock.restoreAll();

    const abort = new DOMException("Request cancelled", "AbortError");
    t.mock.method(globalThis, "fetch", async () => ({
      ok: true,
      [method]: async () => { throw abort; },
    }));
    await assert.rejects(call(), (error) => error === abort);
    t.mock.restoreAll();

    const controller = new AbortController();
    t.mock.method(globalThis, "fetch", async () => ({
      ok: true,
      [method]: async () => {
        controller.abort();
        return method === "json" ? { results: [] } : new Blob(["csv"]);
      },
    }));
    await assert.rejects(call(controller.signal), (error) => error === controller.signal.reason);
    t.mock.restoreAll();
  }
});

test("cancellation while reading an HTTP error body is not swallowed", async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async () => ({
    ok: false,
    status: 422,
    json: async () => {
      controller.abort();
      throw controller.signal.reason;
    },
  }));
  await assert.rejects(api.searchPitches({}, controller.signal), (error) => error === controller.signal.reason);
});

test("overlapping requests keep their own results when completed out of order", async (t) => {
  const pending = [];
  t.mock.method(globalThis, "fetch", () => new Promise((resolve) => pending.push(resolve)));
  const first = api.searchPitches({ pitcher_id: "1" });
  const second = api.searchPitches({ pitcher_id: "2" });
  pending[1](Response.json({ results: [{ pitcher: 2 }] }));
  assert.deepEqual(await second, { results: [{ pitcher: 2 }] });
  pending[0](Response.json({ results: [{ pitcher: 1 }] }));
  assert.deepEqual(await first, { results: [{ pitcher: 1 }] });
});

test("cancelling one request does not affect another and late responses stay cancelled", async (t) => {
  const pending = [];
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", () => new Promise((resolve) => pending.push(resolve)));
  const first = api.searchPitches({ pitcher_id: "1" }, controller.signal);
  const second = api.searchPitches({ pitcher_id: "2" });
  controller.abort();
  pending[0](Response.json({ results: [{ pitcher: 1 }] }));
  pending[1](Response.json({ results: [{ pitcher: 2 }] }));
  await assert.rejects(first, (error) => error === controller.signal.reason);
  assert.deepEqual(await second, { results: [{ pitcher: 2 }] });
});

test("existing filter inclusion rules and URL encoding are unchanged", async (t) => {
  const filters = {
    pitcher_name: "  Smith & Jones  ",
    season: "2025",
    pitch_type: ["FF", "", "SL"],
    single_game: "2025-06-01",
    count: "3-2",
    balls: "3",
    strikes: "2",
    min_velocity: "90",
    max_velocity: "100",
    result_order: "oldest",
    limit: "100",
  };
  for (const [name, excluded] of [
    ["getPitchFilterOptions", ["single_game", "count", "min_velocity", "max_velocity", "result_order", "limit"]],
    ["searchPitches", ["single_game", "count"]],
    ["getPitchSummary", ["single_game", "count", "result_order", "limit"]],
    ["downloadPitchCsv", ["single_game", "count", "limit"]],
    ["getProfilePitches", ["single_game", "count", "limit"]],
    ["getProfileSummary", ["single_game", "count", "limit"]],
    ["getPitchDataQuality", ["single_game", "count", "result_order", "limit"]],
    ["getPitchHeatmap", ["single_game", "count", "result_order", "limit"]],
  ]) {
    t.mock.method(globalThis, "fetch", async (url) => {
      const params = new URL(url, "https://relay.test").searchParams;
      for (const [key, value] of Object.entries(filters)) {
        assert.equal(params.get(key), excluded.includes(key) ? null : Array.isArray(value) ? "FF,SL" : value.trim(), `${name}: ${key}`);
      }
      return name === "downloadPitchCsv" ? new Response("csv") : Response.json({ results: [] });
    });
    await api[name](filters);
    t.mock.restoreAll();
  }
});

test("comparison flags and natural language POST payload are unchanged", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const params = new URL(url, "https://relay.test").searchParams;
    assert.equal(params.get("pitcher_name"), "Smith & Jones");
    assert.equal(params.get("a_start"), "2025-01-01");
    assert.equal(params.get("a_game"), null);
    assert.equal(params.get("b_game"), null);
    assert.equal(params.get("heatmap_mode"), "whiffs");
    assert.equal(params.get("include_heatmaps"), "true");
    return Response.json({ pitcher_id: 1 });
  });
  await api.comparePitcher({ pitcher_name: " Smith & Jones ", a_game: "2025-01-01", b_game: "2025-01-02", a_start: "2025-01-01" }, "whiffs", true);
  t.mock.restoreAll();

  const query = 'show "fastballs" & sliders';
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/query");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(options.body), { query });
    return Response.json({ skill: "search_pitches", args: {}, warnings: [] });
  });
  assert.equal((await api.parseNaturalLanguageQuery(query)).skill, "search_pitches");
});

test("only explicit boolean consent adds allow_cloud to a question", async (t) => {
  const query = "show fastballs";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({ skill: "search_pitches", args: {}, warnings: [] });
  });
  for (const consent of [true, false, "true", undefined]) {
    await api.parseNaturalLanguageQuery(query, undefined, consent);
  }
  assert.deepEqual(requests, [{ query, allow_cloud: true }, { query }, { query }, { query }]);
});
