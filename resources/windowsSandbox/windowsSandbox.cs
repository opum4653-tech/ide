// Copyright (c) NinIDE Corporation. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;

namespace App.WindowsSandbox
{
    internal static class Program
    {
        private const uint TOKEN_ALL_ACCESS = 0xF01FF;
        private const uint DISABLE_MAX_PRIVILEGE = 0x1;
        private const uint SE_GROUP_LOGON_ID = 0xC0000000;
        private const int TokenGroups = 2;

        private const uint CREATE_SUSPENDED = 0x00000004;
        private const uint DETACHED_PROCESS = 0x00000008;
        private const uint CREATE_NO_WINDOW = 0x08000000;
        private const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
        private const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
        private const int PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES = 0x00020009;

        private const int JobObjectBasicAccountingInformation = 1;
        private const int JobObjectBasicUIRestrictions = 4;
        private const int JobObjectExtendedLimitInformation = 9;
        private const uint JOB_OBJECT_LIMIT_PROCESS_TIME = 0x00000001;
        private const uint JOB_OBJECT_LIMIT_JOB_TIME = 0x00000004;
        private const uint JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x00000008;
        private const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100;
        private const uint JOB_OBJECT_LIMIT_JOB_MEMORY = 0x00000200;
        private const uint JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION = 0x00000400;
        private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
        private const uint WAIT_TIMEOUT = 0x00000102;
        private const uint JOB_OBJECT_UILIMIT_SAFE =
            0x00000002 | // READCLIPBOARD
            0x00000004 | // WRITECLIPBOARD
            0x00000008 | // SYSTEMPARAMETERS
            0x00000010 | // DISPLAYSETTINGS
            0x00000020 | // GLOBALATOMS
            0x00000080;  // EXITWINDOWS

        private const uint INFINITE = 0xFFFFFFFF;
        private const int STD_INPUT_HANDLE = -10;
        private const int STD_OUTPUT_HANDLE = -11;
        private const int STD_ERROR_HANDLE = -12;
        private const uint STARTF_USESTDHANDLES = 0x00000100;

