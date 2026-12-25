const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let fileToOpenOnStartup = null;

// Tracks unsaved state reported by the renderer so the window can prompt on close
let rendererDirty = false;
let rendererFileName = 'Untitled.md';
let allowWindowClose = false;
let closePromptOpen = false;
let closeSaveRequestId = 0;
const pendingCloseSaves = new Map();

// Parse file passed via command line argument (e.g. "Open with" on Windows)
function parseArgvForFile(argv) {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--') && !arg.startsWith('-') && fs.existsSync(arg)) {
      try {
        const stat = fs.statSync(arg);
        if (stat.isFile()) {
          return path.resolve(arg);
        }
      } catch (e) {
        // ignore
      }
    }
  }
  return null;
}

fileToOpenOnStartup = parseArgvForFile(process.argv);

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();

      const filePath = parseArgvForFile(commandLine);
      if (filePath) {
        loadFile(filePath);
      }
    }
  });

  app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 800,
    minHeight: 500,
    title: 'Markdown Twin - Side-by-Side Dual Editor',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: true
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  setupMenu();

  mainWindow.webContents.once('did-finish-load', () => {
    if (fileToOpenOnStartup) {
      loadFile(fileToOpenOnStartup);
      fileToOpenOnStartup = null;
    }
  });

  mainWindow.on('close', (e) => {
    if (allowWindowClose || !rendererDirty) return;

    // Hold the window open while we ask the renderer to save / the user to decide.
    e.preventDefault();
    if (closePromptOpen) return;
    closePromptOpen = true;

    (async () => {
      try {
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'question',
          buttons: ['Save', "Don't Save", 'Cancel'],
          defaultId: 0,
          cancelId: 2,
          title: 'Unsaved Changes',
          message: `Do you want to save the changes you made to "${rendererFileName}"?`,
          detail: "Your changes will be lost if you don't save them."
        });

        if (result.response === 2) return; // Cancel
        if (result.response === 0) {
          const saved = await requestRendererSave();
          if (!saved) return; // Save dialog canceled or write failed
        }

        allowWindowClose = true;
        mainWindow.close();
      } catch (err) {
        console.error('Close prompt error:', err);
      } finally {
        closePromptOpen = false;
      }
    })();
  });
}

function setupMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New File',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow.webContents.send('menu:new-file')
        },
        {
          label: 'Open...',
          accelerator: 'CmdOrCtrl+O',
          click: () => handleOpenFile()
        },
        { type: 'separator' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => mainWindow.webContents.send('menu:save')
        },
        {
          label: 'Save As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => mainWindow.webContents.send('menu:save-as')
        },
        { type: 'separator' },
        {
          label: 'Export Rendered HTML...',
          click: () => mainWindow.webContents.send('menu:export-html')
        },
        { type: 'separator' },
        {
          label: 'Register "Open with" in Windows (.md)',
          click: () => registerWindowsFileAssociation()
        },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Split View (Both)',
          click: () => mainWindow.webContents.send('menu:view-mode', 'split')
        },
        {
          label: 'Markdown Editor Only',
          click: () => mainWindow.webContents.send('menu:view-mode', 'md-only')
        },
        {
          label: 'Rich Text Editor Only',
          click: () => mainWindow.webContents.send('menu:view-mode', 'rich-only')
        },
        { type: 'separator' },
        {
          label: 'Toggle Synchronized Scrolling',
          click: () => mainWindow.webContents.send('menu:toggle-sync-scroll')
        },
        {
          label: 'Toggle Dark / Light Theme',
          click: () => mainWindow.webContents.send('menu:toggle-theme')
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Documentation & Shortcuts',
          click: () => mainWindow.webContents.send('menu:show-shortcuts')
        },
        {
          label: 'About Markdown Twin',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About Markdown Twin',
              message: 'Markdown Twin v1.0.0',
              detail: 'Two-way synchronized Markdown & Rich Text editor with dual toolbars and standalone Windows support.\nBuilt for Windows.'
            });
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function loadFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    mainWindow.webContents.send('file:loaded', {
      filePath,
      fileName: path.basename(filePath),
      content
    });
  } catch (err) {
    dialog.showErrorBox('Open File Error', `Could not open file: ${err.message}`);
  }
}

async function handleOpenFile() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown File',
    filters: [
      { name: 'Markdown Files', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'All Files', extensions: ['*'] }
    ],
    properties: ['openFile']
  });

  if (!result.canceled && result.filePaths.length > 0) {
    loadFile(result.filePaths[0]);
  }
}

// IPC Handlers
ipcMain.handle('dialog:open-file', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open Markdown File',
      filters: [
        { name: 'Markdown Files', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
        { name: 'Text Files', extensions: ['txt'] },
        { name: 'All Files', extensions: ['*'] }
      ],
      properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf-8');
    return {
      filePath,
      fileName: path.basename(filePath),
      content
    };
  } catch (err) {
    console.error('IPC dialog:open-file error:', err);
    return { error: err.message };
  }
});

