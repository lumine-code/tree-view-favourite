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
});