        [StructLayout(LayoutKind.Sequential)]
        private struct SID_AND_ATTRIBUTES
        {
            public IntPtr Sid;
            public uint Attributes;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX;
            public int dwY;
            public int dwXSize;
            public int dwYSize;
            public int dwXCountChars;
            public int dwYCountChars;
            public int dwFillAttribute;
            public uint dwFlags;
            public short wShowWindow;
            public short cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SECURITY_CAPABILITIES
        {
            public IntPtr AppContainerSid;
            public IntPtr Capabilities;
            public uint CapabilityCount;
            public uint Reserved;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct STARTUPINFOEX
        {
            public STARTUPINFO StartupInfo;
            public IntPtr lpAttributeList;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public uint dwProcessId;
            public uint dwThreadId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_UI_RESTRICTIONS
        {
            public uint UIRestrictionsClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_ACCOUNTING_INFORMATION
        {
            public long TotalUserTime;
            public long TotalKernelTime;
            public long ThisPeriodTotalUserTime;
            public long ThisPeriodTotalKernelTime;
            public uint TotalPageFaultCount;
            public uint TotalProcesses;
            public uint ActiveProcesses;
            public uint TotalTerminatedProcesses;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int nStdHandle);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetTokenInformation(
            IntPtr TokenHandle,
            int TokenInformationClass,
            IntPtr TokenInformation,
            int TokenInformationLength,
            out int ReturnLength);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool CreateRestrictedToken(
            IntPtr ExistingTokenHandle,
            uint Flags,
            uint DisableSidCount,
            SID_AND_ATTRIBUTES[] SidsToDisable,
            uint DeletePrivilegeCount,
            IntPtr PrivilegesToDelete,
            uint RestrictedSidCount,
            SID_AND_ATTRIBUTES[] SidsToRestrict,
            out IntPtr NewTokenHandle);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcessAsUserW(
            IntPtr hToken,
            string lpApplicationName,
            StringBuilder lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFO lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(
            IntPtr hJob,
            int JobObjectInformationClass,
            IntPtr lpJobObjectInformation,
            int cbJobObjectInformationLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool QueryInformationJobObject(
            IntPtr hJob,
            int JobObjectInformationClass,
            IntPtr lpJobObjectInformation,
            int cbJobObjectInformationLength,
            out int lpReturnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint ResumeThread(IntPtr hThread);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private delegate bool ConsoleCtrlDelegate(int ctrlType);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetConsoleCtrlHandler(ConsoleCtrlDelegate handlerRoutine, bool add);

        [DllImport("userenv.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
        private static extern int CreateAppContainerProfile(
            string pszAppContainerName,
            string pszDisplayName,
            string pszDescription,
            IntPtr pCapabilities,
            uint dwCapabilityCount,
            out IntPtr ppSidAppContainerSid);

        [DllImport("userenv.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
        private static extern int DeriveAppContainerSidFromAppContainerName(
            string pszAppContainerName,
            out IntPtr ppsidAppContainerSid);

        [DllImport("advapi32.dll")]
        private static extern IntPtr FreeSid(IntPtr pSid);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool InitializeProcThreadAttributeList(
            IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool UpdateProcThreadAttribute(
            IntPtr lpAttributeList, uint dwFlags, IntPtr Attribute,
            IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcessW(
            string lpApplicationName,
            StringBuilder lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFOEX lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        private static string QuoteArg(string arg)
        {
            if (arg.Length == 0) return "\"\"";
            bool needsQuotes = false;
            for (int i = 0; i < arg.Length; i++)
            {
                char c = arg[i];
                if (c == ' ' || c == '\t' || c == '"' || c == '\n' || c == '\v')
                {
                    needsQuotes = true;
                    break;
                }
            }
            if (!needsQuotes) return arg;

            var sb = new StringBuilder();
            sb.Append('"');
            int backslashes = 0;
            for (int i = 0; i < arg.Length; i++)
            {
                char c = arg[i];
                if (c == '\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    if (backslashes > 0)
                    {
                        sb.Append('\\', backslashes);
                        backslashes = 0;
                    }
                    sb.Append(c);
                }
            }
            if (backslashes > 0) sb.Append('\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        private static bool GrantDirectoryRightsAcl(string dirPath, SecurityIdentifier sid, FileSystemRights rights)
        {
            if (string.IsNullOrWhiteSpace(dirPath) || !Directory.Exists(dirPath)) return false;
            var info = new DirectoryInfo(dirPath);
            DirectorySecurity security = info.GetAccessControl();
            foreach (FileSystemAccessRule rule in security.GetAccessRules(true, false, typeof(SecurityIdentifier)))
            {
                if (rule.IdentityReference == sid &&
                    rule.AccessControlType == AccessControlType.Allow &&
                    (rule.FileSystemRights & rights) == rights &&
                    (rule.InheritanceFlags & (InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit)) ==
                    (InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit))
                {
                    return false;
                }
            }
            security.AddAccessRule(new FileSystemAccessRule(
                sid,
                rights,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            info.SetAccessControl(security);
            return true;
        }

        private static bool GrantDirectoryModifyAcl(string dirPath, SecurityIdentifier sid)
        {
            return GrantDirectoryRightsAcl(dirPath, sid, FileSystemRights.Modify);
        }

        private static void RemoveDirectoryAcl(string dirPath, SecurityIdentifier sid)
        {
            if (string.IsNullOrWhiteSpace(dirPath) || !Directory.Exists(dirPath) || sid == null) return;
            try
            {
                var info = new DirectoryInfo(dirPath);
                DirectorySecurity security = info.GetAccessControl();
                bool modified = false;
                foreach (FileSystemAccessRule rule in security.GetAccessRules(true, false, typeof(SecurityIdentifier)))
                {
                    if (rule.IdentityReference.Equals(sid))
                    {
                        security.RemoveAccessRuleSpecific(rule);
                        modified = true;
                    }
                }
                if (modified)
                {
                    info.SetAccessControl(security);
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("winSandbox: ACL cleanup warning for " + dirPath + ": " + ex.Message);
            }
        }

        private static byte[] FindLogonSidBytes(IntPtr hToken)
        {
            int len = 0;
            GetTokenInformation(hToken, TokenGroups, IntPtr.Zero, 0, out len);
            if (len <= 0) return null;
            IntPtr buf = Marshal.AllocHGlobal(len);
            try
            {
                if (!GetTokenInformation(hToken, TokenGroups, buf, len, out len)) return null;
                int count = Marshal.ReadInt32(buf);
                int offset = IntPtr.Size;
                int entrySize = Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES));
                for (int i = 0; i < count; i++)
                {
                    IntPtr entryPtr = new IntPtr(buf.ToInt64() + offset + (long)i * entrySize);
                    var entry = (SID_AND_ATTRIBUTES)Marshal.PtrToStructure(entryPtr, typeof(SID_AND_ATTRIBUTES));
                    if ((entry.Attributes & SE_GROUP_LOGON_ID) == SE_GROUP_LOGON_ID && entry.Sid != IntPtr.Zero)
                    {
                        var sid = new SecurityIdentifier(entry.Sid);
                        var bytes = new byte[sid.BinaryLength];
                        sid.GetBinaryForm(bytes, 0);
                        return bytes;
                    }
                }
                return null;
            }
            finally
            {
                Marshal.FreeHGlobal(buf);
            }
        }

        private static IntPtr CreateHardenedRestrictedToken(IntPtr baseToken, List<IntPtr> pinnedSids)
        {
            var restrictedSids = new List<SID_AND_ATTRIBUTES>();
            var wellKnown = new[]
            {
                new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null),
                new SecurityIdentifier(WellKnownSidType.WorldSid, null),
                new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null),
            };
            foreach (SecurityIdentifier sid in wellKnown)
            {
                var bytes = new byte[sid.BinaryLength];
                sid.GetBinaryForm(bytes, 0);
                IntPtr ptr = Marshal.AllocHGlobal(bytes.Length);
                Marshal.Copy(bytes, 0, ptr, bytes.Length);
                pinnedSids.Add(ptr);
                restrictedSids.Add(new SID_AND_ATTRIBUTES { Sid = ptr, Attributes = 0 });
            }

            byte[] logonBytes = FindLogonSidBytes(baseToken);
            if (logonBytes != null)
            {
                IntPtr ptr = Marshal.AllocHGlobal(logonBytes.Length);
                Marshal.Copy(logonBytes, 0, ptr, logonBytes.Length);
                pinnedSids.Add(ptr);
                restrictedSids.Add(new SID_AND_ATTRIBUTES { Sid = ptr, Attributes = 0 });
            }

            IntPtr hRestricted;
            if (!CreateRestrictedToken(
                baseToken,
                DISABLE_MAX_PRIVILEGE,
                0,
                null,
                0,
                IntPtr.Zero,
                (uint)restrictedSids.Count,
                restrictedSids.ToArray(),
                out hRestricted))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateRestrictedToken failed");
            }
            return hRestricted;
        }

        private static IntPtr CreateConfiguredJobObject(
            uint maxProcesses,
            long maxProcessMemoryMb,
            long maxJobMemoryMb,
            long cpuTimeMs)
        {
            IntPtr hJob = CreateJobObjectW(IntPtr.Zero, null);
            if (hJob == IntPtr.Zero)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateJobObjectW failed");
            }

            var ext = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            uint flags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE |
                JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION |
                JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
            ext.BasicLimitInformation.ActiveProcessLimit = maxProcesses > 0 ? maxProcesses : 1u;

            // ProcessMemoryLimit and JobMemoryLimit enforce committed virtual memory (not working-set/RSS).
            if (maxProcessMemoryMb > 0)
            {
                flags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY;
                ext.ProcessMemoryLimit = new UIntPtr((ulong)maxProcessMemoryMb * 1024UL * 1024UL);
            }
            if (maxJobMemoryMb > 0)
            {
                flags |= JOB_OBJECT_LIMIT_JOB_MEMORY;
                ext.JobMemoryLimit = new UIntPtr((ulong)maxJobMemoryMb * 1024UL * 1024UL);
            }
            // User-mode CPU time limit in 100-nanosecond ticks (wall-clock watchdog runs separately).
            if (cpuTimeMs > 0)
            {
                long ticks = cpuTimeMs * 10000L;
                flags |= JOB_OBJECT_LIMIT_JOB_TIME;
                ext.BasicLimitInformation.PerJobUserTimeLimit = ticks;
            }
            ext.BasicLimitInformation.LimitFlags = flags;

            int extSize = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr extPtr = Marshal.AllocHGlobal(extSize);
            try
            {
                Marshal.StructureToPtr(ext, extPtr, false);
                if (!SetInformationJobObject(hJob, JobObjectExtendedLimitInformation, extPtr, extSize))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "SetInformationJobObject(ExtendedLimit) failed");
                }
            }
            finally
            {
                Marshal.FreeHGlobal(extPtr);
            }

            var ui = new JOBOBJECT_BASIC_UI_RESTRICTIONS { UIRestrictionsClass = JOB_OBJECT_UILIMIT_SAFE };
            int uiSize = Marshal.SizeOf(typeof(JOBOBJECT_BASIC_UI_RESTRICTIONS));
            IntPtr uiPtr = Marshal.AllocHGlobal(uiSize);
            try
            {
                Marshal.StructureToPtr(ui, uiPtr, false);
                if (!SetInformationJobObject(hJob, JobObjectBasicUIRestrictions, uiPtr, uiSize))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "SetInformationJobObject(BasicUIRestrictions) failed");
                }
            }
            finally
            {
                Marshal.FreeHGlobal(uiPtr);
            }

            return hJob;
        }

        private static int Main(string[] args)
        {
            string mode = "read-only";
            string network = "off";
            string workspace = Directory.GetCurrentDirectory();
            string cleanupDir = null;
            uint maxProcesses = 32;
            long maxProcessMemoryMb = 0;
            long maxJobMemoryMb = 0;
            long cpuTimeMs = 0;
            long timeoutMs = 0;
            var allowWriteDirs = new List<string>();
            var allowReadDirs = new List<string>();
            int cmdStart = -1;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--")
                {
                    cmdStart = i + 1;
                    break;
                }
                if (a == "--mode" && i + 1 < args.Length)
                {
                    mode = args[++i];
                }
                else if (a == "--network" && i + 1 < args.Length)
                {
                    network = args[++i];
                }
                else if (a == "--workspace" && i + 1 < args.Length)
                {
                    workspace = args[++i];
                }
                else if (a == "--allow-write" && i + 1 < args.Length)
                {
                    allowWriteDirs.Add(args[++i]);
                }
                else if (a == "--allow-read" && i + 1 < args.Length)
                {
                    allowReadDirs.Add(args[++i]);
                }
                else if (a == "--max-processes" && i + 1 < args.Length)
                {
                    uint parsedProcs;
                    if (!uint.TryParse(args[++i], out parsedProcs) || parsedProcs < 1)
                    {
                        Console.Error.WriteLine("winSandbox: invalid --max-processes");
                        return 2;
                    }
                    maxProcesses = parsedProcs;
                }
                else if (a == "--max-memory-mb" && i + 1 < args.Length)
                {
                    long parsedMem;
                    if (!long.TryParse(args[++i], out parsedMem) || parsedMem < 1)
                    {
                        Console.Error.WriteLine("winSandbox: invalid --max-memory-mb");
                        return 2;
                    }
                    maxProcessMemoryMb = parsedMem;
                }
                else if (a == "--max-job-memory-mb" && i + 1 < args.Length)
                {
                    long parsedJobMem;
                    if (!long.TryParse(args[++i], out parsedJobMem) || parsedJobMem < 1)
                    {
                        Console.Error.WriteLine("winSandbox: invalid --max-job-memory-mb");
                        return 2;
                    }
                    maxJobMemoryMb = parsedJobMem;
                }
                else if (a == "--cpu-time-ms" && i + 1 < args.Length)
                {
                    long parsedCpu;
                    if (!long.TryParse(args[++i], out parsedCpu) || parsedCpu < 1)
                    {
                        Console.Error.WriteLine("winSandbox: invalid --cpu-time-ms");
                        return 2;
                    }
                    cpuTimeMs = parsedCpu;
                }
                else if (a == "--timeout-ms" && i + 1 < args.Length)
                {
                    long parsedTimeout;
                    if (!long.TryParse(args[++i], out parsedTimeout) || parsedTimeout < 1)
                    {
                        Console.Error.WriteLine("winSandbox: invalid --timeout-ms");
                        return 2;
                    }
                    timeoutMs = parsedTimeout;
                }
                else if (a == "--cleanup-logon-acl" && i + 1 < args.Length)
                {
                    cleanupDir = args[++i];
                }
            }

            IntPtr hBaseToken = IntPtr.Zero;
            IntPtr hRestrictedToken = IntPtr.Zero;
            IntPtr hJob = IntPtr.Zero;
            IntPtr pAppContainerSid = IntPtr.Zero;
            IntPtr attrList = IntPtr.Zero;
            IntPtr scPtr = IntPtr.Zero;
            var pinnedSids = new List<IntPtr>();
            var addedAclDirs = new List<string>();
            SecurityIdentifier activeGrantSid = null;
            var pi = new PROCESS_INFORMATION();

            ConsoleCtrlDelegate ctrlHandler = null;
            Action cleanupAll = () =>
            {
                if (activeGrantSid != null)
                {
                    foreach (string dir in addedAclDirs)
                    {
                        RemoveDirectoryAcl(dir, activeGrantSid);
                    }
                    addedAclDirs.Clear();
                }
            };

            try
            {
                if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ALL_ACCESS, out hBaseToken))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "OpenProcessToken failed");
                }

                byte[] logonBytes = FindLogonSidBytes(hBaseToken);
                if (logonBytes == null)
                {
                    Console.Error.WriteLine("winSandbox: logon SID unavailable; refusing shared-SID fallback");
                    return 3;
                }
                var logonSid = new SecurityIdentifier(logonBytes, 0);

                if (!string.IsNullOrWhiteSpace(cleanupDir))
                {
                    RemoveDirectoryAcl(cleanupDir, logonSid);
                    IntPtr pCleanupAc = IntPtr.Zero;
                    if (DeriveAppContainerSidFromAppContainerName("App.Sandbox.Strict", out pCleanupAc) == 0 && pCleanupAc != IntPtr.Zero)
                    {
                        try { RemoveDirectoryAcl(cleanupDir, new SecurityIdentifier(pCleanupAc)); } finally { FreeSid(pCleanupAc); }
                    }
                    return 0;
                }

                if (cmdStart < 0 || cmdStart >= args.Length)
                {
                    Console.Error.WriteLine("winSandbox: missing command after '--'");
                    return 2;
                }

                bool enforceAppContainerNetOff = !string.Equals(network, "inherit", StringComparison.OrdinalIgnoreCase);
                if (enforceAppContainerNetOff)
                {
                    const string containerName = "App.Sandbox.Strict";
                    int hr = CreateAppContainerProfile(containerName, "App Strict Sandbox", "OS-isolated zero-network sandbox", IntPtr.Zero, 0, out pAppContainerSid);
                    if (hr != 0)
                    {
                        hr = DeriveAppContainerSidFromAppContainerName(containerName, out pAppContainerSid);
                    }
                    if (hr != 0 || pAppContainerSid == IntPtr.Zero)
                    {
                        Console.Error.WriteLine("winSandbox: AppContainer network isolation unavailable (0x" + hr.ToString("X") + "); failing closed");
                        return 3;
                    }
                    activeGrantSid = new SecurityIdentifier(pAppContainerSid);
                }
                else
                {
                    activeGrantSid = logonSid;
                }

                ctrlHandler = (ctrlType) =>
                {
                    if (hJob != IntPtr.Zero)
                    {
                        TerminateJobObject(hJob, 1);
                    }
                    else if (pi.hProcess != IntPtr.Zero)
                    {
                        TerminateProcess(pi.hProcess, 1);
                    }
                    cleanupAll();
                    return false;
                };
                SetConsoleCtrlHandler(ctrlHandler, true);
                AppDomain.CurrentDomain.ProcessExit += (_, __) => cleanupAll();

                try
                {
                    if (string.Equals(mode, "workspace-write", StringComparison.OrdinalIgnoreCase))
                    {
                        if (GrantDirectoryModifyAcl(workspace, activeGrantSid))
                        {
                            addedAclDirs.Add(workspace);
                        }
                    }
                    else if (enforceAppContainerNetOff)
                    {
                        if (GrantDirectoryRightsAcl(workspace, activeGrantSid, FileSystemRights.ReadAndExecute))
                        {
                            addedAclDirs.Add(workspace);
                        }
                    }
                    foreach (string dir in allowWriteDirs)
                    {
                        if (GrantDirectoryModifyAcl(dir, activeGrantSid))
                        {
                            addedAclDirs.Add(dir);
                        }
                    }
                    foreach (string dir in allowReadDirs)
                    {
                        if (GrantDirectoryRightsAcl(dir, activeGrantSid, FileSystemRights.ReadAndExecute))
                        {
                            addedAclDirs.Add(dir);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("winSandbox: failed to configure sandbox ACLs: " + ex.Message);
                    return 3;
                }

                var cmdBuilder = new StringBuilder();
                for (int i = cmdStart; i < args.Length; i++)
                {
                    if (i > cmdStart) cmdBuilder.Append(' ');
                    cmdBuilder.Append(QuoteArg(args[i]));
                }

                hJob = CreateConfiguredJobObject(maxProcesses, maxProcessMemoryMb, maxJobMemoryMb, cpuTimeMs);
                string cwd = Directory.Exists(workspace) ? workspace : Directory.GetCurrentDirectory();

                if (enforceAppContainerNetOff)
                {
                    IntPtr attrSize = IntPtr.Zero;
                    InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attrSize);
                    attrList = Marshal.AllocHGlobal(attrSize);
                    if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref attrSize))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "InitializeProcThreadAttributeList failed");
                    }

                    var sc = new SECURITY_CAPABILITIES
                    {
                        AppContainerSid = pAppContainerSid,
                        Capabilities = IntPtr.Zero,
                        CapabilityCount = 0,
                        Reserved = 0,
                    };
                    scPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
                    Marshal.StructureToPtr(sc, scPtr, false);

                    if (!UpdateProcThreadAttribute(
                        attrList,
                        0,
                        (IntPtr)PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
                        scPtr,
                        (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)),
                        IntPtr.Zero,
                        IntPtr.Zero))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "UpdateProcThreadAttribute(SECURITY_CAPABILITIES) failed");
                    }

