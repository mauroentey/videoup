const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const APP_NAME = 'VideoUp';
const WINDOW_STATE_FILE = 'window-state.json';
const DEFAULT_URL = 'about:blank';
const STREAMING_PARTITION = 'persist:videoup-streaming';
const TRUSTED_STREAMING_HOSTS = [
  'netflix.com',
  'nflxvideo.net',
  'nflximg.net',
  'nflxext.com',
  'max.com',
  'hbomax.com',
  'disneyplus.com',
  'disney-plus.net'
];
const DRM_BROWSER_CANDIDATES = [
  {
    id: 'edge',
    name: 'Microsoft Edge',
    paths: [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ]
  },
  {
    id: 'chrome',
    name: 'Google Chrome',
    paths: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
  }
];

let mainWindow;
let isRebuildingWindow = false;
let playbackRetuneTimers = [];
let playbackRetuneInterval = null;

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function getStatePath() {
  return path.join(app.getPath('userData'), WINDOW_STATE_FILE);
}

function getDefaultState() {
  return {
    settingsVersion: 3,
    bounds: {
      width: 680,
      height: 260
    },
    playerAlwaysOnTop: false,
    playerBorderless: true,
    frame: true,
    theaterMode: false,
    lastUrl: ''
  };
}

function loadState() {
  try {
    const raw = fs.readFileSync(getStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    const parsedVersion = parsed.settingsVersion || 0;
    const state = {
      ...getDefaultState(),
      ...parsed
    };

    if (parsedVersion < 3) {
      state.playerAlwaysOnTop = false;
      state.settingsVersion = 3;
    }

    return state;
  } catch {
    return getDefaultState();
  }
}

function saveState(nextState) {
  const currentState = loadState();
  const mergedState = {
    ...currentState,
    ...nextState,
    bounds: {
      ...currentState.bounds,
      ...(nextState.bounds || {})
    }
  };

  fs.mkdirSync(path.dirname(getStatePath()), { recursive: true });
  fs.writeFileSync(getStatePath(), JSON.stringify(mergedState, null, 2));
}

function appendLauncherLog(entry) {
  try {
    const logPath = path.join(app.getPath('userData'), 'launcher.log');
    const line = `${new Date().toISOString()} ${JSON.stringify(entry)}\n`;
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, line, 'utf8');
  } catch {
    // Logging is best-effort only.
  }
}

function getPowerShellExecutable() {
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    path.join(systemRoot, 'Sysnative', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    'powershell.exe'
  ];

  return candidates.find((candidate) => candidate === 'powershell.exe' || fs.existsSync(candidate)) || 'powershell.exe';
}

function writeTempPowerShellScript(scriptBody) {
  const tempDir = path.join(app.getPath('userData'), 'tmp');
  fs.mkdirSync(tempDir, { recursive: true });
  const scriptPath = path.join(tempDir, `window-tune-${Date.now()}-${Math.random().toString(16).slice(2)}.ps1`);
  fs.writeFileSync(scriptPath, scriptBody, 'utf8');
  return scriptPath;
}

