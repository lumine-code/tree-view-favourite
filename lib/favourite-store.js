const path = require("path");
const fs = require("fs");
const { Emitter, CompositeDisposable, watchFile } = require("lumine");

function pathKey(filePath) {
  const normalized = path.normalize(filePath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isPathInProject(entryPath, projectPath) {
  const entry = pathKey(entryPath);
  const project = pathKey(projectPath);
  const projectWithSeparator = project.endsWith(path.sep) ? project : project + path.sep;

  return entry.length > projectWithSeparator.length && entry.startsWith(projectWithSeparator);
}

function isSamePath(leftPath, rightPath) {
  return pathKey(leftPath) === pathKey(rightPath);
}

module.exports = class FavouriteStore {
  constructor(filePath = path.join(lumine.getConfigDirPath(), "favourite.json")) {
    this.emitter = new Emitter();
    this.disposables = new CompositeDisposable();
    this.groups = Object.create(null);
    this.filePath = filePath;

    this.load();

    this.file = watchFile(this.filePath);
    const reload = () => {
      if (this.disposables.disposed || this.contentsOnDisk() === this.serialize()) return;
      this.load();
      this.emitter.emit("did-change");
    };
    this.disposables.add(
      this.file,
      this.file.onDidChange(reload),
      this.file.onDidInvalidate(reload),
      this.file.onDidError((error) => console.error("Unable to watch favourites", error)),
    );
    this.file.ready.then(reload, () => {});
  }

  destroy() {
    this.disposables.dispose();
    this.emitter.dispose();
  }

  onDidChange(callback) {
    return this.emitter.on("did-change", callback);
  }

  contentsOnDisk() {
    try {
      return fs.readFileSync(this.filePath, "utf8");
    } catch {
      return null;
    }
  }

  serialize() {
    return JSON.stringify(this.groups, null, 2) + "\n";
  }

  load() {
    const content = this.contentsOnDisk()?.trim();
    if (!content) {
      this.groups = Object.create(null);
      return;
    }
    let data;
    try {
      data = JSON.parse(content);
    } catch (error) {
      // Keep what is already loaded: an editor saving a half-typed file must
      // not look like the user emptying their favourites.
      lumine.notifications.addWarning("Could not read the tree-view favourites", {
        detail: `Path: ${this.filePath}\n\n${error.message}`,
        dismissable: true,
      });
      return;
    }
    this.groups = Object.create(null);
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    for (const [name, entries] of Object.entries(data)) {
      if (Array.isArray(entries)) {
        this.groups[name] = entries.filter(
          (entry) => typeof entry === "string" && entry.length > 0,
        );
      }
    }
  }

  save() {
    try {
      fs.writeFileSync(this.filePath, this.serialize());
    } catch (error) {
      lumine.notifications.addError("Could not save the tree-view favourites", {
        detail: `Path: ${this.filePath}\n\n${error.message}`,
        dismissable: true,
      });
    }
  }

  getGroupNames() {
    return Object.keys(this.groups);
  }

  addEntry(groupName, filePath) {
    if (!this.groups[groupName]) {
      this.groups[groupName] = [];
    }
    if (this.groups[groupName].some((entry) => isSamePath(entry, filePath))) return false;
    this.groups[groupName].push(filePath);
    return true;
  }

  removeEntry(groupName, filePath) {
    const group = this.groups[groupName];
    if (!group) return false;
    const index = group.findIndex((entry) => isSamePath(entry, filePath));
    if (index === -1) return false;
    group.splice(index, 1);
    if (group.length === 0) {
      delete this.groups[groupName];
    }
    return true;
  }

  // A path belongs to at most one group, so removing it needs no help from
  // whatever the tree view happens to be rendering.
  findGroupForPath(filePath) {
    for (const groupName of this.getGroupNames()) {
      if (this.groups[groupName].some((entry) => isSamePath(entry, filePath))) {
        return groupName;
      }
    }
    return null;
  }

  has(filePath) {
    return this.findGroupForPath(filePath) !== null;
  }

  getFilteredEntries(groupName) {
    const group = this.groups[groupName];
    if (!group) return [];
    const projectPaths = lumine.project.getPaths();
    if (projectPaths.length === 0) return [];
    return group.filter((entry) => projectPaths.some((pp) => isPathInProject(entry, pp)));
  }
};
