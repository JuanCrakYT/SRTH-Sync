'use strict';
// Operating-system notifications (Windows toast, macOS notification centre, Linux notify-send).
// Text is passed through environment variables / arguments, never interpolated into a script.
const cp = require('child_process');
const vscode = require('vscode');

const mode = () => vscode.workspace.getConfiguration('srth').get('notifications.os', 'unfocused');

const PS = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text id="1"></text><text id="2"></text></binding></visual></toast>')
$t = $xml.GetElementsByTagName('text')
$t.Item(0).AppendChild($xml.CreateTextNode($env:SRTH_TITLE)) | Out-Null
$t.Item(1).AppendChild($xml.CreateTextNode($env:SRTH_MSG)) | Out-Null
$id = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

function send(title, message) {
  const env = Object.assign({}, process.env, { SRTH_TITLE: String(title), SRTH_MSG: String(message) });
  const opts = { env, windowsHide: true, timeout: 15000 };
  const done = () => {};
  if (process.platform === 'win32') {
    cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], opts, done);
  } else if (process.platform === 'darwin') {
    cp.execFile('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', String(title), String(message)], opts, done);
  } else {
    cp.execFile('notify-send', ['--app-name=SRTH Sync', '--', String(title), String(message)], opts, done);
  }
}

/** Shows an OS notification according to `srth.notifications.os`: "unfocused" (default: only when VS Code is not the active window), "always" or "off". */
function notify(title, message) {
  try {
    const m = mode();
    if (m === 'off') return false;
    if (m !== 'always' && vscode.window.state && vscode.window.state.focused) return false;
    send(title, message);
    return true;
  } catch (e) { return false; }
}

module.exports = { notify, send };
