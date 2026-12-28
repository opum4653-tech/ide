/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Persistent PowerShell STA worker script compiled once in memory on first boot:
 * - Win32 Per-Monitor DPI Awareness (`SetProcessDpiAwarenessContext(-4)`)
 * - Win32 `SendInput` (`MOUSEINPUT`, `KEYEVENTF_UNICODE` keyboard, virtual desk multi-monitor mapping)
 * - Windows UI Automation (`UIAutomationClient`) with `IsPassword` redaction bounds & pattern invocation
 * - Window enumeration, focus, bounds, hung detection (`IsHungAppWindow`), and WinRT OCR fallback.
 */
export const WINDOWS_STA_WORKER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class NinWin32 {
    public const int INPUT_MOUSE = 0;
    public const int INPUT_KEYBOARD = 1;
    public const uint MOUSEEVENTF_MOVE = 0x0001;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
    public const uint MOUSEEVENTF_HWHEEL = 0x1000;
    public const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;
    public const int SM_XVIRTUALSCREEN = 76;
    public const int SM_YVIRTUALSCREEN = 77;
    public const int SM_CXVIRTUALSCREEN = 78;
    public const int SM_CYVIRTUALSCREEN = 79;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData;
        public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk; public ushort wScan; public uint dwFlags;
        public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }

    [StructLayout(LayoutKind.Explicit)]
    public struct INPUTUNION {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public int type; public INPUTUNION u; }

    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
    [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    public static void InitDpi() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    }

    public static void MoveMousePhysical(int x, int y) {
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = Math.Max(2, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        int vh = Math.Max(2, GetSystemMetrics(SM_CYVIRTUALSCREEN));
        int dx = (int)Math.Round(((x - vx) * 65535.0) / (vw - 1));
        int dy = (int)Math.Round(((y - vy) * 65535.0) / (vh - 1));
        var inp = new INPUT[1];
        inp[0].type = INPUT_MOUSE;
        inp[0].u.mi = new MOUSEINPUT { dx = dx, dy = dy, dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK };
        SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void ClickPhysical(int x, int y, string button, int count) {
        MoveMousePhysical(x, y);
        uint down = MOUSEEVENTF_LEFTDOWN, up = MOUSEEVENTF_LEFTUP;
        if (button == "right") { down = MOUSEEVENTF_RIGHTDOWN; up = MOUSEEVENTF_RIGHTUP; }
        else if (button == "middle") { down = MOUSEEVENTF_MIDDLEDOWN; up = MOUSEEVENTF_MIDDLEUP; }
        int loops = Math.Max(1, Math.Min(3, count));
        for (int i = 0; i < loops; i++) {
            var clicks = new INPUT[2];
            clicks[0].type = INPUT_MOUSE; clicks[0].u.mi = new MOUSEINPUT { dwFlags = down };
            clicks[1].type = INPUT_MOUSE; clicks[1].u.mi = new MOUSEINPUT { dwFlags = up };
            SendInput(2, clicks, Marshal.SizeOf(typeof(INPUT)));
            System.Threading.Thread.Sleep(35);
        }
    }

    public static void WheelPhysical(int x, int y, int deltaY, int deltaX) {
        MoveMousePhysical(x, y);
        var list = new List<INPUT>();
        if (deltaY != 0) {
            var inp = new INPUT { type = INPUT_MOUSE };
            inp.u.mi = new MOUSEINPUT { dwFlags = MOUSEEVENTF_WHEEL, mouseData = unchecked((uint)deltaY) };
            list.Add(inp);
        }
        if (deltaX != 0) {
            var inp = new INPUT { type = INPUT_MOUSE };
            inp.u.mi = new MOUSEINPUT { dwFlags = MOUSEEVENTF_HWHEEL, mouseData = unchecked((uint)deltaX) };
            list.Add(inp);
        }
        if (list.Count > 0) SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TypeUnicode(string text) {
        if (string.IsNullOrEmpty(text)) return;
        var inputs = new List<INPUT>();
        foreach (char ch in text) {
            if (ch == '\r') continue;
            if (ch == '\n') {
                inputs.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wVk = 0x0D } } });
                inputs.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wVk = 0x0D, dwFlags = KEYEVENTF_KEYUP } } });
                continue;
            }
            inputs.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE } } });
            inputs.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } } });
        }
        if (inputs.Count > 0) SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    }

    public static void KeyCombo(ushort[] vks) {
        if (vks == null || vks.Length == 0) return;
        var list = new List<INPUT>();
        foreach (ushort vk in vks) {
            list.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wVk = vk } } });
        }
        for (int i = vks.Length - 1; i >= 0; i--) {
            list.Add(new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wVk = vks[i], dwFlags = KEYEVENTF_KEYUP } } });
        }
        SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

