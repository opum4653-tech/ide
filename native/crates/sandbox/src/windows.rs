use crate::{CliArgs, NetworkPolicy, SandboxMode};
use std::ffi::OsStr;
use std::mem::{size_of, zeroed};
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicIsize, Ordering};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, HANDLE, INVALID_HANDLE_VALUE, LocalFree, WAIT_TIMEOUT,
};
use windows_sys::Win32::Security::Authorization::{
    EXPLICIT_ACCESS_W, GetNamedSecurityInfoW, REVOKE_ACCESS, SET_ACCESS, SE_FILE_OBJECT,
    SetEntriesInAclW, SetNamedSecurityInfoW, TRUSTEE_IS_SID, TRUSTEE_IS_UNKNOWN, TRUSTEE_W,
};
use windows_sys::Win32::Security::Isolation::{
    CreateAppContainerProfile, DeriveAppContainerSidFromAppContainerName,
};
use windows_sys::Win32::Security::{
    ACCESS_ALLOWED_ACE, ACL, ACL_SIZE_INFORMATION, AclSizeInformation, CreateRestrictedToken,
    CreateWellKnownSid, DACL_SECURITY_INFORMATION, DISABLE_MAX_PRIVILEGE, EqualSid, FreeSid,
    GetAce, GetAclInformation, GetLengthSid, GetTokenInformation, OBJECT_INHERIT_ACE,
    CONTAINER_INHERIT_ACE, PSECURITY_DESCRIPTOR, PSID, SECURITY_CAPABILITIES, SID_AND_ATTRIBUTES,
    TOKEN_ALL_ACCESS, TokenGroups, WinAuthenticatedUserSid, WinBuiltinUsersSid, WinWorldSid,
};
use windows_sys::Win32::Storage::FileSystem::{
    DELETE, FILE_GENERIC_EXECUTE, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
};
use windows_sys::Win32::System::Console::{
    GetStdHandle, STD_ERROR_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetConsoleCtrlHandler,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
    JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION, JOB_OBJECT_LIMIT_JOB_MEMORY,
    JOB_OBJECT_LIMIT_JOB_TIME, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOB_OBJECT_LIMIT_PROCESS_MEMORY, JOB_OBJECT_UILIMIT_DESKTOP,
    JOB_OBJECT_UILIMIT_DISPLAYSETTINGS, JOB_OBJECT_UILIMIT_EXITWINDOWS,
    JOB_OBJECT_UILIMIT_GLOBALATOMS, JOB_OBJECT_UILIMIT_HANDLES, JOB_OBJECT_UILIMIT_READCLIPBOARD,
    JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS, JOB_OBJECT_UILIMIT_WRITECLIPBOARD,
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_BASIC_UI_RESTRICTIONS,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectBasicAccountingInformation,
    JobObjectBasicUIRestrictions, JobObjectExtendedLimitInformation, QueryInformationJobObject,
    SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Memory::{GetProcessHeap, HEAP_ZERO_MEMORY, HeapAlloc, HeapFree};
use windows_sys::Win32::System::SystemServices::SE_GROUP_LOGON_ID;
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, CREATE_SUSPENDED, CREATE_UNICODE_ENVIRONMENT, CreateProcessAsUserW,
    CreateProcessW, DETACHED_PROCESS, DeleteProcThreadAttributeList, EXTENDED_STARTUPINFO_PRESENT,
    GetCurrentProcess, GetExitCodeProcess, InitializeProcThreadAttributeList, OpenProcessToken,
    PROCESS_INFORMATION, ResumeThread, STARTF_USESTDHANDLES, STARTUPINFOEXW, STARTUPINFOW,
    TerminateProcess, UpdateProcThreadAttribute, WaitForSingleObject,
};

const APP_CONTAINER_NAME: &str = "App.Sandbox.Strict";
const PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES: usize = 0x0002_0009;
const FILE_RIGHTS_MODIFY: u32 = FILE_GENERIC_READ | FILE_GENERIC_WRITE | FILE_GENERIC_EXECUTE | DELETE;
const FILE_RIGHTS_READ_EXEC: u32 = FILE_GENERIC_READ | FILE_GENERIC_EXECUTE;

static CTRL_JOB_HANDLE: AtomicIsize = AtomicIsize::new(0);
static CTRL_PROC_HANDLE: AtomicIsize = AtomicIsize::new(0);

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