                    var siEx = new STARTUPINFOEX
                    {
                        StartupInfo = new STARTUPINFO
                        {
                            cb = Marshal.SizeOf(typeof(STARTUPINFOEX)),
                            lpDesktop = "WinSta0\\Default",
                            dwFlags = STARTF_USESTDHANDLES,
                            hStdInput = GetStdHandle(STD_INPUT_HANDLE),
                            hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE),
                            hStdError = GetStdHandle(STD_ERROR_HANDLE),
                        },
                        lpAttributeList = attrList,
                    };

                    uint acFlags = EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT;
                    if (!CreateProcessW(
                        null,
                        cmdBuilder,
                        IntPtr.Zero,
                        IntPtr.Zero,
                        true,
                        acFlags,
                        IntPtr.Zero,
                        cwd,
                        ref siEx,
                        out pi))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateProcessW(AppContainer) failed");
                    }
                }
                else
                {
                    hRestrictedToken = CreateHardenedRestrictedToken(hBaseToken, pinnedSids);

                    var si = new STARTUPINFO
                    {
                        cb = Marshal.SizeOf(typeof(STARTUPINFO)),
                        dwFlags = STARTF_USESTDHANDLES,
                        hStdInput = GetStdHandle(STD_INPUT_HANDLE),
                        hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE),
                        hStdError = GetStdHandle(STD_ERROR_HANDLE),
                    };

                    uint flags = CREATE_SUSPENDED | DETACHED_PROCESS | CREATE_UNICODE_ENVIRONMENT;
                    if (!CreateProcessAsUserW(
                        hRestrictedToken,
                        null,
                        cmdBuilder,
                        IntPtr.Zero,
                        IntPtr.Zero,
                        true,
                        flags,
                        IntPtr.Zero,
                        cwd,
                        ref si,
                        out pi))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateProcessAsUserW failed");
                    }
                }

                if (!AssignProcessToJobObject(hJob, pi.hProcess))
                {
                    int err = Marshal.GetLastWin32Error();
                    TerminateProcess(pi.hProcess, 1);
                    throw new Win32Exception(err, "AssignProcessToJobObject failed");
                }

                if (ResumeThread(pi.hThread) == 0xFFFFFFFF)
                {
                    int err = Marshal.GetLastWin32Error();
                    TerminateProcess(pi.hProcess, 1);
                    throw new Win32Exception(err, "ResumeThread failed");
                }

                long cpuTicksLimit = cpuTimeMs > 0 ? cpuTimeMs * 10000L : 0;
                var watchStart = DateTime.UtcNow;
                for (;;)
                {
                    uint sliceMs = 50;
                    if (timeoutMs > 0)
                    {
                        long elapsedMs = (long)(DateTime.UtcNow - watchStart).TotalMilliseconds;
                        long remaining = timeoutMs - elapsedMs;
                        if (remaining <= 0)
                        {
                            Console.Error.WriteLine("winSandbox: wall-clock timeout exceeded (" + timeoutMs + "ms); terminating job");
                            TerminateJobObject(hJob, 124);
                            WaitForSingleObject(pi.hProcess, 2000);
                            return 124;
                        }
                        if (remaining < sliceMs) sliceMs = (uint)remaining;
                    }

                    uint waitResult = WaitForSingleObject(pi.hProcess, sliceMs);
                    if (waitResult != WAIT_TIMEOUT)
                    {
                        break;
                    }

                    if (cpuTicksLimit > 0)
                    {
                        int acctSize = Marshal.SizeOf(typeof(JOBOBJECT_BASIC_ACCOUNTING_INFORMATION));
                        IntPtr acctPtr = Marshal.AllocHGlobal(acctSize);
                        try
                        {
                            int retLen;
                            if (QueryInformationJobObject(hJob, JobObjectBasicAccountingInformation, acctPtr, acctSize, out retLen))
                            {
                                var acct = (JOBOBJECT_BASIC_ACCOUNTING_INFORMATION)Marshal.PtrToStructure(
                                    acctPtr,
                                    typeof(JOBOBJECT_BASIC_ACCOUNTING_INFORMATION));
                                if (acct.TotalUserTime >= cpuTicksLimit)
                                {
                                    Console.Error.WriteLine("winSandbox: cpu time limit exceeded (" + cpuTimeMs + "ms); terminating job");
                                    TerminateJobObject(hJob, 125);
                                    WaitForSingleObject(pi.hProcess, 2000);
                                    return 125;
                                }
                            }
                        }
                        finally
                        {
                            Marshal.FreeHGlobal(acctPtr);
                        }
                    }
                }
                uint exitCode = 1;
                GetExitCodeProcess(pi.hProcess, out exitCode);
                return unchecked((int)exitCode);
            }
            catch (Exception ex)
            {
                var w32 = ex as Win32Exception;
                string codeInfo = w32 != null ? (" (win32=" + w32.NativeErrorCode + ")") : "";
                Console.Error.WriteLine("winSandbox: confinement failure: " + ex.Message + codeInfo);
                return 4;
            }
            finally
            {
                cleanupAll();
                if (ctrlHandler != null) SetConsoleCtrlHandler(ctrlHandler, false);
                if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
                if (pi.hProcess != IntPtr.Zero) CloseHandle(pi.hProcess);
                if (hJob != IntPtr.Zero) CloseHandle(hJob);
                if (hRestrictedToken != IntPtr.Zero) CloseHandle(hRestrictedToken);
                if (hBaseToken != IntPtr.Zero) CloseHandle(hBaseToken);
                if (attrList != IntPtr.Zero) { DeleteProcThreadAttributeList(attrList); Marshal.FreeHGlobal(attrList); }
                if (scPtr != IntPtr.Zero) Marshal.FreeHGlobal(scPtr);
                if (pAppContainerSid != IntPtr.Zero) FreeSid(pAppContainerSid);
                foreach (IntPtr ptr in pinnedSids) Marshal.FreeHGlobal(ptr);
            }
        }
    }
}
