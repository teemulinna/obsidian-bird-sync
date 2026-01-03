# Bird Sync for Obsidian

Automatically sync your Twitter/X bookmarks to your Obsidian vault using the [bird CLI](https://github.com/steipete/bird).

## Features

- Sync bookmarks from specific Twitter bookmark folders
- Automatic sync on interval (configurable)
- Manual sync via ribbon icon or command
- Organize tweets into vault folders with custom tags
- Duplicate detection - only downloads new bookmarks
- Full settings UI for managing folders

## Prerequisites

1. **bird CLI** must be installed and authenticated:
   ```bash
   npm install -g @steipete/bird
   bird whoami  # Verify authentication
   ```

2. **Desktop only** - This plugin requires Node.js `child_process` and only works on desktop Obsidian.

## Installation

### Manual Installation

1. Download `main.js` and `manifest.json` from the latest release
2. Create folder: `<vault>/.obsidian/plugins/bird-sync/`
3. Copy files into the folder
4. Enable the plugin in Obsidian settings

### From Community Plugins (coming soon)

Search for "Bird Sync" in Obsidian's Community Plugins browser.

## Setup

1. **Get your bookmark folder IDs:**
   - Go to [x.com/i/bookmarks](https://x.com/i/bookmarks)
   - Click on a bookmark folder
   - Copy the ID from the URL: `x.com/i/bookmarks/<folder-id>`

2. **Configure the plugin:**
   - Open Settings → Bird Sync
   - Click "+ Add Folder"
   - Enter the folder name, ID, and optional tags
   - Repeat for each folder you want to sync

3. **Sync:**
   - Click the download icon in the ribbon, or
   - Use command palette: "Sync Twitter Bookmarks Now"
   - Or wait for automatic sync (default: every 60 minutes)

## Settings

| Setting | Description |
|---------|-------------|
| Bird CLI path | Path to bird executable (default: `bird`) |
| Sync interval | Minutes between automatic syncs (min: 1) |
| Output folder | Vault folder for saved tweets |
| Bookmark folders | List of Twitter folders to sync |

## Note Format

Each bookmark is saved as a markdown note with:

- YAML frontmatter (type, author, URL, dates, tags)
- Quoted tweet text
- Source information with engagement metrics
- Wiki-links to folder

## Security

- Folder IDs are validated to be numeric only
- Path traversal attacks are prevented
- Uses `execFile` instead of `exec` to prevent command injection
- No credentials stored - uses bird CLI's authentication

## License

MIT License - see [LICENSE](LICENSE)

## Credits

- [bird CLI](https://github.com/steipete/bird) by @steipete
- Built for [Obsidian](https://obsidian.md)
