# Answers one real native dialog of the app under test (used by e2e/native.cjs, #17).
# Tauri 2 freezes its IPC bridge in the page, so the dialogs can't be stubbed there; this answers
# the real Windows dialog instead.
#   ML_PID   process id of the app (the dialog belongs to it)
#   ML_KIND  open: file/folder picker; ML_VALUE is the full path to pick. The path goes into the
#                  picker's name box (control 1152 in the folder picker, the edit of combo 1148 in
#                  the file picker) and the OK button (id 1) is clicked: Win32 messages, because
#                  UI Automation does not expose those controls of the folder picker.
#            ask:  confirmation; clicks the first visible button that is not cancel/no/help
#                  (a TaskDialog: its buttons are Win32 buttons, not in the UI Automation tree).
# Keep this file ASCII: Windows PowerShell 5.1 reads a file without BOM as ANSI.
# Run with: powershell.exe -NoProfile -ExecutionPolicy Bypass -File native-dialog.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class MlWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  // First descendant window with this control id and class (null class: any).
  public static IntPtr Find(IntPtr root, int id, string cls) {
    IntPtr found = IntPtr.Zero;
    EnumChildWindows(root, (h, l) => {
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (GetDlgCtrlID(h) == id && (cls == null || c.ToString() == cls)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void SetText(IntPtr h, string text) { SendMessage(h, 0x000C, IntPtr.Zero, text); } // WM_SETTEXT
  public static void Click(IntPtr h) { SendMessage(h, 0x00F5, IntPtr.Zero, IntPtr.Zero); }            // BM_CLICK
  public static bool Visible(IntPtr h) { return IsWindowVisible(h); }
  // Visible push buttons (a TaskDialog's buttons are not in the UI Automation tree), as "hwnd|text".
  public static string[] Buttons(IntPtr root) {
    var r = new System.Collections.Generic.List<string>();
    EnumChildWindows(root, (h, l) => {
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() == "Button" && IsWindowVisible(h)) { var t = new StringBuilder(256); GetWindowText(h, t, 256); r.Add(h + "|" + t); }
      return true;
    }, IntPtr.Zero);
    return r.ToArray();
  }
}
"@
$A = [System.Windows.Automation.AutomationElement]
$Children = [System.Windows.Automation.TreeScope]::Children
$Desc = [System.Windows.Automation.TreeScope]::Descendants
function Prop($p, $v) { New-Object System.Windows.Automation.PropertyCondition($p, $v) }
function Both($a, $b) { New-Object System.Windows.Automation.AndCondition($a, $b) }

$appCond = Prop $A::ProcessIdProperty ([int]$env:ML_PID)
$dialogCond = Both $appCond (Prop $A::ClassNameProperty '#32770')
# UI Automation shows an owned (modal) dialog under its owner window, not under the desktop.
# Only visible dialogs count: the app keeps hidden #32770 windows around after a picker closes.
function Find-Dialog {
  $found = @($A::RootElement.FindAll($Children, $dialogCond))
  foreach ($w in $A::RootElement.FindAll($Children, $appCond)) { $found += @($w.FindAll($Children, $dialogCond)) }
  foreach ($d in $found) { if ([MlWin]::Visible([IntPtr]$d.Current.NativeWindowHandle)) { return $d } }
  return $null
}
$deadline = (Get-Date).AddSeconds(20)
$dlg = $null
while (-not $dlg -and (Get-Date) -lt $deadline) {
  $dlg = Find-Dialog
  if (-not $dlg) { Start-Sleep -Milliseconds 200 }
}
if (-not $dlg) { [Console]::Error.WriteLine('no native dialog appeared'); exit 2 }
Start-Sleep -Milliseconds 1000

$deadline = (Get-Date).AddSeconds(10)
$box = [IntPtr]::Zero; $ok = [IntPtr]::Zero; $name = $null; $hwnd = [IntPtr]::Zero
while ((Get-Date) -lt $deadline) {
  $d = Find-Dialog
  if ($d) { $hwnd = [IntPtr]$d.Current.NativeWindowHandle }
  if ($env:ML_KIND -eq 'open') {
    $box = [MlWin]::Find($hwnd, 1152, 'Edit')
    if ($box -eq [IntPtr]::Zero -or -not [MlWin]::Visible($box)) {
      $box = [MlWin]::Find($hwnd, 1148, 'Edit')  # file picker: the edit inside combo 1148 has id 1148 too

    }
    $ok = [MlWin]::Find($hwnd, 1, 'Button')
    if ($box -ne [IntPtr]::Zero -and $ok -ne [IntPtr]::Zero) { $name = 'OK'; break }
  } else {
    $pick = [MlWin]::Buttons($hwnd) |
      Where-Object { ($_ -split '\|', 2)[1].Replace('&', '') -notmatch '^(\u041E\u0442\u043C\u0435\u043D\u0430|Cancel|\u041D\u0435\u0442|No|\u0417\u0430\u043A\u0440\u044B\u0442\u044C|Close|Help|\u0421\u043F\u0440\u0430\u0432\u043A\u0430)?$' } |
      Select-Object -First 1
    if ($pick) { $ok = [IntPtr][long]($pick -split '\|', 2)[0]; $name = ($pick -split '\|', 2)[1]; break }
  }
  Start-Sleep -Milliseconds 250
}
if (-not $name) { [Console]::Error.WriteLine("nothing to answer in the dialog ($($env:ML_KIND)): " + (([MlWin]::Buttons($hwnd)) -join ', ')); exit 3 }
if ($env:ML_KIND -eq 'open') { [MlWin]::SetText($box, $env:ML_VALUE) }
[MlWin]::Click($ok)
$deadline = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $deadline) {
  if (-not (Find-Dialog)) { Write-Output "pressed $name"; exit 0 }
  Start-Sleep -Milliseconds 200
}
[Console]::Error.WriteLine("dialog still open after pressing $name")
exit 5
