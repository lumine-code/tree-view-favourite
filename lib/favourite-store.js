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
        persistent: true,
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
        persistent: true,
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
    const key = pathKey(filePath);
    if (this.groups[groupName].some((entry) => pathKey(entry) === key)) return false;
    this.groups[groupName].push(filePath);
    if (this.membership?.groups === this.groups) {
      if (this.membership.byPath.has(key)) this.membership = null;
      else this.membership.byPath.set(key, groupName);
    }
    return true;
  }

  removeEntry(groupName, filePath) {
    const group = this.groups[groupName];
    if (!group) return false;
    const key = pathKey(filePath);
    const index = group.findIndex((entry) => pathKey(entry) === key);
    if (index === -1) return false;
    group.splice(index, 1);
    this.membership = null;
    if (group.length === 0) {
      delete this.groups[groupName];
    }
    return true;
  }

  // Shift-selection asks for each selected row. Normalize the stored paths
  // once and preserve the first matching group if a manual edit duplicated
  // an entry. Loading a new file replaces the group dictionary.
  findGroupForPath(filePath) {
    if (this.membership?.groups !== this.groups) {
      const byPath = new Map();
      for (const groupName of this.getGroupNames()) {
        for (const entry of this.groups[groupName]) {
          const key = pathKey(entry);
          if (!byPath.has(key)) byPath.set(key, groupName);
        }
      }
      this.membership = { groups: this.groups, byPath };
    }
    const { byPath } = this.membership;
    return byPath.size ? (byPath.get(pathKey(filePath)) ?? null) : null;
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
