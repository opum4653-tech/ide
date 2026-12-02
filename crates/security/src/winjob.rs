use std::io;

#[cfg(windows)]
mod win32 {
    use std::ffi::c_void;

    pub type Handle = *mut c_void;
    pub const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;
    pub const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    pub const PROCESS_TERMINATE: u32 = 0x0001;
    pub const PROCESS_SET_QUOTA: u32 = 0x0100;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct IoCounters {
        pub read_operation_count: u64,
        pub write_operation_count: u64,
        pub other_operation_count: u64,
        pub read_transfer_count: u64,
        pub write_transfer_count: u64,
        pub other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct JobobjectBasicLimitInformation {
        pub per_process_user_time_limit: i64,
        pub per_job_user_time_limit: i64,
        pub limit_flags: u32,
        pub minimum_working_set_size: usize,
        pub maximum_working_set_size: usize,
        pub active_process_limit: u32,
        pub affinity: usize,
        pub priority_class: u32,
        pub scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct JobobjectExtendedLimitInformation {
        pub basic_limit_information: JobobjectBasicLimitInformation,
        pub io_info: IoCounters,
        pub process_memory_limit: usize,
        pub job_memory_limit: usize,
        pub peak_process_memory_used: usize,
        pub peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> Handle;
        pub fn SetInformationJobObject(
            h_job: Handle,
            job_object_info_class: u32,
            lp_job_object_info: *const c_void,
            cb_job_object_info_length: u32,
        ) -> i32;
        pub fn AssignProcessToJobObject(h_job: Handle, h_process: Handle) -> i32;
        pub fn TerminateJobObject(h_job: Handle, u_exit_code: u32) -> i32;
        pub fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> Handle;
        pub fn CloseHandle(h_object: Handle) -> i32;
    }
}

/// RAII Win32 Job Object guard with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
/// Automatically terminates the assigned process and all its descendant child processes
/// when dropped or explicitly terminated, preventing orphaned background process trees on Windows.
pub struct ProcessJobGuard {
    #[cfg(windows)]
    handle: win32::Handle,
}

#[cfg(windows)]
unsafe impl Send for ProcessJobGuard {}
#[cfg(windows)]
unsafe impl Sync for ProcessJobGuard {}

impl ProcessJobGuard {
    #[cfg(windows)]
    pub fn new() -> io::Result<Self> {
        let handle = unsafe { win32::CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()) };
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let mut info: win32::JobobjectExtendedLimitInformation = unsafe { std::mem::zeroed() };
        info.basic_limit_information.limit_flags = win32::JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let ok = unsafe {
            win32::SetInformationJobObject(
                handle,
                win32::JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                (&raw const info).cast(),
                std::mem::size_of::<win32::JobobjectExtendedLimitInformation>() as u32,
            )
        };
        if ok == 0 {
            let err = io::Error::last_os_error();
            unsafe { win32::CloseHandle(handle) };
            return Err(err);
        }
        Ok(Self { handle })
    }

    #[cfg(not(windows))]
    pub fn new() -> io::Result<Self> {
        Ok(Self {})
    }

    #[cfg(windows)]
    pub fn assign_pid(&self, pid: u32) -> io::Result<()> {
        let proc_handle = unsafe {
            win32::OpenProcess(win32::PROCESS_TERMINATE | win32::PROCESS_SET_QUOTA, 0, pid)
        };
        if proc_handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let assigned = unsafe { win32::AssignProcessToJobObject(self.handle, proc_handle) };
        let err = if assigned == 0 {
            Some(io::Error::last_os_error())
        } else {
            None
        };
        unsafe { win32::CloseHandle(proc_handle) };
        match err {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }

    #[cfg(not(windows))]
    pub fn assign_pid(&self, _pid: u32) -> io::Result<()> {
        Ok(())
    }

    #[cfg(windows)]
    pub fn terminate(&self, exit_code: u32) {
        unsafe {
            win32::TerminateJobObject(self.handle, exit_code);
        }
    }

    #[cfg(not(windows))]
    pub fn terminate(&self, _exit_code: u32) {}
}

impl Drop for ProcessJobGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        unsafe {
            if !self.handle.is_null() {
                win32::CloseHandle(self.handle);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::ProcessJobGuard;

    #[test]
    fn creates_job_object_guard_cleanly() {
        let guard = ProcessJobGuard::new().expect("ProcessJobGuard::new should succeed");
        guard.terminate(0);
    }
}