function runPowerShellScript(scriptBody, metadata = {}) {
  const executable = getPowerShellExecutable();
  const scriptPath = writeTempPowerShellScript(scriptBody);

  const cleanup = () => {
    try {
      fs.rmSync(scriptPath, { force: true });
    } catch {
      // Best-effort cleanup only.
    }
  };

  try {
    const child = spawn(executable, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.once('error', (error) => {
      appendLauncherLog({
        event: 'powershell-error',
        executable,
        scriptPath,
        message: error.message,
        ...metadata
      });
      cleanup();
    });

    child.once('close', (code, signal) => {
      appendLauncherLog({
        event: 'powershell-close',
        executable,
        scriptPath,
        code,
        signal,
        stdout: stdout.trim() || undefined,
        stderr: stderr.trim() || undefined,
        ...metadata
      });
      cleanup();
    });

    return true;
  } catch (error) {
    appendLauncherLog({
      event: 'powershell-exception',
      executable,
      scriptPath,
      message: error.message,
      ...metadata
    });
    cleanup();
    return false;
  }
}

function buildUserAgent() {
  const chromeVersion = process.versions.chrome;
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

function getPlaybackSettings(state = loadState()) {
  return {
    alwaysOnTop: state.playerAlwaysOnTop === true,
    borderless: state.playerBorderless !== false
  };
}

function findAvailableDrmBrowser() {
  for (const browser of DRM_BROWSER_CANDIDATES) {
    const browserPath = browser.paths.find((candidate) => fs.existsSync(candidate));

    if (browserPath) {
      return {
        ...browser,
        path: browserPath
      };
    }
  }

  return null;
}

function escapeForPowerShell(value) {
  return String(value).replace(/'/g, "''");
}

function buildWindowTuningScript({ processName, profileDir, bounds, alwaysOnTop, borderless, logPath, applyBounds }) {
  const left = Number.isFinite(bounds?.x) ? bounds.x : 80;
  const top = Number.isFinite(bounds?.y) ? bounds.y : 80;
  const width = Math.max(900, Math.trunc(bounds?.width || 1280));
  const height = Math.max(620, Math.trunc(bounds?.height || 720));

  return `
$ErrorActionPreference = 'Stop'

$processName = '${escapeForPowerShell(processName)}'
$profileDir = '${escapeForPowerShell(profileDir)}'
$logPath = '${escapeForPowerShell(logPath)}'
$left = ${left}
$top = ${top}
$width = ${width}
$height = ${height}
$alwaysOnTop = ${alwaysOnTop ? '$true' : '$false'}
$borderless = ${borderless ? '$true' : '$false'}
$applyBounds = ${applyBounds ? '$true' : '$false'}

function Write-OnTopLog([psobject]$payload) {
  try {
    $line = (Get-Date).ToUniversalTime().ToString('o') + ' ' + ($payload | ConvertTo-Json -Compress -Depth 6)
    Add-Content -Path $logPath -Value $line
  } catch {
    # Logging is best-effort only.
  }
}

try {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
namespace OnTopNative {
  public static class User32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll", SetLastError = true, EntryPoint = "GetWindowLongPtrW")]
    public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", SetLastError = true, EntryPoint = "SetWindowLongPtrW")]
    public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
  }
}
"@

$SWP_SHOWWINDOW = 0x0040
$SWP_FRAMECHANGED = 0x0020
$SWP_NOACTIVATE = 0x0010
$SWP_NOSIZE = 0x0001
$SWP_NOMOVE = 0x0002
$GWL_STYLE = -16
$WS_CAPTION = 0x00C00000
$WS_MINIMIZEBOX = 0x00020000
$HWND_TOPMOST = [IntPtr](-1)
$HWND_NOTOPMOST = [IntPtr](-2)
$matchedPids = @()
$adjustedHandles = @()
$windowSnapshots = @()

for ($index = 0; $index -lt 80; $index++) {
  $candidates = Get-CimInstance Win32_Process -Filter ("Name = '" + $processName + "'") -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like ("*" + $profileDir + "*") }

  $matchedPids = @($candidates | ForEach-Object { [uint32]$_.ProcessId })
  $windowHandles = New-Object 'System.Collections.Generic.List[System.IntPtr]'

  if ($matchedPids.Count -gt 0) {
    $callback = [OnTopNative.User32+EnumWindowsProc]{
      param([IntPtr]$hWnd, [IntPtr]$lParam)

      $windowPid = 0
      [void][OnTopNative.User32]::GetWindowThreadProcessId($hWnd, [ref]$windowPid)
      $titleLength = [OnTopNative.User32]::GetWindowTextLength($hWnd)
      $titleBuilder = New-Object System.Text.StringBuilder ([Math]::Max($titleLength + 1, 256))
      [void][OnTopNative.User32]::GetWindowText($hWnd, $titleBuilder, $titleBuilder.Capacity)
      $classBuilder = New-Object System.Text.StringBuilder 256
      [void][OnTopNative.User32]::GetClassName($hWnd, $classBuilder, $classBuilder.Capacity)
      $title = $titleBuilder.ToString()
      $className = $classBuilder.ToString()
      $isVisible = [OnTopNative.User32]::IsWindowVisible($hWnd)

      if ($matchedPids -contains [uint32]$windowPid) {
        $windowSnapshots += [pscustomobject]@{
          handle = $hWnd.ToInt64()
          pid = [uint32]$windowPid
          title = $title
          className = $className
          visible = $isVisible
        }
      }

      if ($matchedPids -contains [uint32]$windowPid -and $isVisible -and -not [string]::IsNullOrWhiteSpace($title)) {
        $windowHandles.Add($hWnd)
      }

      return $true
    }

    [void][OnTopNative.User32]::EnumWindows($callback, [IntPtr]::Zero)
  }

  $adjusted = $false

  foreach ($handle in $windowHandles) {
    if ($borderless) {
      $style = [OnTopNative.User32]::GetWindowLongPtr($handle, $GWL_STYLE).ToInt64()
      $style = $style -band (-bnot $WS_CAPTION)
      $style = $style -bor $WS_MINIMIZEBOX
      [void][OnTopNative.User32]::SetWindowLongPtr($handle, $GWL_STYLE, [IntPtr]$style)
    }

    $insertAfter = if ($alwaysOnTop) { $HWND_TOPMOST } else { $HWND_NOTOPMOST }
    if ($alwaysOnTop) {
      [void][OnTopNative.User32]::SetWindowPos($handle, $HWND_TOPMOST, 0, 0, 0, 0, 0x0001 -bor 0x0002)
    }
    if ($applyBounds) {
      [void][OnTopNative.User32]::SetWindowPos(
        $handle,
        $insertAfter,
        $left,
        $top,
        $width,
        $height,
        $SWP_SHOWWINDOW -bor $SWP_FRAMECHANGED -bor $SWP_NOACTIVATE
      )
    } else {
      [void][OnTopNative.User32]::SetWindowPos(
        $handle,
        $insertAfter,
        0,
        0,
        0,
        0,
        $SWP_SHOWWINDOW -bor $SWP_FRAMECHANGED -bor $SWP_NOACTIVATE -bor $SWP_NOMOVE -bor $SWP_NOSIZE
      )
    }
    if ($alwaysOnTop) {
      [void][OnTopNative.User32]::BringWindowToTop($handle)
      [void][OnTopNative.User32]::SetForegroundWindow($handle)
    }
    $adjustedHandles += $handle.ToInt64()
    $adjusted = $true
  }

  if ($adjusted) {
    break
  }

  Start-Sleep -Milliseconds 250
}

Write-OnTopLog([pscustomobject]@{
  event = 'window-tune-result'
  processName = $processName
  profileDir = $profileDir
  matchedPids = $matchedPids
  adjustedHandles = $adjustedHandles
  windows = $windowSnapshots
  alwaysOnTop = $alwaysOnTop
  borderless = $borderless
  applyBounds = $applyBounds
})
} catch {
  Write-OnTopLog([pscustomobject]@{
    event = 'window-tune-error'
    processName = $processName
    profileDir = $profileDir
    alwaysOnTop = $alwaysOnTop
    borderless = $borderless
    applyBounds = $applyBounds
    message = $_.Exception.Message
    stack = $_.ScriptStackTrace
  })
}
`;
}

function tunePlaybackWindows(browser, bounds, playbackSettings, options = {}) {
  const profileDir = path.join(app.getPath('userData'), `drm-profile-${browser.id}`);
  const processName = path.basename(browser.path);
  const logPath = path.join(app.getPath('userData'), 'launcher.log');
  const applyBounds = options.applyBounds !== false;
  const command = buildWindowTuningScript({
    processName,
    profileDir,
    bounds,
    alwaysOnTop: playbackSettings.alwaysOnTop,
    borderless: playbackSettings.borderless,
    logPath,
    applyBounds
  });
  appendLauncherLog({
    event: 'window-tune',
    browser: browser.id,
    profileDir,
    processName,
    playbackSettings,
    applyBounds
  });

  runPowerShellScript(command, {
    browser: browser.id,
    processName
  });
}

function clearPlaybackRetuneTimers() {
  for (const timer of playbackRetuneTimers) {
    clearTimeout(timer);
  }

  playbackRetuneTimers = [];
}

function clearPlaybackRetuneInterval() {
  if (playbackRetuneInterval) {
    clearInterval(playbackRetuneInterval);
    playbackRetuneInterval = null;
  }
}

function syncPlaybackRetuneInterval(browser, bounds, playbackSettings) {
  clearPlaybackRetuneInterval();

  if (!browser || !playbackSettings.alwaysOnTop) {
    return;
  }

  playbackRetuneInterval = setInterval(() => {
    tunePlaybackWindows(browser, bounds, playbackSettings, { applyBounds: false });
  }, 15000);
}

function schedulePlaybackRetune(browser, bounds, playbackSettings) {
  clearPlaybackRetuneTimers();

  for (const delay of [0, 1500, 4000, 8000, 12000]) {
    const timer = setTimeout(() => {
      tunePlaybackWindows(browser, bounds, playbackSettings);
    }, delay);

    playbackRetuneTimers.push(timer);
  }

  syncPlaybackRetuneInterval(browser, bounds, playbackSettings);
}

function launchDrmBrowser(targetUrl) {
  const browser = findAvailableDrmBrowser();

  if (!browser) {
    throw new Error('No se encontro Microsoft Edge ni Google Chrome instalados.');
  }

  const state = loadState();
  const bounds = mainWindow ? mainWindow.getBounds() : state.bounds;
  const profileDir = path.join(app.getPath('userData'), `drm-profile-${browser.id}`);
  const playbackSettings = getPlaybackSettings(state);
  const args = [
    '--new-window',
    `--app=${targetUrl}`,
    `--user-data-dir=${profileDir}`,
    `--window-position=${Number.isFinite(bounds?.x) ? bounds.x : 80},${Number.isFinite(bounds?.y) ? bounds.y : 80}`,
    `--window-size=${Math.max(900, Math.trunc(bounds?.width || 1280))},${Math.max(620, Math.trunc(bounds?.height || 720))}`
  ];

  fs.mkdirSync(profileDir, { recursive: true });

  appendLauncherLog({
    event: 'launch-request',
    browser: browser.id,
    browserPath: browser.path,
    profileDir,
    targetUrl,
    args
  });

  const child = spawn(browser.path, args, {
    detached: true,
    stdio: 'ignore'
  });

  if (!child.pid) {
    throw new Error(`No se pudo iniciar ${browser.name}.`);
  }

  child.once('error', (error) => {
    appendLauncherLog({
      event: 'launch-error',
      browser: browser.id,
      targetUrl,
      message: error.message
    });
  });

  child.unref();

  appendLauncherLog({
    event: 'launch-started',
    browser: browser.id,
    targetUrl,
    pid: child.pid,
    profileDir
  });

  schedulePlaybackRetune(browser, bounds, playbackSettings);

  return browser;
}

function applyPlaybackSettingsToOpenWindows() {
  const browser = findAvailableDrmBrowser();

  if (!browser) {
    return null;
  }

  const state = loadState();
  const bounds = mainWindow ? mainWindow.getBounds() : state.bounds;
  const playbackSettings = getPlaybackSettings(state);
  schedulePlaybackRetune(browser, bounds, playbackSettings);

  return {
    browser: {
      id: browser.id,
      name: browser.name
    },
    playbackSettings
  };
}

function resetDrmProfiles() {
  const removed = [];
  const failed = [];

  for (const browser of DRM_BROWSER_CANDIDATES) {
    const profileDir = path.join(app.getPath('userData'), `drm-profile-${browser.id}`);

    if (!fs.existsSync(profileDir)) {
      continue;
    }

    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
      removed.push({
        browser: browser.id,
        profileDir
      });
    } catch (error) {
      failed.push({
        browser: browser.id,
        profileDir,
        message: error.message
      });
    }
  }

  appendLauncherLog({
    event: 'profiles-reset',
    removed,
    failed
  });

  return {
    removed,
    failed
  };
}

function isTrustedStreamingOrigin(rawUrl) {
  try {
    const { hostname, protocol } = new URL(rawUrl);

    if (protocol !== 'https:') {
      return false;
    }

    return TRUSTED_STREAMING_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

function configureStreamingSession() {
  const streamingSession = session.fromPartition(STREAMING_PARTITION);

  streamingSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (!isTrustedStreamingOrigin(requestingOrigin)) {
      return false;
    }

    if (permission === 'fullscreen' || permission === 'mediaKeySystem') {
      return true;
    }

    if (permission === 'notifications' || permission === 'openExternal') {
      return false;
    }

    return true;
  });

  streamingSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const currentUrl = webContents?.getURL?.() || '';

    if (!isTrustedStreamingOrigin(currentUrl)) {
      callback(false);
      return;
    }

    if (permission === 'notifications' || permission === 'openExternal') {
      callback(false);
      return;
    }

    callback(true);
  });
}

