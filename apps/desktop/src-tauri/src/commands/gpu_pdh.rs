use std::collections::BTreeMap;

// Windows exposes one counter instance per process and engine. Sum instances
// for each engine, then use the busiest engine as the adapter utilization.
fn aggregate_engines(rows: &[(String, f64)]) -> Vec<(String, f64)> {
    let mut engines: BTreeMap<(String, String), f64> = BTreeMap::new();
    for (name, value) in rows {
        if !value.is_finite() || *value < 0.0 {
            continue;
        }
        let Some((_, luid)) = name.split_once("_luid_") else {
            continue;
        };
        let Some((luid, rest)) = luid.split_once("_phys_") else {
            continue;
        };
        let Some((physical, rest)) = rest.split_once("_eng_") else {
            continue;
        };
        let engine = rest.split('_').next().unwrap_or_default();
        if luid.is_empty() || physical.is_empty() || engine.is_empty() {
            continue;
        }
        let adapter = format!("{luid} / {physical}");
        *engines.entry((adapter, engine.to_owned())).or_default() += value;
    }
    let mut adapters: BTreeMap<String, f64> = BTreeMap::new();
    for ((adapter, _), value) in engines {
        let peak = adapters.entry(adapter).or_default();
        *peak = peak.max(value.min(100.0));
    }
    adapters.into_iter().collect()
}

#[cfg(target_os = "windows")]
pub fn sample() -> Result<Vec<(String, f64)>, String> {
    use std::{mem::size_of, ptr, time::Duration};
    use windows_sys::Win32::System::Performance::*;

    struct Query(PDH_HQUERY);
    impl Drop for Query {
        fn drop(&mut self) {
            unsafe {
                PdhCloseQuery(self.0);
            }
        }
    }
    unsafe {
        let mut query = ptr::null_mut();
        if PdhOpenQueryW(ptr::null(), 0, &mut query) != 0 {
            return Err("Could not open Windows GPU performance counters.".into());
        }
        let _query = Query(query);
        let path: Vec<u16> = r"\GPU Engine(*)\Utilization Percentage"
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let mut counter = ptr::null_mut();
        let status = PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter);
        if status != 0 {
            return Err(format!(
                "Windows GPU engine counters are unavailable (PDH 0x{status:08X})."
            ));
        }
        if PdhCollectQueryData(query) != 0 {
            return Err("Could not sample Windows GPU counters.".into());
        }
        // Rate counters need two observations.
        std::thread::sleep(Duration::from_millis(250));
        if PdhCollectQueryData(query) != 0 {
            return Err("Could not collect Windows GPU counters.".into());
        }
        let mut bytes = 0u32;
        let mut count = 0u32;
        let status = PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut bytes,
            &mut count,
            ptr::null_mut(),
        );
        if status != PDH_MORE_DATA || bytes == 0 || bytes > 16 * 1024 * 1024 {
            return Err("No Windows GPU engine samples are available.".into());
        }
        // Word-aligned storage for the PDH structures and their strings.
        let mut buffer = vec![0usize; (bytes as usize).div_ceil(size_of::<usize>())];
        let items = buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, items) != 0
        {
            return Err("Could not read Windows GPU engine samples.".into());
        }
        let mut rows = Vec::new();
        for item in std::slice::from_raw_parts(items, count as usize) {
            if item.szName.is_null() || item.FmtValue.CStatus > 1 {
                continue;
            }
            let mut len = 0;
            while *item.szName.add(len) != 0 {
                len += 1;
            }
            let name = String::from_utf16_lossy(std::slice::from_raw_parts(item.szName, len));
            rows.push((name, item.FmtValue.Anonymous.doubleValue));
        }
        let samples = aggregate_engines(&rows);
        if samples.is_empty() {
            return Err("No valid Windows GPU engine samples are available.".into());
        }
        Ok(samples)
    }
}

#[cfg(test)]
mod tests {
    use super::aggregate_engines;

    #[test]
    fn sums_processes_per_engine_and_uses_busiest_engine() {
        let rows = vec![
            ("pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D".into(), 30.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D".into(), 40.0),
            ("pid_1_luid_0x0_0x1_phys_0_eng_1_engtype_Copy".into(), 50.0),
            ("invalid".into(), 99.0),
            (
                "pid_1_luid_0x0_0x2_phys_0_eng_0_engtype_3D".into(),
                f64::NAN,
            ),
        ];
        assert_eq!(aggregate_engines(&rows), vec![("0x0_0x1 / 0".into(), 70.0)]);
    }

    #[cfg(target_os = "windows")]
    #[test]
    #[ignore = "Requires Windows GPU performance counters"]
    fn live_windows_gpu_counters() {
        let samples = super::sample().expect("Windows GPU counters");
        assert!(!samples.is_empty());
        eprintln!("Windows GPU counters: {samples:?}");
    }
}