fn to_wide_path(p: &Path) -> Vec<u16> {
    p.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
}

fn quote_win32_arg(arg: &str) -> String {
    if arg.is_empty() {
        return "\"\"".to_string();
    }
    let needs_quotes = arg.chars().any(|c| c == ' ' || c == '\t' || c == '"' || c == '\n' || c == '\r');
    if !needs_quotes {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            out.push_str(&"\\".repeat(backslashes * 2 + 1));
            out.push('"');
            backslashes = 0;
        } else {
            if backslashes > 0 {
                out.push_str(&"\\".repeat(backslashes));
                backslashes = 0;
            }
            out.push(ch);
        }
    }
    if backslashes > 0 {
        out.push_str(&"\\".repeat(backslashes * 2));
    }
    out.push('"');
    out
}

unsafe fn sid_bytes(sid: PSID) -> Option<Vec<u8>> {
    if sid.is_null() {
        return None;
    }
    let len = unsafe { GetLengthSid(sid) } as usize;
    if len == 0 {
        return None;
    }
    let mut out = vec![0u8; len];
    unsafe {
        std::ptr::copy_nonoverlapping(sid as *const u8, out.as_mut_ptr(), len);
    }
    Some(out)
}

unsafe fn find_logon_sid(h_token: HANDLE) -> Option<Vec<u8>> {
    let mut len: u32 = 0;
    unsafe { GetTokenInformation(h_token, TokenGroups, null_mut(), 0, &mut len) };
    if len == 0 {
        return None;
    }
    let mut buf = vec![0u8; len as usize];
    let ok = unsafe { GetTokenInformation(h_token, TokenGroups, buf.as_mut_ptr() as *mut _, len, &mut len) };
    if ok == 0 {
        return None;
    }
    let count = unsafe { *(buf.as_ptr() as *const u32) } as usize;
    let first_entry = unsafe {
        buf.as_ptr().add(std::mem::size_of::<usize>()) as *const SID_AND_ATTRIBUTES
    };
    let flag = SE_GROUP_LOGON_ID as u32;
    for i in 0..count {
        let entry = unsafe { &*first_entry.add(i) };
        if (entry.Attributes & flag) == flag && !entry.Sid.is_null() {
            return unsafe { sid_bytes(entry.Sid) };
        }
    }
    None
}

unsafe fn well_known_sid(kind: i32) -> Result<Vec<u8>, String> {
    let mut size: u32 = 128;
    let mut buf = vec![0u8; size as usize];
    let ok = unsafe { CreateWellKnownSid(kind, null_mut(), buf.as_mut_ptr() as PSID, &mut size) };
    if ok == 0 {
        return Err(format!("CreateWellKnownSid failed (win32={})", unsafe { GetLastError() }));
    }
    buf.truncate(size as usize);
    Ok(buf)
}

unsafe fn dacl_has_inheritable_rights(dacl: *const ACL, sid: PSID, rights: u32) -> bool {
    if dacl.is_null() {
        return false;
    }
    let mut info: ACL_SIZE_INFORMATION = unsafe { zeroed() };
    let ok = unsafe {
        GetAclInformation(
            dacl,
            &mut info as *mut _ as *mut _,
            size_of::<ACL_SIZE_INFORMATION>() as u32,
            AclSizeInformation,
        )
    };
    if ok == 0 {
        return false;
    }
    let required_inherit = (CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE) as u8;
    for i in 0..info.AceCount {
        let mut ace_ptr: *mut std::ffi::c_void = null_mut();
        if unsafe { GetAce(dacl, i, &mut ace_ptr) } == 0 || ace_ptr.is_null() {
            continue;
        }
        let header = unsafe { &*(ace_ptr as *const windows_sys::Win32::Security::ACE_HEADER) };
        if header.AceType != 0 {
            // ACCESS_ALLOWED_ACE_TYPE == 0
            continue;
        }
        let allowed = unsafe { &*(ace_ptr as *const ACCESS_ALLOWED_ACE) };
        let ace_sid = &allowed.SidStart as *const u32 as PSID;
        if unsafe { EqualSid(ace_sid, sid) } != 0
            && (allowed.Mask & rights) == rights
            && (header.AceFlags & required_inherit) == required_inherit
        {
            return true;
        }
    }
    false
}

