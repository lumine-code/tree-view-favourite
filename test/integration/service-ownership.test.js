const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

describe("favourite tree service ownership", () => {
  let directory, file, treePackage, tree, main, providers;

  function provide(name, payload) {
    const provider = lumine.packages.serviceHub.provide(name, "1.0.0", payload);
    providers.push(provider);
    return provider;
  }

  function section() {
    return tree.specialRoots.find((candidate) => candidate.config.name === "Ownership");
  }

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "favourite-owner-")));
    file = path.join(directory, "pinned.txt");
    fs.writeFileSync(file, "pin");
    lumine.project.setPaths([directory]);
    treePackage = await lumine.packages.activatePackage("tree-view");
    main = (await lumine.packages.activatePackage("tree-view-favourite")).mainModule;
    tree = treePackage.mainModule.getTreeViewInstance();
    main.store.groups = Object.create(null);
    main.store.addEntry("Ownership", file);
    main.syncRoots();
    providers = [];
  });

  afterEach(async () => {
    for (const provider of providers) provider.dispose();
    if (lumine.packages.isPackageActive("tree-view-favourite")) {
      await lumine.packages.deactivatePackage("tree-view-favourite");
    }
    lumine.project.setPaths([]);
    tree.updateRoots();
    await lumine.fileWatchClient.settlePendingTeardown();
    const relative = path.relative(fs.realpathSync.native(os.tmpdir()), directory);
    if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
      throw new Error("Unsafe favourite fixture cleanup");
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("keeps the rendered section until the final shared roots edge is withdrawn", () => {
    const api = treePackage.mainModule.provideTreeViewRoots();
    const first = provide("tree-view.roots", api);
    const second = provide("tree-view.roots", api);
    const rendered = section();
    first.dispose();
    assert.equal(main.rootsApi, api);
    assert.equal(section(), rendered);
    assert.equal(section()?.entries[0].getPath(), file);
    second.dispose();
    // The package-provided roots service is still connected and becomes current again.
    assert.equal(section()?.entries[0].getPath(), file);
  });

  it("keeps a shared selection service usable after the first edge is withdrawn", () => {
    const api = treePackage.mainModule.provideTreeViewSelection();
    const first = provide("tree-view.selection", api);
    provide("tree-view.selection", api);
    tree.selectEntry(section().entries[0]);
    first.dispose();
    assert.equal(main.treeView, api);
    assert.deepEqual(main.selectedPaths(), [file]);
  });

  it("shares one selection listener across overlapping registrations and releases it once", (t) => {
    const release = t.mock.fn();
    const service = {
      getSelectionSnapshot: () => ({ count: 1, paths: [file] }),
      onDidChangeSelection: t.mock.fn(() => ({ dispose: release })),
      selectedPaths: () => [file],
    };
    const first = provide("tree-view.selection", service);
    const middle = provide("tree-view.selection", { selectedPaths: () => [] });
    const newest = provide("tree-view.selection", service);
    assert.equal(service.onDidChangeSelection.mock.callCount(), 1);
    first.dispose();
    assert.equal(release.mock.callCount(), 0);
    assert.deepEqual(main.selectedPaths(), [file]);
    newest.dispose();
    newest.dispose();
    assert.equal(release.mock.callCount(), 1);
    assert.deepEqual(main.selectedPaths(), []);
    middle.dispose();
  });

  it("rejects a late tree selection callback without retaining its listener", async (t) => {
    const retained = main.consumeTreeViewSelection.bind(main);
    const old = retained({ selectedPaths: () => [] });
    await lumine.packages.deactivatePackage("tree-view-favourite");
    main = (await lumine.packages.activatePackage("tree-view-favourite")).mainModule;
    const active = main.treeView;
    const observe = t.mock.fn();
    const late = retained({ onDidChangeSelection: observe });
    old.dispose();
    late.dispose();
    assert.equal(observe.mock.callCount(), 0);
    assert.equal(main.treeView, active);
  });

  it("releases the remaining listeners and the store if a selection listener fails to detach", (t) => {
    const failure = new Error("Cannot disconnect the selection");
    const detach = t.mock.fn();
    const close = t.mock.method(main.store, "destroy");
    const broken = main.consumeTreeViewSelection({
      onDidChangeSelection: () => ({
        dispose() {
          throw failure;
        },
      }),
    });
    const healthy = main.consumeTreeViewSelection({
      onDidChangeSelection: () => ({ dispose: detach }),
    });
    assert.throws(
      () => main.deactivate(),
      (error) => error === failure,
    );
    assert.equal(detach.mock.callCount(), 1);
    assert.equal(close.mock.callCount(), 1);
    broken.dispose();
    healthy.dispose();
    assert.equal(detach.mock.callCount(), 1);
  });

  it("leaves the newer roots payload in place when an older distinct edge retires", () => {
    const older = treePackage.mainModule.provideTreeViewRoots();
    const newer = treePackage.mainModule.provideTreeViewRoots();
    const first = provide("tree-view.roots", older);
    const second = provide("tree-view.roots", newer);
    first.dispose();
    assert.equal(main.rootsApi, newer);
    assert.equal(section()?.entries[0].getPath(), file);
    second.dispose();
    assert.equal(section()?.entries[0].getPath(), file);
    assert.equal(
      tree.specialRoots.filter((candidate) => candidate.config.name === "Ownership").length,
      1,
    );
  });

  it("restores an older live roots and selection provider when the newest retires", () => {
    const olderRoots = treePackage.mainModule.provideTreeViewRoots();
    const newerRoots = treePackage.mainModule.provideTreeViewRoots();
    provide("tree-view.roots", olderRoots);
    const newest = provide("tree-view.roots", newerRoots);
    newest.dispose();
    assert.equal(main.rootsApi, olderRoots);
    assert.equal(section()?.entries[0].getPath(), file);
    const olderSelection = treePackage.mainModule.provideTreeViewSelection();
    const newerSelection = treePackage.mainModule.provideTreeViewSelection();
    provide("tree-view.selection", olderSelection);
    const latest = provide("tree-view.selection", newerSelection);
    latest.dispose();
    assert.equal(main.treeView, olderSelection);
  });

  it("rejects a retained roots consumer from a retired package generation", async () => {
    const retired = main.consumeTreeViewRoots.bind(main);
    await lumine.packages.deactivatePackage("tree-view-favourite");
    main = (await lumine.packages.activatePackage("tree-view-favourite")).mainModule;
    main.store.groups = Object.create(null);
    main.store.addEntry("Ownership", file);
    main.syncRoots();
    const rendered = section();
    const lease = retired(treePackage.mainModule.provideTreeViewRoots());
    assert.equal(
      tree.specialRoots.filter((candidate) => candidate.config.name === "Ownership").length,
      1,
    );
    lease.dispose();
    assert.equal(section(), rendered);
  });

  it("restores the most recent surviving roots edge in A-B-A consumption order", () => {
    const a = treePackage.mainModule.provideTreeViewRoots();
    const b = treePackage.mainModule.provideTreeViewRoots();
    provide("tree-view.roots", a);
    const middle = provide("tree-view.roots", b);
    const latest = provide("tree-view.roots", a);
    assert.equal(main.rootsApi, a);
    latest.dispose();
    assert.equal(main.rootsApi, b);
    assert.equal(section()?.entries[0].getPath(), file);
    middle.dispose();
    assert.equal(main.rootsApi, a);
  });

  it("restores the most recent surviving selection edge in A-B-A consumption order", () => {
    const a = treePackage.mainModule.provideTreeViewSelection();
    const b = treePackage.mainModule.provideTreeViewSelection();
    provide("tree-view.selection", a);
    const middle = provide("tree-view.selection", b);
    const latest = provide("tree-view.selection", a);
    assert.equal(main.treeView, a);
    latest.dispose();
    assert.equal(main.treeView, b);
    middle.dispose();
    assert.equal(main.treeView, a);
  });
});