[NinWin32]::InitDpi()

$script:UiaNodeMap = @{}

function Resolve-Vk([string]$k) {
    $u = $k.Trim().ToUpperInvariant()
    switch ($u) {
        'CTRL' { return [uint16]0x11 }
        'CONTROL' { return [uint16]0x11 }
        'ALT' { return [uint16]0x12 }
        'MENU' { return [uint16]0x12 }
        'SHIFT' { return [uint16]0x10 }
        'WIN' { return [uint16]0x5B }
        'META' { return [uint16]0x5B }
        'ENTER' { return [uint16]0x0D }
        'RETURN' { return [uint16]0x0D }
        'TAB' { return [uint16]0x09 }
        'ESC' { return [uint16]0x1B }
        'ESCAPE' { return [uint16]0x1B }
        'SPACE' { return [uint16]0x20 }
        'BACKSPACE' { return [uint16]0x08 }
        'DELETE' { return [uint16]0x2E }
        'DEL' { return [uint16]0x2E }
        'HOME' { return [uint16]0x24 }
        'END' { return [uint16]0x23 }
        'PAGEUP' { return [uint16]0x21 }
        'PAGEDOWN' { return [uint16]0x22 }
        'LEFT' { return [uint16]0x25 }
        'UP' { return [uint16]0x26 }
        'RIGHT' { return [uint16]0x27 }
        'DOWN' { return [uint16]0x28 }
        default {
            if ($u -match '^F([1-9]|1[0-2])$') { return [uint16](0x6F + [int]$Matches[1]) }
            if ($u.Length -eq 1) { return [uint16][char]$u }
            return [uint16]0
        }
    }
}