unsafe fn grant_directory_rights_acl(dir: &Path, sid: PSID, rights: u32) -> Result<bool, String> {
    if !dir.exists() {
        return Ok(false);
    }
    let wide = to_wide_path(dir);
    let mut old_dacl: *mut ACL = null_mut();
    let mut sd: PSECURITY_DESCRIPTOR = null_mut();
    let status = unsafe {
        GetNamedSecurityInfoW(
            wide.as_ptr(),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION,
            null_mut(),
            null_mut(),
            &mut old_dacl,
            null_mut(),
            &mut sd,
        )
    };
    if status != 0 {
        return Err(format!("GetNamedSecurityInfoW failed for {}: win32={status}", dir.display()));
    }
    let already = unsafe { dacl_has_inheritable_rights(old_dacl, sid, rights) };
    if already {
        if !sd.is_null() {
            unsafe { LocalFree(sd as _) };
        }
        return Ok(false);
    }

    let ea = EXPLICIT_ACCESS_W {
        grfAccessPermissions: rights,
        grfAccessMode: SET_ACCESS,
        grfInheritance: CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE,
        Trustee: TRUSTEE_W {
            pMultipleTrustee: null_mut(),
            MultipleTrusteeOperation: 0,
            TrusteeForm: TRUSTEE_IS_SID,
            TrusteeType: TRUSTEE_IS_UNKNOWN,
            ptstrName: sid as *mut u16,
        },
    };
    let mut new_dacl: *mut ACL = null_mut();
    let acl_status = unsafe { SetEntriesInAclW(1, &ea, old_dacl, &mut new_dacl) };
    if !sd.is_null() {
        unsafe { LocalFree(sd as _) };
    }
    if acl_status != 0 {
        return Err(format!("SetEntriesInAclW failed for {}: win32={acl_status}", dir.display()));
    }
    let set_status = unsafe {
        SetNamedSecurityInfoW(
            wide.as_ptr() as *mut u16,
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION,
            null_mut(),
            null_mut(),
            new_dacl,
            null_mut(),
        )
    };
    if !new_dacl.is_null() {
        unsafe { LocalFree(new_dacl as _) };
    }
    if set_status != 0 {
        return Err(format!("SetNamedSecurityInfoW failed for {}: win32={set_status}", dir.display()));
    }
    Ok(true)
}

unsafe fn remove_directory_acl(dir: &Path, sid: PSID) {
    if !dir.exists() || sid.is_null() {
        return;
    }
    let wide = to_wide_path(dir);
    let mut old_dacl: *mut ACL = null_mut();
    let mut sd: PSECURITY_DESCRIPTOR = null_mut();
    let status = unsafe {
        GetNamedSecurityInfoW(
            wide.as_ptr(),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION,
            null_mut(),
            null_mut(),
            &mut old_dacl,
            null_mut(),
            &mut sd,
        )
    };
    if status != 0 {
        return;
    }
    let ea = EXPLICIT_ACCESS_W {
        grfAccessPermissions: 0,
        grfAccessMode: REVOKE_ACCESS,
        grfInheritance: 0,
        Trustee: TRUSTEE_W {
            pMultipleTrustee: null_mut(),
            MultipleTrusteeOperation: 0,
            TrusteeForm: TRUSTEE_IS_SID,
            TrusteeType: TRUSTEE_IS_UNKNOWN,
            ptstrName: sid as *mut u16,
        },
    };
    let mut new_dacl: *mut ACL = null_mut();
    let acl_status = unsafe { SetEntriesInAclW(1, &ea, old_dacl, &mut new_dacl) };
    if !sd.is_null() {
        unsafe { LocalFree(sd as _) };
    }
    if acl_status == 0 && !new_dacl.is_null() {
        unsafe {
            SetNamedSecurityInfoW(
                wide.as_ptr() as *mut u16,
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                new_dacl,
                null_mut(),
            );
            LocalFree(new_dacl as _);
        }
    }
}

struct AclGrantGuard {
    sid_bytes: Vec<u8>,
    dirs: Vec<PathBuf>,
}

impl Drop for AclGrantGuard {
    fn drop(&mut self) {
        let sid_ptr = self.sid_bytes.as_ptr() as PSID;
        for dir in self.dirs.drain(..) {
            unsafe { remove_directory_acl(&dir, sid_ptr) };
        }
    }
}

