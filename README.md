# tree-view-favourite

Add files and folders to favourite sections in the tree view.

Favourites persist globally across projects.

## Features

- **Global favourites**: favourite paths are stored in `~/.lumine/favourite.json` and persist across sessions.
- **Named groups**: organize favourites into multiple groups (e.g. Favourite, Prototypes, Configs). Each group appears as a separate root section in the tree view.
- **Folders open in place**: a favourite folder expands like a project folder, so its contents are browsable without leaving the section.
- **Project filtering**: favourites appear within the current project's directories, excluding the project roots themselves.
- **Context menu**: right-click a file or subfolder to add it to favourites. Right-click a favourite to remove it.
- **Drag and drop**: drop entries onto a section header to add them to that group, or onto another group's header to move them there.
- **Toggle visibility**: show or hide all group sections with the `tree-view-favourite:toggle` command.
- **External changes**: the favourite file is watched, so edits from other windows or editors are picked up automatically.

![Pin frequently used files and folders above the project tree.](.github/demo.png)

## Installation

To install `tree-view-favourite` search for it in the Install pane of the Lumine settings, or run the command `lumine --install lumine-code/tree-view-favourite`.

## Commands

Commands available in `lumine-workspace`:

- `tree-view-favourite:toggle`: toggle favourite section visibility,
- `tree-view-favourite:edit`: open the favourite file for editing.

Commands available in `.tree-view`:

- `tree-view-favourite:add`: add the selected entries to favourites,
- `tree-view-favourite:remove`: remove the selected entries from their group,
- `tree-view-favourite:reveal`: reveal the selected favourite where it lives in the project.

The tree view's own `tree-view:remove` also removes a favourite from its group rather than deleting it, so the Delete key does the expected thing on a favourite row.

## Configuration

Favourites are stored in `~/.lumine/favourite.json` as named groups. New favourites go to the group named by the **Default group** setting, `Favourite` unless you change it. Add further groups by editing the file directly (`tree-view-favourite:edit`):

```json
{
  "Favourite": ["C:\\Projects\\my-app\\src", "C:\\Projects\\my-app\\README.md"],
  "Prototypes": ["C:\\Projects\\my-app\\experiments\\prototype-a.js"],
  "Configs": ["C:\\Projects\\my-app\\eslint.config.js", "C:\\Projects\\my-app\\tsconfig.json"]
}
```

Each group appears as its own collapsible root section, in the order the file lists them, and so do the entries within a group. Groups with no entries matching the current project are hidden automatically. Removing the last entry from a group deletes the group.

A favourite whose path no longer exists is shown struck through rather than dropped, so a rename is visible instead of silent.

## Customization

Every group gets its own classes, derived from its name: `favourite-section` on the section list, `favourite-section-root` on its header, and `favourite-entry` on every row in it. Paste something like this into your `styles.css` to tint one group:

```css
.tree-view .prototypes-section .prototypes-entry .name {
  color: var(--accent-link-color);
}
```

## Services

- `tree-view.selection@^1.1.0`: consumed to read the selected entries and reveal a favourite with explicit navigation activity.
- `tree-view.roots`: consumed to register each favourite group as a virtual root section in the tree view.

## Contributing

Got ideas to make this package better, found a bug, or want to help add new features? Just drop your thoughts on GitHub. Any feedback is welcome!
