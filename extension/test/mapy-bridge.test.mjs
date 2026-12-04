// Tests for the page bridge: the planner route and the open saved path.
// Run with: node extension/test/mapy-bridge.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../content/mapy-bridge.js", import.meta.url), "utf8");

/**
 * Loads the bridge into a fresh fake page.
 *
 * @param {object} [mapy] Value for window.Mapy; left undefined when omitted.
 * @returns {{ctx: object, send: function}} The page global and a function that
 *   dispatches a "message" event and returns the messages posted in response.
 */
function load(mapy) {
  const handlers = [];
  let posted = [];
  const ctx = { location: { origin: "https://mapy.com" } };
  ctx.window = ctx;
  ctx.addEventListener = (type, fn) => {
    if (type === "message") handlers.push(fn);
  };
  ctx.postMessage = (data, origin) => posted.push({ data, origin });
  if (mapy) ctx.Mapy = mapy;
  vm.runInNewContext(source, ctx);
  // Inside the vm, `window` resolves to the context's global proxy, which is
  // not the same object as ctx; events from the page must carry that one.
  const pageWindow = vm.runInContext("window", ctx);

  /**
   * Dispatches one message to every registered handler.
   *
   * @param {object} data Message payload.
   * @param {object} [from] Event source; the page window by default.
   * @returns {Array<{data: object, origin: string}>} Posted messages, copied
   *   into this realm so deepStrictEqual accepts their prototypes.
   */
  function send(data, from = pageWindow) {
    posted = [];
    for (const fn of handlers) fn({ source: from, data });
    return JSON.parse(JSON.stringify(posted));
  }

  return { ctx, send };
}

/**
 * Builds a fake window.Mapy whose "path" component shows the given data.
 *
 * @param {object} data The component's _data.
 * @param {boolean} [active] What isActive() reports.
 * @returns {object} Fake window.Mapy.
 */
function mapyWith(data, active = true) {
  const component = { _data: data, isActive: () => active };
  return { getComponent: (name) => (name === "path" ? component : null) };
}

/**
 * Asks the bridge for the open item and checks the shape of the reply.
 *
 * @param {object} [mapy] Value for window.Mapy.
 * @returns {object|null} The item from the single "item" reply.
 */
function getItem(mapy) {
  const replies = load(mapy).send({ garsync: "getItem", id: 7 });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].origin, "https://mapy.com");
  assert.equal(replies[0].data.garsync, "item");
  assert.equal(replies[0].data.id, 7);
  return replies[0].data.item;
}

// Made-up saved path, as left behind by a GPX import.
const path = {
  id: "65f000000000000000000001",
  type: "path",
  title: "Imported track",
  data: { info: { totalLength: 12345, trackType: "nakole" } },
};

assert.deepStrictEqual(getItem(mapyWith(path)), {
  id: "65f000000000000000000001",
  title: "Imported track",
  km: 12345 / 1000,
  trackType: "nakole",
});
assert.equal(getItem(mapyWith({ ...path, usertitle: "My name" })).title, "My name");
assert.deepStrictEqual(getItem(mapyWith({ id: 42, type: "path" })), { id: "42", title: "", km: null, trackType: "" });

// Nothing to offer.
assert.equal(getItem(mapyWith({ ...path, type: "track" })), null);
assert.equal(getItem(mapyWith({ ...path, type: "measure" })), null);
assert.equal(getItem(mapyWith(path, false)), null);
assert.equal(getItem(mapyWith({ ...path, id: undefined })), null);
assert.equal(getItem(undefined), null);
assert.equal(
  getItem({
    getComponent: () => {
      throw new Error("boom");
    },
  }),
  null,
);

// Messages from another source are ignored.
const page = load(mapyWith(path));
assert.equal(page.send({ garsync: "getItem", id: 1 }, {}).length, 0);
assert.equal(page.send({ garsync: "getRoute", id: 1 }, {}).length, 0);

// Each request gets only its own kind of reply, and the planner route still works.
const planner = mapyWith(path);
planner.CML = {
  state: {
    route: {
      index: 0,
      params: { criterion: 132 },
      items: [
        { geometry: "9hDQdxXtwl", source: "coor", title: "Start" },
        { geometry: "9gxiLxXx-0", source: "coor", title: "End" },
      ],
      responseData: [{ totalLength: 2500 }],
    },
  },
};
const both = load(planner);
assert.deepStrictEqual(both.send({ garsync: "getItem", id: 2 }).map((m) => m.data.garsync), ["item"]);
const routeReplies = both.send({ garsync: "getRoute", id: 3 });
assert.deepStrictEqual(routeReplies.map((m) => m.data.garsync), ["route"]);
assert.equal(routeReplies[0].data.id, 3);
assert.equal(routeReplies[0].data.route.km, 2.5);
assert.equal(routeReplies[0].data.route.criterion, 132);
assert.deepStrictEqual(routeReplies[0].data.route.params.rg, ["9hDQdxXtwl", "9gxiLxXx-0"]);

console.log("mapy-bridge: all tests passed");
