const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let server;

function allowed(url) {
  try {
    return new URL(url).hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

async function open() {
  const { start } = await import(pathToFileURL(path.join(__dirname, "server.mjs")).href);
  server = await start();
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: "TradeGrade",
    backgroundColor: "#0b1018",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!allowed(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!allowed(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  await win.loadURL(`http://127.0.0.1:${server.port}/`);
}

app.whenReady().then(open);
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});
app.on("window-all-closed", () => {
  server?.close();
  app.quit();
});