unsafe fn create_job_object(args: &CliArgs) -> Result<HANDLE, String> {
    let h_job = unsafe { CreateJobObjectW(null(), null()) };
    if h_job.is_null() || h_job == INVALID_HANDLE_VALUE {
        return Err(format!("CreateJobObjectW failed (win32={})", unsafe { GetLastError() }));
    }

    let mut ext: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
    let mut flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION
        | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
    ext.BasicLimitInformation.ActiveProcessLimit = args.max_processes;

    if let Some(mb) = args.max_memory_mb {
        flags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY;
        ext.ProcessMemoryLimit = (mb as usize) * 1024 * 1024;
    }
    if let Some(mb) = args.max_job_memory_mb {
        flags |= JOB_OBJECT_LIMIT_JOB_MEMORY;
        ext.JobMemoryLimit = (mb as usize) * 1024 * 1024;
    }
    if let Some(cpu_ms) = args.cpu_time_ms {
        flags |= JOB_OBJECT_LIMIT_JOB_TIME;
        ext.BasicLimitInformation.PerJobUserTimeLimit = (cpu_ms as i64) * 10_000;
    }
    ext.BasicLimitInformation.LimitFlags = flags;

    let ok_ext = unsafe {
        SetInformationJobObject(
            h_job,
            JobObjectExtendedLimitInformation,
            &ext as *const _ as *const _,
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
    };
    if ok_ext == 0 {
        unsafe { CloseHandle(h_job) };
        return Err(format!("SetInformationJobObject(ExtendedLimit) failed (win32={})", unsafe { GetLastError() }));
    }

    let ui = JOBOBJECT_BASIC_UI_RESTRICTIONS {
        UIRestrictionsClass: JOB_OBJECT_UILIMIT_HANDLES
            | JOB_OBJECT_UILIMIT_READCLIPBOARD
            | JOB_OBJECT_UILIMIT_WRITECLIPBOARD
            | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS
            | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS
            | JOB_OBJECT_UILIMIT_GLOBALATOMS
            | JOB_OBJECT_UILIMIT_EXITWINDOWS
            | JOB_OBJECT_UILIMIT_DESKTOP,
    };
    let ok_ui = unsafe {
        SetInformationJobObject(
            h_job,
            JobObjectBasicUIRestrictions,
            &ui as *const _ as *const _,
            size_of::<JOBOBJECT_BASIC_UI_RESTRICTIONS>() as u32,
        )
    };
    if ok_ui == 0 {
        unsafe { CloseHandle(h_job) };
        return Err(format!("SetInformationJobObject(BasicUIRestrictions) failed (win32={})", unsafe { GetLastError() }));
    }

    Ok(h_job)
}

unsafe extern "system" fn ctrl_handler(_ctrl_type: u32) -> i32 {
    let job = CTRL_JOB_HANDLE.load(Ordering::SeqCst) as HANDLE;
    if !job.is_null() {
        unsafe { TerminateJobObject(job, 1) };
    } else {
        let proc_h = CTRL_PROC_HANDLE.load(Ordering::SeqCst) as HANDLE;
        if !proc_h.is_null() {
            unsafe { TerminateProcess(proc_h, 1) };
        }
    }
    0
}

pub fn run_sandbox(args: &CliArgs) -> i32 {
    unsafe { run_sandbox_inner(args) }
}

unsafe fn run_sandbox_inner(args: &CliArgs) -> i32 {
    let mut h_base_token: HANDLE = null_mut();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_ALL_ACCESS, &mut h_base_token) } == 0 {
        eprintln!("sandbox: OpenProcessToken failed (win32={})", unsafe { GetLastError() });
        return 4;
    }

    let logon_sid = match unsafe { find_logon_sid(h_base_token) } {
        Some(s) => s,
        None => {
            eprintln!("sandbox: logon SID unavailable; refusing shared-SID fallback");
            unsafe { CloseHandle(h_base_token) };
            return 3;
        }
    };

    if let Some(cleanup_dir) = &args.cleanup_logon_acl {
        unsafe { remove_directory_acl(cleanup_dir, logon_sid.as_ptr() as PSID) };
        let app_name = to_wide(APP_CONTAINER_NAME);
        let mut p_ac_sid: PSID = null_mut();
        if unsafe { DeriveAppContainerSidFromAppContainerName(app_name.as_ptr(), &mut p_ac_sid) } == 0 && !p_ac_sid.is_null() {
            unsafe {
                remove_directory_acl(cleanup_dir, p_ac_sid);
                FreeSid(p_ac_sid);
            }
        }
        unsafe { CloseHandle(h_base_token) };
        return 0;
    }

    if args.command.is_empty() {
        eprintln!("sandbox: missing command after '--'");
        unsafe { CloseHandle(h_base_token) };
        return 2;
    }

    let enforce_app_container = args.network == NetworkPolicy::Off;
    let mut p_app_container_sid: PSID = null_mut();
    let active_sid_bytes = if enforce_app_container {
        let ac_name = to_wide(APP_CONTAINER_NAME);
        let ac_disp = to_wide("App Strict Sandbox");
        let ac_desc = to_wide("OS-isolated zero-network sandbox");
        let mut hr = unsafe { CreateAppContainerProfile(ac_name.as_ptr(), ac_disp.as_ptr(), ac_desc.as_ptr(), null(), 0, &mut p_app_container_sid) };
        if hr != 0 {
            hr = unsafe { DeriveAppContainerSidFromAppContainerName(ac_name.as_ptr(), &mut p_app_container_sid) };
        }
        if hr != 0 || p_app_container_sid.is_null() {
            eprintln!("sandbox: AppContainer network isolation unavailable (0x{hr:X}); failing closed");
            unsafe { CloseHandle(h_base_token) };
            return 3;
        }
        match unsafe { sid_bytes(p_app_container_sid) } {
            Some(b) => b,
            None => {
                unsafe {
                    FreeSid(p_app_container_sid);
                    CloseHandle(h_base_token);
                }
                return 3;
            }
        }
    } else {
        logon_sid.clone()
    };

    let mut acl_guard = AclGrantGuard {
        sid_bytes: active_sid_bytes,
        dirs: Vec::new(),
    };
    let grant_sid_ptr = acl_guard.sid_bytes.as_ptr() as PSID;
    let workspace = args.workspace.clone().unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));

    let acl_result: Result<(), String> = (|| {
        if args.mode == SandboxMode::WorkspaceWrite {
            if unsafe { grant_directory_rights_acl(&workspace, grant_sid_ptr, FILE_RIGHTS_MODIFY) }? {
                acl_guard.dirs.push(workspace.clone());
            }
        } else if enforce_app_container {
            if unsafe { grant_directory_rights_acl(&workspace, grant_sid_ptr, FILE_RIGHTS_READ_EXEC) }? {
                acl_guard.dirs.push(workspace.clone());
            }
        }
        for dir in &args.allow_write {
            if unsafe { grant_directory_rights_acl(dir, grant_sid_ptr, FILE_RIGHTS_MODIFY) }? {
                acl_guard.dirs.push(dir.clone());
            }
        }
        for dir in &args.allow_read {
            if unsafe { grant_directory_rights_acl(dir, grant_sid_ptr, FILE_RIGHTS_READ_EXEC) }? {
                acl_guard.dirs.push(dir.clone());
            }
        }
        Ok(())
    })();

    if let Err(err) = acl_result {
        eprintln!("sandbox: failed to configure sandbox ACLs: {err}");
        if !p_app_container_sid.is_null() {
            unsafe { FreeSid(p_app_container_sid) };
        }
        unsafe { CloseHandle(h_base_token) };
        return 3;
    }

    let h_job = match unsafe { create_job_object(args) } {
        Ok(j) => j,
        Err(err) => {
            eprintln!("sandbox: {err}");
            if !p_app_container_sid.is_null() {
                unsafe { FreeSid(p_app_container_sid) };
            }
            unsafe { CloseHandle(h_base_token) };
            return 4;
        }
    };
    CTRL_JOB_HANDLE.store(h_job as isize, Ordering::SeqCst);
    unsafe { SetConsoleCtrlHandler(Some(ctrl_handler), 1) };

    let cmd_str = args.command.iter().map(|a| quote_win32_arg(a)).collect::<Vec<_>>().join(" ");
    let mut cmd_wide = to_wide(&cmd_str);
    let cwd_path = if workspace.exists() { workspace.clone() } else { std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")) };
    let cwd_wide = to_wide_path(&cwd_path);

    let mut pi: PROCESS_INFORMATION = unsafe { zeroed() };
    let mut h_restricted: HANDLE = null_mut();
    let spawn_res: Result<(), String> = if enforce_app_container {
        let mut attr_size: usize = 0;
        unsafe { InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut attr_size) };
        let attr_list = unsafe { HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, attr_size) };
        if attr_list.is_null() {
            Err("HeapAlloc(ProcThreadAttributeList) failed".to_string())
        } else if unsafe { InitializeProcThreadAttributeList(attr_list, 1, 0, &mut attr_size) } == 0 {
            unsafe { HeapFree(GetProcessHeap(), 0, attr_list) };
            Err(format!("InitializeProcThreadAttributeList failed (win32={})", unsafe { GetLastError() }))
        } else {
            let mut sc = SECURITY_CAPABILITIES {
                AppContainerSid: p_app_container_sid,
                Capabilities: null_mut(),
                CapabilityCount: 0,
                Reserved: 0,
            };
            let upd = unsafe {
                UpdateProcThreadAttribute(
                    attr_list,
                    0,
                    PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
                    &mut sc as *mut _ as *mut _,
                    size_of::<SECURITY_CAPABILITIES>(),
                    null_mut(),
                    null_mut(),
                )
            };
            let desktop = to_wide("WinSta0\\Default");
            let res = if upd == 0 {
                Err(format!("UpdateProcThreadAttribute failed (win32={})", unsafe { GetLastError() }))
            } else {
                let mut si_ex: STARTUPINFOEXW = unsafe { zeroed() };
                si_ex.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
                si_ex.StartupInfo.lpDesktop = desktop.as_ptr() as *mut u16;
                si_ex.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
                si_ex.StartupInfo.hStdInput = unsafe { GetStdHandle(STD_INPUT_HANDLE) };
                si_ex.StartupInfo.hStdOutput = unsafe { GetStdHandle(STD_OUTPUT_HANDLE) };
                si_ex.StartupInfo.hStdError = unsafe { GetStdHandle(STD_ERROR_HANDLE) };
                si_ex.lpAttributeList = attr_list;

                let flags = EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT;
                let ok = unsafe {
                    CreateProcessW(
                        null(),
                        cmd_wide.as_mut_ptr(),
                        null(),
                        null(),
                        1,
                        flags,
                        null(),
                        cwd_wide.as_ptr(),
                        &si_ex.StartupInfo,
                        &mut pi,
                    )
                };
                if ok == 0 {
                    Err(format!("CreateProcessW(AppContainer) failed (win32={})", unsafe { GetLastError() }))
                } else {
                    Ok(())
                }
            };
            unsafe {
                DeleteProcThreadAttributeList(attr_list);
                HeapFree(GetProcessHeap(), 0, attr_list);
            }
            res
        }
    } else {
        let sids_res: Result<Vec<Vec<u8>>, String> = (|| {
            Ok(vec![
                unsafe { well_known_sid(WinAuthenticatedUserSid) }?,
                unsafe { well_known_sid(WinWorldSid) }?,
                unsafe { well_known_sid(WinBuiltinUsersSid) }?,
                logon_sid.clone(),
            ])
        })();
        match sids_res {
            Err(e) => Err(e),
            Ok(sid_vecs) => {
                let sids_sa: Vec<SID_AND_ATTRIBUTES> = sid_vecs
                    .iter()
                    .map(|v| SID_AND_ATTRIBUTES {
                        Sid: v.as_ptr() as PSID,
                        Attributes: 0,
                    })
                    .collect();
                let ok_rt = unsafe {
                    CreateRestrictedToken(
                        h_base_token,
                        DISABLE_MAX_PRIVILEGE,
                        0,
                        null(),
                        0,
                        null(),
                        sids_sa.len() as u32,
                        sids_sa.as_ptr(),
                        &mut h_restricted,
                    )
                };
                if ok_rt == 0 {
                    Err(format!("CreateRestrictedToken failed (win32={})", unsafe { GetLastError() }))
                } else {
                    let mut si: STARTUPINFOW = unsafe { zeroed() };
                    si.cb = size_of::<STARTUPINFOW>() as u32;
                    si.dwFlags = STARTF_USESTDHANDLES;
                    si.hStdInput = unsafe { GetStdHandle(STD_INPUT_HANDLE) };
                    si.hStdOutput = unsafe { GetStdHandle(STD_OUTPUT_HANDLE) };
                    si.hStdError = unsafe { GetStdHandle(STD_ERROR_HANDLE) };
                    let flags = CREATE_SUSPENDED | DETACHED_PROCESS | CREATE_UNICODE_ENVIRONMENT;
                    let ok = unsafe {
                        CreateProcessAsUserW(
                            h_restricted,
                            null(),
                            cmd_wide.as_mut_ptr(),
                            null(),
                            null(),
                            1,
                            flags,
                            null(),
                            cwd_wide.as_ptr(),
                            &si,
                            &mut pi,
                        )
                    };
                    if ok == 0 {
                        Err(format!("CreateProcessAsUserW failed (win32={})", unsafe { GetLastError() }))
                    } else {
                        Ok(())
                    }
                }
            }
        }
    };

    let final_code = match spawn_res {
        Err(err) => {
            eprintln!("sandbox: confinement failure: {err}");
            4
        }
        Ok(()) => {
            CTRL_PROC_HANDLE.store(pi.hProcess as isize, Ordering::SeqCst);
            if unsafe { AssignProcessToJobObject(h_job, pi.hProcess) } == 0 {
                let err = unsafe { GetLastError() };
                unsafe { TerminateProcess(pi.hProcess, 1) };
                eprintln!("sandbox: AssignProcessToJobObject failed (win32={err})");
                4
            } else if unsafe { ResumeThread(pi.hThread) } == u32::MAX {
                let err = unsafe { GetLastError() };
                unsafe { TerminateProcess(pi.hProcess, 1) };
                eprintln!("sandbox: ResumeThread failed (win32={err})");
                4
            } else {
                let start = Instant::now();
                let cpu_ticks_limit = args.cpu_time_ms.map(|ms| (ms as i64) * 10_000);
                let timeout_dur = args.timeout_ms.map(Duration::from_millis);
                let mut exit_override: Option<i32> = None;

                loop {
                    let mut slice_ms: u32 = 50;
                    if let Some(limit) = timeout_dur {
                        let elapsed = start.elapsed();
                        if elapsed >= limit {
                            eprintln!("sandbox: wall-clock timeout exceeded ({}ms); terminating job", limit.as_millis());
                            unsafe {
                                TerminateJobObject(h_job, 124);
                                WaitForSingleObject(pi.hProcess, 2000);
                            }
                            exit_override = Some(124);
                            break;
                        }
                        let rem_ms = (limit - elapsed).as_millis() as u32;
                        if rem_ms < slice_ms {
                            slice_ms = rem_ms.max(1);
                        }
                    }

                    let wait_res = unsafe { WaitForSingleObject(pi.hProcess, slice_ms) };
                    if wait_res != WAIT_TIMEOUT {
                        break;
                    }

                    if let Some(cpu_ticks) = cpu_ticks_limit {
                        let mut acct: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = unsafe { zeroed() };
                        let mut ret_len: u32 = 0;
                        let ok = unsafe {
                            QueryInformationJobObject(
                                h_job,
                                JobObjectBasicAccountingInformation,
                                &mut acct as *mut _ as *mut _,
                                size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                                &mut ret_len,
                            )
                        };
                        if ok != 0 && acct.TotalUserTime >= cpu_ticks {
                            eprintln!("sandbox: cpu time limit exceeded; terminating job");
                            unsafe {
                                TerminateJobObject(h_job, 125);
                                WaitForSingleObject(pi.hProcess, 2000);
                            }
                            exit_override = Some(125);
                            break;
                        }
                    }
                }

                if let Some(code) = exit_override {
                    code
                } else {
                    let mut raw_code: u32 = 1;
                    unsafe { GetExitCodeProcess(pi.hProcess, &mut raw_code) };
                    raw_code as i32
                }
            }
        }
    };

    CTRL_JOB_HANDLE.store(0, Ordering::SeqCst);
    CTRL_PROC_HANDLE.store(0, Ordering::SeqCst);
    unsafe {
        SetConsoleCtrlHandler(Some(ctrl_handler), 0);
        if !pi.hThread.is_null() {
            CloseHandle(pi.hThread);
        }
        if !pi.hProcess.is_null() {
            CloseHandle(pi.hProcess);
        }
        CloseHandle(h_job);
        if !h_restricted.is_null() {
            CloseHandle(h_restricted);
        }
        if !p_app_container_sid.is_null() {
            FreeSid(p_app_container_sid);
        }
        CloseHandle(h_base_token);
    }
    drop(acl_guard);
    final_code
}
