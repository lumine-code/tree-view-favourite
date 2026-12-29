const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

describe("tree-view-favourite", () => {
  let workspaceElement, mainModule, store, treeView;
  let projectDir, fileA, fileB, folder, folderFile;

  // Everything here runs against the real tree-view: the mocked service this
  // suite used to build could not have caught a single one of the contract
  // changes it was meant to pin.
  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);

    projectDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tree-view-favourite-")));
    fileA = path.join(projectDir, "a.js");
    fileB = path.join(projectDir, "b.txt");
    folder = path.join(projectDir, "folder");
    folderFile = path.join(folder, "inner.js");
    fs.writeFileSync(fileA, "a");
    fs.writeFileSync(fileB, "b");
    fs.mkdirSync(folder);
    fs.writeFileSync(folderFile, "inner");
    lumine.project.setPaths([projectDir]);

    const treeViewPackage = await lumine.packages.activatePackage("tree-view");
    ({ mainModule } = await lumine.packages.activatePackage("tree-view-favourite"));
    treeView = treeViewPackage.mainModule.getTreeViewInstance();

    // Both packages survive across specs, so reset what they accumulated.
    store = mainModule.store;
    fs.writeFileSync(store.filePath, "{}\n");
    store.load();
    mainModule.syncRoots();
  });

  afterEach(async () => {
    fs.writeFileSync(store.filePath, "{}\n");
    store.load();
    mainModule.syncRoots();
    // Drop the project before the directory. The tree view rebuilds its roots on a debounced
    // onDidChangePaths, and the spec runner freezes setTimeout, so the
    // debounce never fires here — do the rebuild by hand.
    lumine.project.setPaths([]);
    treeView.updateRoots();
    await lumine.fileWatchClient.settlePendingTeardown();
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  function section(groupName = "Favourite") {
    return treeView.specialRoots.find((candidate) => candidate.config.name === groupName);
  }

  function pin(entryPath, groupName = "Favourite") {
    store.addEntry(groupName, entryPath);
    store.save();
    mainModule.syncRoots();
  }

  it("registers its commands", () => {
    const workspaceCommands = lumine.commands
      .findCommands({ target: workspaceElement })
      .map((command) => command.name);
    assert.ok(workspaceCommands.includes("tree-view-favourite:edit"));
    assert.ok(workspaceCommands.includes("tree-view-favourite:toggle"));

    const treeCommands = lumine.commands
      .findCommands({ target: treeView.element })
      .map((command) => command.name);
    assert.ok(treeCommands.includes("tree-view-favourite:add"));
    assert.ok(treeCommands.includes("tree-view-favourite:remove"));
    assert.ok(treeCommands.includes("tree-view-favourite:reveal"));
  });

  describe("the favourite store", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      it(`adds, persists, reloads and removes the literal group ${name}`, () => {
        assert.deepEqual(store.getFilteredEntries(name), []);
        assert.equal(store.removeEntry(name, fileA), false);
        assert.equal(store.addEntry(name, fileA), true);
        assert.equal(store.addEntry(name, fileA), false);
        assert.equal(store.findGroupForPath(fileA), name);
        assert.deepEqual(store.getFilteredEntries(name), [fileA]);
        store.save();

        const data = JSON.parse(fs.readFileSync(store.filePath, "utf8"));
        assert.equal(Object.hasOwn(data, name), true);
        assert.deepEqual(data[name], [fileA]);
        store.load();
        assert.equal(Object.getPrototypeOf(store.groups), null);
        assert.deepEqual(store.getGroupNames(), [name]);
        assert.deepEqual(store.groups[name], [fileA]);
        assert.equal(store.removeEntry(name, fileA), true);
        assert.equal(store.removeEntry(name, fileA), false);
        store.save();
        store.load();
        assert.deepEqual(store.getGroupNames(), []);
      });
    }

    it("loads prototype-named groups from the file without changing the dictionary prototype", () => {
      fs.writeFileSync(
        store.filePath,
        JSON.stringify({
          ["__proto__"]: [fileA],
          constructor: [fileB],
          toString: [folder],
        }),
      );
      store.load();

      assert.equal(Object.getPrototypeOf(store.groups), null);
      assert.deepEqual(store.getGroupNames(), ["__proto__", "constructor", "toString"]);
      assert.deepEqual(store.groups.__proto__, [fileA]);
      assert.equal(store.findGroupForPath(fileA), "__proto__");
      assert.equal(store.findGroupForPath(fileB), "constructor");
      assert.equal(store.findGroupForPath(folder), "toString");
      store.save();
      assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(store.filePath, "utf8"))), [
        "__proto__",
        "constructor",
        "toString",
      ]);
    });

    it("persists groups to favourite.json in the config directory", () => {
      assert.equal(store.filePath, path.join(lumine.getConfigDirPath(), "favourite.json"));
      pin(fileA);

      const data = JSON.parse(fs.readFileSync(store.filePath, "utf8"));
      assert.deepEqual(data.Favourite, [fileA]);
    });

    it("deduplicates entries and deletes empty groups", () => {
      assert.equal(store.addEntry("Favourite", fileA), true);
      assert.equal(store.addEntry("Favourite", fileA), false);
      assert.deepEqual(store.groups.Favourite, [fileA]);

      assert.equal(store.removeEntry("Favourite", fileA), true);
      assert.deepEqual(store.getGroupNames(), []);
    });

    it("indexes favourite paths once per store rather than once per selected row", (t) => {
      for (let i = 0; i < 100; i++) store.addEntry("Work", path.join(projectDir, "pin" + i));
      store.addEntry("Work", fileA);
      assert.equal(store.has(fileA), true);
      const groups = t.mock.method(store, "getGroupNames");
      for (let i = 0; i < 512; i++)
        assert.equal(store.has(path.join(projectDir, "row" + i)), false);
      assert.equal(groups.mock.callCount(), 0);
      assert.equal(store.removeEntry("Work", fileA), true);
      assert.equal(store.has(fileA), false);
      assert.equal(store.addEntry("Work", fileA), true);
      assert.equal(store.has(fileA), true);
      fs.writeFileSync(store.filePath, JSON.stringify({ Other: [fileB] }));
      store.load();
      assert.equal(store.has(fileA), false);
      assert.equal(store.findGroupForPath(fileB), "Other");
    });

    it("continues to find a second spelling in a manually edited group after removal", () => {
      const alias = projectDir + path.sep + "." + path.sep + path.basename(fileA);
      fs.writeFileSync(store.filePath, JSON.stringify({ First: [alias], Second: [fileA] }));
      store.load();
      assert.equal(store.findGroupForPath(fileA), "First");
      assert.equal(store.removeEntry("First", fileA), true);
      assert.equal(store.findGroupForPath(alias), "Second");
      assert.equal(store.removeEntry("Second", alias), true);
      assert.equal(store.has(fileA), false);
    });

    it("filters entries to the current project paths", () => {
      const foreign = path.join(os.tmpdir(), "unrelated", "x.js");
      store.addEntry("Favourite", fileA);
      store.addEntry("Favourite", foreign);

      assert.deepEqual(store.getFilteredEntries("Favourite"), [fileA]);
    });

    it("keeps what it has when the file is mid-edit rather than reading it as empty", (t) => {
      t.mock.method(lumine.notifications, "addWarning", () => {});
      store.addEntry("Favourite", fileA);
      t.mock.method(store, "contentsOnDisk", () => '{ "Favourite": [');

      store.load();

      assert.deepEqual(store.groups.Favourite, [fileA]);
      assert.ok(lumine.notifications.addWarning.mock.callCount() > 0);
    });

    it("gives two groups that kebab alike distinct class names", () => {
      pin(fileA, "Configs");
      pin(fileB, "configs!");

      const classNames = Array.from(mainModule.classNames.values());
      assert.deepEqual(classNames, ["configs", "configs-2"]);
    });
  });

  describe("the tree-view.roots integration", () => {
    it("uses a prototype-named default group and removes its rendered section", () => {
      lumine.config.set("tree-view-favourite.defaultGroup", "__proto__");
      mainModule.addPaths([fileA]);
      assert.equal(section("__proto__").entries[0].getPath(), fileA);
      assert.equal(mainModule.rootHandles.has("__proto__"), true);

      mainModule.removePaths([fileA]);
      assert.equal(mainModule.rootHandles.has("__proto__"), false);
      assert.equal(section("__proto__"), undefined);
      assert.deepEqual(JSON.parse(fs.readFileSync(store.filePath, "utf8")), {});
    });

    it("registers a section for each group and renders its rows", () => {
      pin(fileA);

      const rows = section().element.querySelectorAll(".tree-view-special-entry");
      assert.equal(rows.length, 1);
      assert.equal(rows[0].getPath(), fileA);
      assert.ok(rows[0].classList.contains("favourite-entry"));
    });

    it("only shows saved favourites strictly inside an open project root", () => {
      const savedRoot = projectDir + path.sep;
      pin(savedRoot);
      assert.equal(section().element.hidden, true);

      pin(folder);
      assert.deepEqual(
        section().entries.map((entry) => entry.getPath()),
        [folder],
      );

      lumine.project.setPaths([projectDir, folder]);
      assert.deepEqual(
        section().entries.map((entry) => entry.getPath()),
        [folder],
      );

      lumine.project.setPaths([folder]);
      assert.equal(section().element.hidden, true);
      assert.deepEqual(store.groups.Favourite, [savedRoot, folder]);
    });

    it("expands a pinned folder in place", async () => {
      pin(folder);
      const pinned = section().entries[0];
      assert.equal(pinned.kind, "directory");

      await pinned.expand();
      treeView.rebuildVisibleRows();

      const names = pinned.children.map((child) => child.name);
      assert.deepEqual(names, ["inner.js"]);
      assert.equal(
        treeView.elementForTreeEntry(pinned.children[0]).parentElement,
        section().element,
      );
    });

    it("adds the tree-view selection, and never the section header itself", async () => {
      pin(fileA);
      // The path lookup falls back to a loaded ancestor until the directory's
      // asynchronous listing finishes. Select the real file row after expansion.
      await treeView.roots[0].expand();
      const fileEntry = treeView.treeEntryForPath(fileB);
      const header = section().root;
      assert.equal(fileEntry.getPath(), fileB);
      assert.equal(fileEntry.kind, "file");
      assert.equal(header.specialRoot, true);
      treeView.selectEntry(fileEntry);
      treeView.selectMultipleEntries(header);
      assert.ok(treeView.getSelectedEntries().includes(fileEntry));
      assert.ok(treeView.getSelectedEntries().includes(header));
      assert.deepEqual(treeView.selectedPaths(), [fileB]);

      lumine.commands.dispatch(treeView.element, "tree-view-favourite:add");

      assert.deepEqual(store.groups.Favourite, [fileA, fileB]);
    });

    it("reveals a favourite through the versioned selection service with navigation intent", async (t) => {
      pin(fileA);
      treeView.selectEntry(section().entries[0]);
      const provider = lumine.packages.getActivePackage("tree-view");
      assert.equal(provider.mainModule.getTreeViewInstance(), treeView);
      console.log(
        "TREE_SELECTION_PROVIDER=" +
          JSON.stringify({
            path: provider.path,
            versions: Object.keys(
              provider.metadata.providedServices["tree-view.selection"].versions,
            ),
          }),
      );
      const service = mainModule.treeView;
      const revealPath = t.mock.method(service, "revealPath");
      const reveal = t.mock.method(lumine.scrollbars, "reveal", () => {});
      await mainModule.revealSelected();
      assert.deepEqual(globalThis.callArgs(revealPath), [[fileA, { navigation: true }]]);
      assert.deepEqual(treeView.selectedPaths(), [fileA]);
      assert.deepEqual(globalThis.callArgs(reveal), [[treeView.scroller]]);
    });

    it("leaves favourites unchanged when only a section header is selected", () => {
      pin(fileA);
      const header = section().root;
      treeView.selectEntry(header);
      assert.deepEqual(treeView.getSelectedEntries(), [header]);
      assert.deepEqual(treeView.selectedPaths(), []);

      lumine.commands.dispatch(treeView.element, "tree-view-favourite:add");

      assert.deepEqual(store.groups.Favourite, [fileA]);
    });

    it("unpins rather than deletes when tree-view:remove reaches a pinned row", async (t) => {
      pin(fileA);
      t.mock.method(treeView, "hasFocus", () => true);
      treeView.selectEntry(section().entries[0]);

      await treeView.removeSelectedEntries();

      assert.deepEqual(store.getGroupNames(), []);
      assert.equal(fs.existsSync(fileA), true);
    });

    it("pins what is dropped on a section header", () => {
      pin(fileA);

      section().config.onDrop([fileB, folder]);

      assert.deepEqual(store.groups.Favourite, [fileA, fileB, folder]);
    });

    it("moves a favourite dropped on another group's header", () => {
      pin(fileA);
      pin(fileB, "Extras");

      section("Extras").config.onDrop([fileA]);

      assert.equal(store.groups.Favourite, undefined);
      assert.deepEqual(store.groups.Extras, [fileB, fileA]);
    });

    it("falls back to a usable group name when the setting is blank", () => {
      lumine.config.set("tree-view-favourite.defaultGroup", "   ");

      mainModule.addPaths([fileA]);

      assert.deepEqual(store.groups.Favourite, [fileA]);
      lumine.config.unset("tree-view-favourite.defaultGroup");
    });

    it("removes the selection with tree-view-favourite:remove", () => {
      pin(fileA);
      treeView.selectEntry(section().entries[0]);

      lumine.commands.dispatch(treeView.element, "tree-view-favourite:remove");

      assert.deepEqual(store.getGroupNames(), []);
      assert.equal(treeView.specialRoots.length, 0);
    });

    it("reveals the project copy of a pinned path", async () => {
      pin(folder);
      treeView.selectEntry(section().entries[0]);

      await lumine.commands.dispatch(treeView.element, "tree-view-favourite:reveal");
      await conditionPromise(
        () => treeView.selectedEntry()?.section == null,
        "the selection to leave the section",
      );

      assert.equal(treeView.selectedEntry().getPath(), folder);
      assert.equal(treeView.selectedEntry().section, null);
    });

    it("toggles section visibility with tree-view-favourite:toggle", () => {
      pin(fileA);
      assert.equal(section().element.hidden, false);

      lumine.commands.dispatch(workspaceElement, "tree-view-favourite:toggle");
      assert.equal(section().element.hidden, true);

      lumine.commands.dispatch(workspaceElement, "tree-view-favourite:toggle");
      assert.equal(section().element.hidden, false);
    });

    it("drops the section when the group vanishes from the store", () => {
      pin(fileA);
      pin(fileB, "Extras");
      assert.deepEqual(Array.from(mainModule.rootHandles.keys()).sort(), ["Extras", "Favourite"]);
      const extrasElement = section("Extras").element;

      store.removeEntry("Extras", fileB);
      store.save();
      mainModule.syncRoots();

      assert.deepEqual(Array.from(mainModule.rootHandles.keys()), ["Favourite"]);
      assert.equal(extrasElement.parentElement, null);
    });
  });

  describe("external edits to the favourite file", () => {
    it("reloads groups when favourite.json changes on disk", async () => {
      await store.file.ready;

      fs.writeFileSync(store.filePath, JSON.stringify({ External: [fileB] }, null, 2));

      await conditionPromise(
        () => store.getGroupNames().includes("External"),
        "the watcher to report the external edit",
      );
      assert.deepEqual(store.groups.External, [fileB]);
      await conditionPromise(
        () => mainModule.rootHandles.has("External"),
        "the External section to appear",
      );
    });

    it("ignores the write it just made itself", async (t) => {
      await store.file.ready;
      t.mock.method(store, "load");

      pin(fileA);
      // Give the watcher every chance to fire before concluding it did not.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));

      assert.equal(store.load.mock.callCount(), 0);
    });
  });
});
