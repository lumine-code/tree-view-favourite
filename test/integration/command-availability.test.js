const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { CompositeDisposable, Emitter } = require("lumine");
describe("Favourite selection availability", () => {
  let main, target, leases, events, snapshot;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("tree-view-favourite")).mainModule;
    target = document.createElement("div");
    target.className = "tree-view";
    lumine.workspace.getElement().appendChild(target);
    leases = new CompositeDisposable();
    events = new Emitter();
    snapshot = { count: 0, paths: [] };
    leases.add(
      main.consumeTreeViewSelection({
        getSelectionSnapshot: () => snapshot,
        onDidChangeSelection: (callback) => events.on("change", callback),
        selectedPaths() {
          throw Error("query materialized selection");
        },
      }),
    );
  });
  afterEach(() => {
    main.store.has.mock?.restore();
    leases.dispose();
    events.dispose();
    target.remove();
  });
  it("uses the surviving provider's cached availability before delivery cleanup", (t) => {
    const hub = new lumine.packages.serviceHub.constructor();
    const pinned = "/selected/pinned";
    main.store.addEntry("Favourite", pinned);
    const first = {
      getSelectionSnapshot: () => ({ count: 1, paths: [pinned] }),
      selectedPaths: () => [pinned],
    };
    const last = { getSelectionSnapshot: () => ({ count: 0, paths: [] }), selectedPaths: () => [] };
    let observed;
    try {
      hub.consume("tree-view.selection", "^1", (service) => ({
        dispose() {
          if (service !== last) return;
          observed = {
            available: lumine.commands.canDispatch(target, "tree-view-favourite:remove"),
            paths: main.selectedPaths(),
          };
        },
      }));
      hub.consume("tree-view.selection", "^1", main.consumeTreeViewSelection.bind(main));
      hub.provide("tree-view.selection", "1.0.0", first);
      const current = hub.provide("tree-view.selection", "1.0.0", last);
      assert.equal(lumine.commands.canDispatch(target, "tree-view-favourite:remove"), false);
      const membership = t.mock.method(main.store, "has");
      current.dispose();
      assert.deepEqual(observed, { available: true, paths: [pinned] });
      assert.equal(membership.mock.callCount(), 0);
    } finally {
      hub.clear();
    }
  });

  it("releases the listener if command invalidation rejects a delivery", (t) => {
    const previous = main.treeView;
    const release = t.mock.fn();
    const failure = new Error("Cannot refresh commands");
    const refresh = t.mock.method(lumine.commands, "invalidateAvailability", () => {
      throw failure;
    });
    try {
      assert.throws(
        () =>
          main.consumeTreeViewSelection({
            onDidChangeSelection: () => ({ dispose: release }),
            getSelectionSnapshot: () => ({ count: 1, paths: ["/rejected"] }),
          }),
        (error) => error === failure,
      );
    } finally {
      refresh.mock.restore();
    }
    assert.equal(main.treeView, previous);
    assert.equal(release.mock.callCount(), 1);
  });

  it("caches selected favourite membership outside predicate queries", (t) => {
    const has = (id) => lumine.commands.canDispatch(target, "tree-view-favourite:" + id);
    assert.equal(has("add"), false);
    snapshot = { count: 1, paths: ["/selected/item"] };
    events.emit("change");
    assert.equal(has("add"), true);
    assert.equal(has("remove"), false);
    main.store.addEntry("Favourite", "/selected/item");
    main.refreshSelectionAvailability();
    const membership = t.mock.method(main.store, "has", () => {
      throw new Error("query scanned favourites");
    });
    assert.equal(has("remove"), true);
    assert.equal(membership.mock.callCount(), 0);
  });

  it("only refreshes command availability when a selection changes a predicate", (t) => {
    main.store.addEntry("Work", "/selected/favourite");
    const invalidate = t.mock.method(lumine.commands, "invalidateAvailability");
    snapshot = { count: 1, paths: ["/selected/first"] };
    events.emit("change");
    snapshot = { count: 2, paths: ["/selected/first", "/selected/second"] };
    events.emit("change");
    assert.equal(invalidate.mock.callCount(), 1);
    snapshot = { count: 1, paths: ["/selected/favourite"] };
    events.emit("change");
    assert.equal(invalidate.mock.callCount(), 2);
    assert.equal(lumine.commands.canDispatch(target, "tree-view-favourite:remove"), true);
  });
});