function Get-WindowList {
    $fg = [NinWin32]::GetForegroundWindow()
    $out = New-Object System.Collections.ArrayList
    $cb = [NinWin32+EnumWindowsProc]{
        param([IntPtr]$hwnd, [IntPtr]$lParam)
        if (-not [NinWin32]::IsWindowVisible($hwnd)) { return $true }
        $sb = New-Object System.Text.StringBuilder 512
        [void][NinWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
        $title = $sb.ToString().Trim()
        if (-not $title) { return $true }
        $rect = New-Object NinWin32+RECT
        [void][NinWin32]::GetWindowRect($hwnd, [ref]$rect)
        $w = $rect.Right - $rect.Left
        $h = $rect.Bottom - $rect.Top
        if ($w -lt 20 -or $h -lt 20) { return $true }
        [uint32]$procId = 0
        [void][NinWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
        $pname = ""
        try { $pname = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName } catch {}
        [void]$out.Add(@{
            hwnd = ("0x" + $hwnd.ToInt64().ToString("x"))
            title = $title
            processName = $pname
            pid = [int]$procId
            bounds = @{ x = $rect.Left; y = $rect.Top; width = $w; height = $h }
            isMinimized = [NinWin32]::IsIconic($hwnd)
            isForeground = ($hwnd -eq $fg)
            isHung = [NinWin32]::IsHungAppWindow($hwnd)
        })
        return $true
    }
    [void][NinWin32]::EnumWindows($cb, [IntPtr]::Zero)
    return $out
}

function Walk-UiTree([string]$windowTitleHint) {
    $script:UiaNodeMap = @{}
    $root = $null
    if ($windowTitleHint) {
        $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $windowTitleHint)
        $root = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
    }
    if (-not $root) {
        $fg = [NinWin32]::GetForegroundWindow()
        if ($fg -ne [IntPtr]::Zero) {
            try { $root = [System.Windows.Automation.AutomationElement]::FromHandle($fg) } catch {}
        }
    }
    if (-not $root) { $root = [System.Windows.Automation.AutomationElement]::RootElement }

    $nodes = New-Object System.Collections.ArrayList
    $queue = New-Object System.Collections.Queue
    $queue.Enqueue(@{ el = $root; depth = 0; maxDepth = 5 })
    if (-not $windowTitleHint) {
        try {
            $trayCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, "Shell_TrayWnd")
            $trayRoot = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $trayCond)
            if ($trayRoot -and ($trayRoot -ne $root)) {
                $queue.Enqueue(@{ el = $trayRoot; depth = 0; maxDepth = 3 })
            }
        } catch {}
    }
    $idx = 0
    while ($queue.Count -gt 0 -and $nodes.Count -lt 90) {
        $cur = $queue.Dequeue()
        $el = $cur.el
        $depth = $cur.depth
        $maxDepth = if ($null -ne $cur.maxDepth) { [int]$cur.maxDepth } else { 5 }
        try {
            $rect = $el.Current.BoundingRectangle
            $isPwd = [bool]$el.Current.IsPassword
            $name = if ($isPwd) { "[REDACTED_PASSWORD]" } else { [string]$el.Current.Name }
            $ctrlType = [string]$el.Current.ControlType.ProgrammaticName
            $ctrlShort = $ctrlType.Replace("ControlType.", "")
            $autoId = [string]$el.Current.AutomationId
            $cls = [string]$el.Current.ClassName
            $offscreen = [bool]$el.Current.IsOffscreen
            $enabled = [bool]$el.Current.IsEnabled
            $patterns = @()
            try {
                foreach ($p in $el.GetSupportedPatterns()) {
                    $patterns += $p.ProgrammaticName.Replace("Identifiers.Pattern", "")
                }
            } catch {}
            $valPreview = $null
            if (-not $isPwd -and ($patterns -contains "Value")) {
                try {
                    $vp = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                    $v = [string]$vp.Current.Value
                    if ($v) { $valPreview = if ($v.Length -gt 120) { $v.Substring(0, 120) } else { $v } }
                } catch {}
            }
            $hasBox = (-not [double]::IsInfinity($rect.Width)) -and $rect.Width -gt 0 -and $rect.Height -gt 0
            if ($hasBox -and (-not $offscreen) -and ($name -or $autoId -or $isPwd -or ($patterns.Count -gt 0))) {
                $idx++
                $refId = "e" + $idx
                $script:UiaNodeMap[$refId] = $el
                [void]$nodes.Add(@{
                    refId = $refId
                    name = $name
                    controlType = $ctrlShort
                    automationId = $autoId
                    className = $cls
                    bounds = @{ x = [int]$rect.X; y = [int]$rect.Y; width = [int]$rect.Width; height = [int]$rect.Height }
                    isEnabled = $enabled
                    isOffscreen = $offscreen
                    isPassword = $isPwd
                    valuePreview = $valPreview
                    patterns = $patterns
                })
            }
            if ($depth -lt $maxDepth) {
                $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
                $child = $walker.GetFirstChild($el)
                $sibCount = 0
                while ($child -ne $null -and $sibCount -lt 36) {
                    $queue.Enqueue(@{ el = $child; depth = ($depth + 1); maxDepth = $maxDepth })
                    $child = $walker.GetNextSibling($child)
                    $sibCount++
                }
            }
        } catch {}
    }
    return $nodes
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if (-not $line.Trim()) { continue }
    $req = $null
    try {
        $req = $line | ConvertFrom-Json
        $op = [string]$req.op
        $res = $null
        switch ($op) {
            "ping" { $res = @{ ok = $true } }
            "inspectUi" {
                $wins = Get-WindowList
                $nodes = if ($req.includeUiTree -ne $false) { Walk-UiTree ([string]$req.windowTitle) } else { @() }
                $res = @{ ok = $true; windows = $wins; uiNodes = $nodes }
            }
            "click" {
                $cnt = if ($null -ne $req.clickCount) { [int]$req.clickCount } else { 1 }
                [NinWin32]::ClickPhysical([int]$req.x, [int]$req.y, [string]$req.button, $cnt)
                $res = @{ ok = $true }
            }
            "move" {
                [NinWin32]::MoveMousePhysical([int]$req.x, [int]$req.y)
                $res = @{ ok = $true }
            }
            "drag" {
                [NinWin32]::MoveMousePhysical([int]$req.fromX, [int]$req.fromY)
                $down = New-Object 'NinWin32+INPUT[]' 1
                $down[0].type = [NinWin32]::INPUT_MOUSE
                $down[0].u.mi = New-Object NinWin32+MOUSEINPUT -Property @{ dwFlags = [NinWin32]::MOUSEEVENTF_LEFTDOWN }
                [void][NinWin32]::SendInput(1, $down, [System.Runtime.InteropServices.Marshal]::SizeOf([type][NinWin32+INPUT]))
                Start-Sleep -Milliseconds 60
                [NinWin32]::MoveMousePhysical([int]$req.toX, [int]$req.toY)
                Start-Sleep -Milliseconds 60
                $up = New-Object 'NinWin32+INPUT[]' 1
                $up[0].type = [NinWin32]::INPUT_MOUSE
                $up[0].u.mi = New-Object NinWin32+MOUSEINPUT -Property @{ dwFlags = [NinWin32]::MOUSEEVENTF_LEFTUP }
                [void][NinWin32]::SendInput(1, $up, [System.Runtime.InteropServices.Marshal]::SizeOf([type][NinWin32+INPUT]))
                $res = @{ ok = $true }
            }
            "scroll" {
                $dx = if ($null -ne $req.deltaX) { [int]$req.deltaX } else { 0 }
                [NinWin32]::WheelPhysical([int]$req.x, [int]$req.y, [int]$req.deltaY, $dx)
                $res = @{ ok = $true }
            }
            "type" {
                [NinWin32]::TypeUnicode([string]$req.text)
                if ($req.pressEnter -eq $true) {
                    [NinWin32]::KeyCombo([uint16[]]@(0x0D))
                }
                $res = @{ ok = $true }
            }
            "key" {
                $vks = @()
                foreach ($k in $req.keys) {
                    $vk = Resolve-Vk ([string]$k)
                    if ($vk -ne 0) { $vks += $vk }
                }
                [NinWin32]::KeyCombo([uint16[]]$vks)
                $res = @{ ok = $true }
            }
            "uiaInvoke" {
                $el = $null
                if ($req.refId -and $script:UiaNodeMap.ContainsKey([string]$req.refId)) {
                    $el = $script:UiaNodeMap[[string]$req.refId]
                } elseif ($req.automationId) {
                    $c = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, [string]$req.automationId)
                    $el = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Subtree, $c)
                } elseif ($req.name) {
                    $c = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, [string]$req.name)
                    $el = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Subtree, $c)
                }
                if (-not $el) { throw "Target UIA element not found" }
                $invoked = $false
                if ($null -ne $req.value) {
                    try {
                        $vp = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                        $vp.SetValue([string]$req.value)
                        $invoked = $true
                    } catch {}
                }
                if (-not $invoked) {
                    try {
                        $ip = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
                        $ip.Invoke()
                        $invoked = $true
                    } catch {}
                }
                if (-not $invoked) {
                    try {
                        $tp = $el.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
                        $tp.Toggle()
                        $invoked = $true
                    } catch {}
                }
                if (-not $invoked) {
                    try {
                        $sp = $el.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                        $sp.Select()
                        $invoked = $true
                    } catch {}
                }
                if (-not $invoked) {
                    $rect = $el.Current.BoundingRectangle
                    [NinWin32]::ClickPhysical([int]($rect.X + $rect.Width / 2), [int]($rect.Y + $rect.Height / 2), "left", 1)
                }
                $res = @{ ok = $true; detail = "UIA interaction applied" }
            }
            "focusWindow" {
                if ($req.launchApp) {
                    if ($req.args -and $req.args.Count -gt 0) {
                        Start-Process -FilePath ([string]$req.launchApp) -ArgumentList ([string[]]$req.args)
                    } else {
                        Start-Process -FilePath ([string]$req.launchApp)
                    }
                    Start-Sleep -Milliseconds 850
                }
                $wins = Get-WindowList
                $target = $null
                if ($req.hwnd) {
                    $target = $wins | Where-Object { $_.hwnd -eq [string]$req.hwnd } | Select-Object -First 1
                } elseif ($req.title) {
                    $needle = ([string]$req.title).ToLowerInvariant()
                    $target = $wins | Where-Object { $_.title.ToLowerInvariant().Contains($needle) } | Select-Object -First 1
                } elseif ($req.processName) {
                    $needle = ([string]$req.processName).ToLowerInvariant()
                    $target = $wins | Where-Object { $_.processName.ToLowerInvariant() -eq $needle } | Select-Object -First 1
                }
                if ($target) {
                    $ptr = [IntPtr][Convert]::ToInt64($target.hwnd, 16)
                    if ($target.isMinimized) { [void][NinWin32]::ShowWindow($ptr, 9) }
                    [void][NinWin32]::SetForegroundWindow($ptr)
                }
                $res = @{ ok = $true; detail = if ($target) { "Focused window: $($target.title)" } else { "Launched/searched target" } }
            }
            "ocrBase64" {
                $bytes = [Convert]::FromBase64String([string]$req.base64)
                $ms = New-Object System.IO.MemoryStream(, $bytes)
                $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
                $decTask = [Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras).AsTask()
                $decTask.Wait()
                $sbmpTask = $decTask.Result.GetSoftwareBitmapAsync().AsTask()
                $sbmpTask.Wait()
                $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
                $linesOut = @()
                if ($engine) {
                    $ocrTask = $engine.RecognizeAsync($sbmpTask.Result).AsTask()
                    $ocrTask.Wait()
                    foreach ($ol in $ocrTask.Result.Lines) {
                        $r = $ol.Words[0].BoundingRect
                        $linesOut += @{ text = $ol.Text; bounds = @{ x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height } }
                    }
                }
                $ms.Dispose()
                $res = @{ ok = $true; ocrLines = $linesOut }
            }
            default { $res = @{ ok = $false; error = "Unknown helper op: $op" } }
        }
        [Console]::Out.WriteLine((@{ id = $req.id; payload = $res } | ConvertTo-Json -Depth 8 -Compress))
    } catch {
        $errId = if ($req) { $req.id } else { "" }
        [Console]::Out.WriteLine((@{ id = $errId; payload = @{ ok = $false; error = $_.Exception.Message } } | ConvertTo-Json -Compress))
    }
}
`;
