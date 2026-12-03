param([uint32]$ExpectedPid, [long]$ExpectedHwnd, [switch]$ExplorerFolderOnly)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class WindowClose {
  const uint WM_SYSCOMMAND = 0x0112;
  const uint SC_CLOSE = 0xF060;

  [DllImport("user32.dll")]
  static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wParam, IntPtr lParam);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetClassName(IntPtr hwnd, StringBuilder className, int maxCount);

  public static int Request(long expectedHwnd, uint expectedPid, bool explorerFolderOnly) {
    var hwnd = GetForegroundWindow();
    if (hwnd == IntPtr.Zero || hwnd.ToInt64() != expectedHwnd) return 3;

    uint actualPid;
    if (GetWindowThreadProcessId(hwnd, out actualPid) == 0 || actualPid != expectedPid) return 3;

    if (explorerFolderOnly) {
      var className = new StringBuilder(256);
      if (GetClassName(hwnd, className, className.Capacity) == 0) return 3;
      string windowClass = className.ToString();
      if (windowClass != "CabinetWClass" && windowClass != "ExploreWClass") return 4;
    }

    // Use the same system command as the title bar's X and let the app handle unsaved work.
    return PostMessage(hwnd, WM_SYSCOMMAND, new UIntPtr(SC_CLOSE), IntPtr.Zero) ? 0 : 1;
  }
}
'@

exit ([WindowClose]::Request($ExpectedHwnd, $ExpectedPid, $ExplorerFolderOnly.IsPresent))