function createPopupWindow(targetUrl, targetSession) {
  const popup = new BrowserWindow({
    width: 1000,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    title: `${APP_NAME} Login`,
    autoHideMenuBar: true,
    backgroundColor: '#0b1120',
    parent: mainWindow || undefined,
    alwaysOnTop: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      session: targetSession
    }
  });

  popup.setMenuBarVisibility(false);
  popup.loadURL(targetUrl, { userAgent: buildUserAgent() });
}

function attachGuestHandlers() {
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') {
      return;
    }

    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) {
        createPopupWindow(url, contents.session);
      } else {
        shell.openExternal(url);
      }

      return { action: 'deny' };
    });
  });
}

function createMainWindow() {
  const state = loadState();
  const bounds = state.bounds || {};

  mainWindow = new BrowserWindow({
    width: Math.min(bounds.width || 680, 820),
    height: Math.min(bounds.height || 260, 340),
    x: Number.isFinite(bounds.x) ? bounds.x : undefined,
    y: Number.isFinite(bounds.y) ? bounds.y : undefined,
    minWidth: 560,
    minHeight: 220,
    frame: true,
    title: APP_NAME,
    icon: path.join(__dirname, '..', 'assets', 'videoup.ico'),
    backgroundColor: '#020617',
    autoHideMenuBar: true,
    alwaysOnTop: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('close', () => {
    if (!mainWindow) {
      return;
    }

    const isMaximized = mainWindow.isMaximized();
    const nextBounds = isMaximized ? loadState().bounds : mainWindow.getBounds();

    saveState({
      bounds: nextBounds
    });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function rebuildWindow({ currentUrl, theaterMode } = {}) {
  if (!mainWindow) {
    createMainWindow();
    return;
  }

  const existingBounds = mainWindow.getBounds();
  const previousState = loadState();

  saveState({
    bounds: existingBounds,
    lastUrl: currentUrl || previousState.lastUrl,
    theaterMode: typeof theaterMode === 'boolean' ? theaterMode : previousState.theaterMode
  });

  isRebuildingWindow = true;
  mainWindow.once('closed', () => {
    createMainWindow();
    isRebuildingWindow = false;
  });
  mainWindow.destroy();
}

app.whenReady().then(() => {
  configureStreamingSession();
  attachGuestHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (isRebuildingWindow) {
    return;
  }

  clearPlaybackRetuneTimers();
  clearPlaybackRetuneInterval();

  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('window:get-state', () => {
  const drmBrowser = findAvailableDrmBrowser();
  const playbackSettings = getPlaybackSettings();

  return {
    ...loadState(),
    userAgent: buildUserAgent(),
    playerAlwaysOnTop: playbackSettings.alwaysOnTop,
    playerBorderless: playbackSettings.borderless,
    drmBrowser: drmBrowser
      ? {
          id: drmBrowser.id,
          name: drmBrowser.name
        }
      : null
  };
});

ipcMain.handle('window:set-player-always-on-top', (_event, enabled) => {
  saveState({ playerAlwaysOnTop: Boolean(enabled) });
  const result = applyPlaybackSettingsToOpenWindows();
  return {
    ...loadState(),
    appliedToBrowser: result?.browser || null
  };
});

ipcMain.handle('window:set-player-borderless', (_event, enabled) => {
  saveState({ playerBorderless: Boolean(enabled) });
  const result = applyPlaybackSettingsToOpenWindows();
  return {
    ...loadState(),
    appliedToBrowser: result?.browser || null
  };
});

ipcMain.handle('window:toggle-frame', (_event, payload = {}) => {
  const previousState = loadState();
  saveState({
    frame: !previousState.frame,
    lastUrl: payload.currentUrl || previousState.lastUrl,
    theaterMode: typeof payload.theaterMode === 'boolean' ? payload.theaterMode : previousState.theaterMode
  });
  rebuildWindow(payload);
  return loadState();
});

ipcMain.handle('window:set-last-url', (_event, currentUrl) => {
  if (typeof currentUrl === 'string' && currentUrl.trim()) {
    saveState({ lastUrl: currentUrl.trim() });
  }

  return loadState();
});

ipcMain.handle('window:open-external', (_event, targetUrl) => {
  if (typeof targetUrl === 'string' && targetUrl.trim()) {
    shell.openExternal(targetUrl);
  }
});

ipcMain.handle('drm:open-player', (_event, targetUrl) => {
  if (typeof targetUrl !== 'string' || !targetUrl.trim()) {
    throw new Error('URL invalida para modo DRM.');
  }

  const browser = launchDrmBrowser(targetUrl.trim());
  return {
    ok: true,
    browser: {
      id: browser.id,
      name: browser.name
    }
  };
});

ipcMain.handle('drm:reset-profiles', () => {
  return resetDrmProfiles();
});
