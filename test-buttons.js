const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const os = require('os');

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.setPath('userData', path.join(os.tmpdir(), 'md-twin-test-user-data-2'));

// Load main.js logic or create window
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true
    }
  });

  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    console.log(`[RENDERER LOG ${level}] ${message} (${sourceId}:${line})`);
  });

  await win.loadFile(path.join(__dirname, 'src', 'index.html'));

  const info = await win.webContents.executeJavaScript(`
    ({
      hasElectronAPI: !!window.electronAPI,
      electronAPIKeys: window.electronAPI ? Object.keys(window.electronAPI) : [],
      hasBtnNew: !!document.getElementById('btnNew'),
      hasBtnOpen: !!document.getElementById('btnOpen'),
      hasBtnSave: !!document.getElementById('btnSave'),
      btnOpenOnclick: typeof document.getElementById('btnOpen').onclick,
      btnSaveOnclick: typeof document.getElementById('btnSave').onclick,
    })
  `);

  console.log('DOM & API Status:', JSON.stringify(info, null, 2));

  // Now test calling window.electronAPI.openFile()
  try {
    const testResult = await win.webContents.executeJavaScript(`
      (async () => {
        try {
          console.log('Testing window.electronAPI.openFile...');
          // Don't wait for actual user click on dialog, just check if function exists and is callable
          return {
            openFileType: typeof window.electronAPI.openFile,
            saveFileType: typeof window.electronAPI.saveFile,
            saveAsType: typeof window.electronAPI.saveFileAs,
            exportHtmlType: typeof window.electronAPI.exportHtml
          };
        } catch (e) {
          return { error: e.message, stack: e.stack };
        }
      })()
    `);
    const fs = require('fs');
  fs.writeFileSync(path.join(__dirname, 'buttons-result.json'), JSON.stringify({ info, testResult }, null, 2), 'utf8');
  } catch (err) {
    console.error('JS execution error:', err);
  }

  app.exit(0);
});