ipcMain.handle('file:save', async (event, data) => {
  try {
    const { filePath, content } = data || {};
    let targetPath = filePath;

    if (!targetPath) {
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Save Markdown File',
        defaultPath: 'Untitled.md',
        filters: [
          { name: 'Markdown Files', extensions: ['md'] },
          { name: 'All Files', extensions: ['*'] }
        ]
      });

      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      targetPath = result.filePath;
    }

    fs.writeFileSync(targetPath, content, 'utf-8');
    return {
      success: true,
      filePath: targetPath,
      fileName: path.basename(targetPath)
    };
  } catch (err) {
    console.error('IPC file:save error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('file:save-as', async (event, data) => {
  try {
    const { content, defaultName } = data || {};
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Markdown File As',
      defaultPath: defaultName || 'Untitled.md',
      filters: [
        { name: 'Markdown Files', extensions: ['md'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    fs.writeFileSync(result.filePath, content, 'utf-8');
    return {
      success: true,
      filePath: result.filePath,
      fileName: path.basename(result.filePath)
    };
  } catch (err) {
    console.error('IPC file:save-as error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('file:export-html', async (event, data) => {
  try {
    const { html, defaultTitle } = data || {};
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Rendered Document as HTML',
      defaultPath: `${defaultTitle || 'document'}.html`,
      filters: [
        { name: 'HTML Files', extensions: ['html', 'htm'] }
      ]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${defaultTitle || 'Document'}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      max-width: 860px;
      margin: 40px auto;
      padding: 0 20px;
      color: #24292f;
      background: #ffffff;
    }
    h1, h2, h3, h4 { margin-top: 24px; margin-bottom: 16px; font-weight: 600; line-height: 1.25; }
    h1 { font-size: 2em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    code { font-family: Consolas, "Liberation Mono", Menlo, Courier, monospace; background: rgba(175,184,193,0.2); padding: 0.2em 0.4em; border-radius: 4px; font-size: 85%; }
    pre { background: #f6f8fa; padding: 16px; overflow: auto; border-radius: 6px; }
    pre code { background: transparent; padding: 0; }
    blockquote { border-left: 4px solid #d0d7de; padding: 0 1em; color: #57606a; margin: 0 0 16px 0; }
    table { border-collapse: collapse; width: 100%; margin: 16px 0; }
    th, td { border: 1px solid #d0d7de; padding: 8px 12px; }
    th { background: #f6f8fa; font-weight: 600; }
    ul, ol { padding-left: 2em; }
    hr { height: 0.25em; padding: 0; margin: 24px 0; background-color: #d0d7de; border: 0; }
    img { max-width: 100%; }
  </style>
</head>
<body>
${html}
</body>
</html>`;

    fs.writeFileSync(result.filePath, fullHtml, 'utf-8');
    return { success: true, filePath: result.filePath };
  } catch (err) {
    console.error('IPC file:export-html error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('app:confirm-discard', async (event, data) => {
  try {
    const { fileName } = data || {};
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Unsaved Changes',
      message: `Do you want to save the changes you made to "${fileName || 'Untitled'}"?`,
      detail: "Your changes will be lost if you don't save them."
    });
    return result.response; // 0 = Save, 1 = Don't Save, 2 = Cancel
  } catch (err) {
    console.error('IPC app:confirm-discard error:', err);
    return 1; // On error, proceed as "Don't Save"
  }
});

ipcMain.handle('app:set-title', (event, { title }) => {
  if (mainWindow) {
    mainWindow.setTitle(title);
  }
});

// Renderer reports whether the document has unsaved changes (used on window close)
ipcMain.on('app:dirty-state', (event, data) => {
  const { dirty, fileName } = data || {};
  rendererDirty = !!dirty;
  if (fileName) rendererFileName = fileName;
});

// Result of a renderer-side save triggered while closing the window
ipcMain.on('app:save-for-close-result', (event, data) => {
  const { id, success } = data || {};
  const resolve = pendingCloseSaves.get(id);
  if (resolve) {
    pendingCloseSaves.delete(id);
    resolve(!!success);
  }
});

function requestRendererSave() {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      resolve(false);
      return;
    }

    const id = ++closeSaveRequestId;
    pendingCloseSaves.set(id, resolve);
    mainWindow.webContents.send('app:save-for-close', id);

    setTimeout(() => {
      if (pendingCloseSaves.has(id)) {
        pendingCloseSaves.delete(id);
        resolve(false);
      }
    }, 30000);
  });
}

// Windows registry helper for "Open with"
function registerWindowsFileAssociation() {
  const exePath = process.execPath;
  const regContent = `Windows Registry Editor Version 5.00

[HKEY_CURRENT_USER\\Software\\Classes\\.md]
@="MarkdownTwin.Document"

[HKEY_CURRENT_USER\\Software\\Classes\\.markdown]
@="MarkdownTwin.Document"

[HKEY_CURRENT_USER\\Software\\Classes\\MarkdownTwin.Document]
@="Markdown Document"

[HKEY_CURRENT_USER\\Software\\Classes\\MarkdownTwin.Document\\DefaultIcon]
@="${exePath.replace(/\\/g, '\\\\')},0"

[HKEY_CURRENT_USER\\Software\\Classes\\MarkdownTwin.Document\\shell]
@="open"

[HKEY_CURRENT_USER\\Software\\Classes\\MarkdownTwin.Document\\shell\\open]
@="Open with Markdown Twin"

[HKEY_CURRENT_USER\\Software\\Classes\\MarkdownTwin.Document\\shell\\open\\command]
@="\\"${exePath.replace(/\\/g, '\\\\')}\\" \\"%1\\""
`;

  const regPath = path.join(app.getPath('userData'), 'register-md-association.reg');
  fs.writeFileSync(regPath, regContent, 'utf-8');

  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Register "Open with" Association',
    message: 'Registry configuration script created successfully!',
    detail: `A registry registration script has been generated at:\n${regPath}\n\nWould you like to open its folder and run it to set Markdown Twin as an "Open with" option for .md files?`,
    buttons: ['Open Folder & Show File', 'OK']
  }).then(res => {
    if (res.response === 0) {
      shell.showItemInFolder(regPath);
    }
  });
}

ipcMain.handle('app:register-association', () => {
  registerWindowsFileAssociation();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
