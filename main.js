const { Plugin, Notice, PluginSettingTab, Setting, Modal } = require('obsidian');
const { execFile } = require('child_process');

const DEFAULT_SETTINGS = {
  intervalMinutes: 60,
  folders: [],
  outputFolder: "Tweets",
  processedIds: {},
  birdPath: "bird"
};

// Security: Validate folder ID is numeric only
function isValidFolderId(id) {
  return /^\d+$/.test(id);
}

// Security: Sanitize folder/file names to prevent path traversal
function sanitizePath(name) {
  return name
    .replace(/\.\./g, '')
    .replace(/[\/\\]/g, '-')
    .replace(/[<>:"|?*]/g, '')
    .trim();
}

// Security: Sanitize for filename
function sanitizeFilename(str) {
  return str
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 100) || 'Tweet';
}

class BirdSyncPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.addRibbonIcon('download', 'Sync Twitter Bookmarks', () => {
      this.syncBookmarks();
    });

    this.addCommand({
      id: 'sync-twitter-bookmarks',
      name: 'Sync Twitter Bookmarks Now',
      callback: () => this.syncBookmarks()
    });

    this.addSettingTab(new BirdSyncSettingTab(this.app, this));

    this.startSyncInterval();

    // Sync on startup (with delay)
    if (this.settings.folders.length > 0) {
      setTimeout(() => this.syncBookmarks(), 10000);
    }

    new Notice('Bird Sync loaded');
  }

  onunload() {
    if (this.syncIntervalId) {
      clearInterval(this.syncIntervalId);
    }
  }

  startSyncInterval() {
    if (this.syncIntervalId) {
      clearInterval(this.syncIntervalId);
    }
    const minutes = Math.max(1, this.settings.intervalMinutes || 60);
    const intervalMs = minutes * 60 * 1000;
    this.syncIntervalId = setInterval(() => this.syncBookmarks(), intervalMs);
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async syncBookmarks() {
    if (this.settings.folders.length === 0) {
      new Notice('No bookmark folders configured. Add folders in settings.');
      return;
    }

    new Notice('Syncing Twitter bookmarks...');

    let totalNew = 0;
    let totalSkipped = 0;
    let totalFailed = 0;

    for (const folder of this.settings.folders) {
      // Security: Validate folder ID
      if (!isValidFolderId(folder.folderId)) {
        console.error(`Invalid folder ID: ${folder.folderId}`);
        totalFailed++;
        continue;
      }

      try {
        const bookmarks = await this.fetchBookmarks(folder.folderId);

        if (!this.settings.processedIds[folder.folderId]) {
          this.settings.processedIds[folder.folderId] = [];
        }

        for (const tweet of bookmarks) {
          if (this.settings.processedIds[folder.folderId].includes(tweet.id)) {
            totalSkipped++;
            continue;
          }

          try {
            await this.createNote(tweet, folder);
            this.settings.processedIds[folder.folderId].push(tweet.id);
            totalNew++;
          } catch (err) {
            console.error(`Failed to create note for ${tweet.id}:`, err);
            totalFailed++;
          }
        }
      } catch (err) {
        console.error(`Failed to fetch bookmarks for ${folder.name}:`, err);
        new Notice(`Failed to fetch ${folder.name}: ${err.message}`);
      }
    }

    await this.saveSettings();
    new Notice(`Sync complete: ${totalNew} new, ${totalSkipped} skipped, ${totalFailed} failed`);
  }

  fetchBookmarks(folderId) {
    return new Promise((resolve, reject) => {
      // Security: Use execFile with arguments array (not string interpolation)
      const args = ['bookmarks', '--folder-id', folderId, '-n', '50', '--json'];

      execFile(this.settings.birdPath, args, { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`bird command failed: ${error.message}`));
          return;
        }
        try {
          const bookmarks = JSON.parse(stdout);
          if (!Array.isArray(bookmarks)) {
            reject(new Error('Invalid response from bird'));
            return;
          }
          resolve(bookmarks);
        } catch (e) {
          reject(new Error(`Failed to parse bird output: ${e.message}`));
        }
      });
    });
  }

  async createNote(tweet, folder) {
    // Security: Sanitize paths
    const outputFolder = sanitizePath(this.settings.outputFolder) || 'Tweets';
    const folderName = sanitizePath(folder.name) || 'Bookmarks';
    const folderPath = `${outputFolder}/${folderName}`;

    // Ensure folder exists
    if (!await this.app.vault.adapter.exists(outputFolder)) {
      await this.app.vault.createFolder(outputFolder);
    }
    if (!await this.app.vault.adapter.exists(folderPath)) {
      await this.app.vault.createFolder(folderPath);
    }

    const authorName = String(tweet.author?.name || 'Unknown');
    const authorHandle = String(tweet.author?.username || 'unknown').replace(/[^a-zA-Z0-9_]/g, '');
    const text = String(tweet.text || '');
    const tweetId = String(tweet.id || '');
    const createdAt = tweet.createdAt || new Date().toISOString();
    const url = `https://x.com/${authorHandle}/status/${tweetId}`;

    let formattedDate;
    try {
      const date = new Date(createdAt);
      formattedDate = date.toISOString().split('T')[0];
    } catch {
      formattedDate = new Date().toISOString().split('T')[0];
    }
    const capturedDate = new Date().toISOString().split('T')[0];

    const likes = Number(tweet.likeCount) || 0;
    const retweets = Number(tweet.retweetCount) || 0;
    const tags = (folder.tags || []).map(t => sanitizePath(t)).join(', ');
    const escapedText = text.replace(/\n/g, '\n> ');

    const content = `---
type: tweet
author: "${authorName.replace(/"/g, '\\"')}"
author_handle: ${authorHandle}
tweet_id: "${tweetId}"
url: ${url}
created: ${formattedDate}
captured: ${capturedDate}
tags: [${tags}]
status: inbox
folder: ${folderName}
---

# Tweet by ${authorName}

> [!quote] Original Tweet
> ${escapedText}

## Source
- **Author**: [@${authorHandle}](https://x.com/${authorHandle})
- **Link**: [View on X](${url})
- **Posted**: ${formattedDate}
- **Engagement**: ${likes.toLocaleString()} likes, ${retweets.toLocaleString()} RTs

## Related
- [[${folderName}]]
`;

    const sanitizedHandle = sanitizeFilename(authorHandle) || 'unknown';
    const sanitizedTitle = sanitizeFilename(text.slice(0, 50)) || 'Tweet';
    const filename = `${sanitizedHandle} - ${sanitizedTitle}.md`;
    const filePath = `${folderPath}/${filename}`;

    // Check if file already exists
    if (await this.app.vault.adapter.exists(filePath)) {
      return; // Skip existing files
    }

    await this.app.vault.create(filePath, content);
  }
}

class BirdSyncSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'Bird Sync Settings' });

    new Setting(containerEl)
      .setName('Bird CLI path')
      .setDesc('Path to bird CLI executable (default: "bird")')
      .addText(text => text
        .setPlaceholder('bird')
        .setValue(this.plugin.settings.birdPath)
        .onChange(async (value) => {
          this.plugin.settings.birdPath = value || 'bird';
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('Sync interval (minutes)')
      .setDesc('How often to check for new bookmarks (minimum 1)')
      .addText(text => text
        .setPlaceholder('60')
        .setValue(String(this.plugin.settings.intervalMinutes))
        .onChange(async (value) => {
          const minutes = Math.max(1, parseInt(value) || 60);
          this.plugin.settings.intervalMinutes = minutes;
          await this.plugin.saveSettings();
          this.plugin.startSyncInterval();
        }));

    new Setting(containerEl)
      .setName('Output folder')
      .setDesc('Folder in vault where tweets will be saved')
      .addText(text => text
        .setPlaceholder('Tweets')
        .setValue(this.plugin.settings.outputFolder)
        .onChange(async (value) => {
          this.plugin.settings.outputFolder = sanitizePath(value) || 'Tweets';
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('Sync now')
      .setDesc('Manually trigger a sync')
      .addButton(button => button
        .setButtonText('Sync')
        .onClick(() => this.plugin.syncBookmarks()));

    new Setting(containerEl)
      .setName('Reset processed IDs')
      .setDesc('Clear the list of processed tweets (will re-download all)')
      .addButton(button => button
        .setButtonText('Reset')
        .setWarning()
        .onClick(async () => {
          this.plugin.settings.processedIds = {};
          await this.plugin.saveSettings();
          new Notice('Processed IDs reset');
        }));

    // Bookmark Folders section
    containerEl.createEl('h3', { text: 'Bookmark Folders' });
    containerEl.createEl('p', {
      text: 'Add your Twitter bookmark folders. Get folder IDs from the URL: x.com/i/bookmarks/<folder-id>',
      cls: 'setting-item-description'
    });

    if (this.plugin.settings.folders.length === 0) {
      containerEl.createEl('p', {
        text: 'No folders configured. Click "+ Add Folder" to get started.',
        cls: 'setting-item-description'
      });
    }

    this.plugin.settings.folders.forEach((folder, index) => {
      const folderSetting = new Setting(containerEl)
        .setName(folder.name || 'Unnamed')
        .setDesc(`ID: ${folder.folderId} | Tags: ${(folder.tags || []).join(', ') || 'none'}`);

      folderSetting.addButton(button => button
        .setButtonText('Edit')
        .onClick(async () => {
          const modal = new FolderEditModal(this.app, folder, async (updatedFolder) => {
            this.plugin.settings.folders[index] = updatedFolder;
            await this.plugin.saveSettings();
            this.display();
          });
          modal.open();
        }));

      folderSetting.addButton(button => button
        .setButtonText('Delete')
        .setWarning()
        .onClick(async () => {
          this.plugin.settings.folders.splice(index, 1);
          await this.plugin.saveSettings();
          this.display();
        }));
    });

    new Setting(containerEl)
      .setName('Add folder')
      .setDesc('Add a new bookmark folder to sync')
      .addButton(button => button
        .setButtonText('+ Add Folder')
        .setCta()
        .onClick(async () => {
          const modal = new FolderEditModal(this.app, null, async (newFolder) => {
            this.plugin.settings.folders.push(newFolder);
            await this.plugin.saveSettings();
            this.display();
          });
          modal.open();
        }));
  }
}

class FolderEditModal extends Modal {
  constructor(app, folder, onSave) {
    super(app);
    this.folder = folder || { folderId: '', name: '', tags: [] };
    this.onSave = onSave;
    this.isNew = !folder;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl('h2', { text: this.isNew ? 'Add Bookmark Folder' : 'Edit Bookmark Folder' });

    new Setting(contentEl)
      .setName('Folder name')
      .setDesc('Display name for this folder')
      .addText(text => {
        this.nameInput = text;
        text.setValue(this.folder.name)
          .setPlaceholder('e.g., Books');
      });

    new Setting(contentEl)
      .setName('Folder ID')
      .setDesc('Numeric ID from URL: x.com/i/bookmarks/<this-id>')
      .addText(text => {
        this.idInput = text;
        text.setValue(this.folder.folderId)
          .setPlaceholder('e.g., 1743638021931495646');
      });

    new Setting(contentEl)
      .setName('Tags')
      .setDesc('Comma-separated tags for notes')
      .addText(text => {
        this.tagsInput = text;
        text.setValue((this.folder.tags || []).join(', '))
          .setPlaceholder('e.g., books, reading');
      });

    new Setting(contentEl)
      .addButton(button => button
        .setButtonText('Save')
        .setCta()
        .onClick(() => {
          const folderId = this.idInput.getValue().trim();
          const name = this.nameInput.getValue().trim();

          // Validate folder ID is numeric
          if (!isValidFolderId(folderId)) {
            new Notice('Folder ID must be numeric only');
            return;
          }

          if (!name) {
            new Notice('Folder name is required');
            return;
          }

          const updatedFolder = {
            folderId: folderId,
            name: sanitizePath(name),
            tags: this.tagsInput.getValue()
              .split(',')
              .map(t => sanitizePath(t.trim()))
              .filter(t => t)
          };

          this.onSave(updatedFolder);
          this.close();
        }))
      .addButton(button => button
        .setButtonText('Cancel')
        .onClick(() => this.close()));
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
  }
}

module.exports = BirdSyncPlugin;
