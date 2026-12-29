const { CompositeDisposable, Disposable, ServiceSelection } = require("lumine");

// Each provider has one listener and one cached snapshot, even when it is
// published several times. ServiceSelection orders the individual deliveries.
module.exports = class TreeSelection {
  #records = new Map();
  #selection = new ServiceSelection({
    onDidChange: () => lumine.commands.invalidateAvailability(),
  });
  #subscriptions = new CompositeDisposable(this.#selection);
  #store;

  constructor(store) {
    this.#store = store;
  }

  get current() {
    return this.#selection.current?.api ?? null;
  }

  get hasSelection() {
    return this.#selection.current?.hasSelection ?? false;
  }

  get canRemove() {
    return this.#selection.current?.canRemove ?? false;
  }

  add(api, delivery) {
    if (this.#subscriptions.disposed || delivery?.live === false) return new Disposable();
    const record = this.#records.get(api) ?? { api, references: 0 };
    record.references++;
    const release = new Disposable(() => {
      this.#subscriptions.remove(release);
      if (--record.references > 0) return;
      this.#records.delete(api);
      record.listener?.dispose();
    });
    this.#subscriptions.add(release);
    try {
      if (record.references === 1) {
        this.#records.set(api, record);
        const listener = api.onDidChangeSelection?.(() => {
          if (this.#subscriptions.disposed || this.#records.get(api) !== record) return;
          const { hasSelection, canRemove } = record;
          this.#read(record);
          if (
            this.#selection.current === record &&
            (hasSelection !== record.hasSelection || canRemove !== record.canRemove)
          )
            lumine.commands.invalidateAvailability();
        });
        if (release.disposed) {
          listener?.dispose();
          return release;
        }
        record.listener = listener;
        this.#read(record);
      }
      if (release.disposed || delivery?.live === false) {
        release.dispose();
        return release;
      }
      return new CompositeDisposable(this.#selection.add(record, delivery), release);
    } catch (error) {
      const failures = [error];
      try {
        release.dispose();
      } catch (cleanup) {
        failures.push(cleanup);
      }
      if (failures.length > 1)
        throw new AggregateError(failures, "Unable to connect the tree selection", {
          cause: error,
        });
      throw error;
    }
  }

  #read(record) {
    const snapshot = record.api.getSelectionSnapshot?.();
    if (this.#subscriptions.disposed || this.#records.get(record.api) !== record) return;
    record.hasSelection = (snapshot?.count ?? 0) > 0;
    record.canRemove = Boolean(snapshot?.paths?.some((entryPath) => this.#store.has(entryPath)));
  }

  refresh() {
    for (const record of this.#records.values()) this.#read(record);
    lumine.commands.invalidateAvailability();
  }

  dispose() {
    this.#store = null;
    this.#subscriptions.dispose();
  }
};
