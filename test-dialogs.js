const { app, BrowserWindow, dialog } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  try {
    console.log('Testing dialog.showOpenDialog exists:', typeof dialog.showOpenDialog);
    console.log('Testing dialog.showSaveDialog exists:', typeof dialog.showSaveDialog);
  } catch (e) {
    console.error('Error testing dialogs:', e);
  }
  app.exit(0);
});
