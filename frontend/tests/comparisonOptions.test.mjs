import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/useComparisonOptions.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});

function setup() {
  const requests = [];
  const api = {
    getPitchFilterOptions(filters, signal) {
      return new Promise((resolve, reject) => {
        requests.push({ filters: { ...filters }, signal, resolve, reject });
      });
    },
  };
  // Capture one selector's state and run its effect/cleanup explicitly.
  let loaded, effect;
  const react = {
    useState: () => [loaded, next => { loaded = next; }],
    useEffect: start => { effect = start; },
  };
  const exports = {};
  const modules = { "./api": api, react };
  vm.runInNewContext(outputText, { AbortController, exports, require: name => modules[name] });
  const load = exports.createComparisonOptionsLoader();
  const empty = { game_dates: [] };
  function selector(id, loader = load) {
    const options = exports.useComparisonOptions(id, empty, loader);
    return { options, mount: effect };
  }
  return { requests, load, selector, empty, refresh: exports.createComparisonOptionsLoader };
}

test("preset and selector share unfiltered dates even if the selector leaves", async () => {
  const { load, selector, requests, empty } = setup();
  const preset = load("12");
  const leave = selector(12).mount();
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].filters, { pitcher_id: "12", pitcher_name: "" });
  leave();
  assert.equal(requests[0].signal.aborted, false);
  const dates = { game_dates: [{ game_date: "2025-04-01" }] };
  requests[0].resolve(dates);
  assert.equal(await preset, dates);
  await setImmediate();
  assert.equal(selector(12).options, empty);
  assert.equal(await load(12), dates);
  assert.equal(requests.length, 1);
});

test("canceling a preset leaves the selector subscribed; refresh hides old options", async () => {
  const { load, selector, requests, empty, refresh } = setup();
  const leave = selector(12).mount();
  const controller = new AbortController();
  const preset = load(12, controller.signal);
  controller.abort();
  await assert.rejects(preset, error => error === controller.signal.reason);
  assert.equal(requests[0].signal.aborted, false);
  const old = { seasons: [2025] };
  requests[0].resolve(old);
  await setImmediate();
  assert.equal(selector(12).options, old);
  leave();

  const refreshed = refresh();
  const next = selector(12, refreshed);
  assert.equal(next.options, empty);
  const cleanup = next.mount();
  assert.equal(requests.length, 2);
  const current = { seasons: [2026] };
  requests[1].resolve(current);
  await setImmediate();
  assert.equal(selector(12, refreshed).options, current);
  cleanup();
});

test("only the last cancellation aborts the fetch; late rejection cannot evict a retry", async () => {
  const { load, requests } = setup();
  const first = new AbortController();
  const second = new AbortController();
  const a = load(12, first.signal);
  const b = load(12, second.signal);
  first.abort();
  assert.equal(requests[0].signal.aborted, false);
  second.abort();
  assert.equal(requests[0].signal.aborted, true);
  await Promise.all([a, b, load(12, first.signal)].map(p => assert.rejects(p, { name: "AbortError" })));
  assert.equal(requests.length, 1);

  const retry = load(12);
  requests[0].reject(requests[0].signal.reason);
  await setImmediate();
  const joined = load(12);
  assert.equal(requests.length, 2);
  requests[1].resolve({ seasons: [2025] });
  assert.equal(await retry, await joined);
});

test("eviction leaves active requests intact and late results cannot populate a refreshed dataset", async () => {
  const { load, requests, refresh } = setup();
  const pending = [load(12), load(34), load(56)];
  assert.equal(requests[0].signal.aborted, false);
  const refreshed = refresh();
  const current = refreshed(12);
  assert.equal(requests.length, 4);
  const latest = { seasons: [2026] };
  requests[3].resolve(latest);
  assert.equal(await current, latest);
  for (const request of requests.slice(0, 3)) request.resolve({ seasons: [2025] });
  await Promise.all(pending);
  assert.equal(await refreshed(12), latest);
  assert.equal(requests.length, 4);
});

test("failed options can be retried and reuse is limited to the two most recent pitchers", async () => {
  const { load, requests } = setup();
  const failed = load(12);
  requests[0].reject(new Error("unavailable"));
  await assert.rejects(failed, /unavailable/);
  const first = load(12);
  const second = load(34);
  requests[1].resolve({ seasons: [2025] });
  requests[2].resolve({ seasons: [2024] });
  assert.notEqual(await first, await second);
  assert.equal(await load("12"), await first);
  const third = load(56);
  requests[3].resolve({});
  await third;
  assert.equal(await load(12), await first);
  const evicted = load(34);
  assert.deepEqual(requests.map(r => r.filters.pitcher_id), ["12", "12", "34", "56", "34"]);
  requests[4].resolve({});
  await evicted;
});
