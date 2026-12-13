//! Synchronous, import-free WebAssembly. No filesystem, clock or process APIs.
//! Paths describe entries already resolved by the Host. Contents never cross this boundary.
mod files;
mod tasks;

mod bridge {
    use super::{files, tasks};
    use std::cell::RefCell;

    const MAX_INPUT: usize = 4 * 1024 * 1024;

    thread_local! {
        static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
        static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn ops_abi() -> u32 {
        1
    }

    // JS copies exactly len bytes to the slice. Rust owns both allocations,
    // and no caller can supply a pointer, capacity or length to deallocate.
    #[unsafe(no_mangle)]
    pub extern "C" fn reserve_input(len: usize) -> *mut u8 {
        if len > MAX_INPUT {
            return std::ptr::null_mut();
        }
        INPUT.with_borrow_mut(|input| {
            input.resize(len, 0);
            input.as_mut_ptr()
        })
    }

    fn compute(op: u32, input: &[u8], out: &mut Vec<u8>) -> serde_json::Result<()> {
        use serde_json::{from_slice, to_writer};
        match op {
            1 => to_writer(out, &files::directory(from_slice(input)?)),
            2 => to_writer(out, &files::deliveries(from_slice(input)?)),
            3 => to_writer(out, &files::unique(from_slice(input)?)),
            4 => to_writer(out, &tasks::plan(from_slice(input)?)),
            5 => to_writer(out, &tasks::verify(from_slice(input)?)),
            6 => to_writer(out, &tasks::coverage(from_slice(input)?)),
            7 => to_writer(out, &files::final_names(from_slice(input)?)),
            _ => Ok(()),
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn execute(op: u32) -> usize {
        INPUT.with_borrow(|input| {
            OUTPUT.with_borrow_mut(|out| {
                out.clear();
                if compute(op, input, out).is_ok() {
                    out.len()
                } else {
                    0
                }
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn result_ptr() -> *const u8 {
        OUTPUT.with_borrow(|output| output.as_ptr())
    }
}
