use serde::Serialize;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// Maximum number of frame intervals retained in memory for statistics.
pub const FRAME_WINDOW_CAPACITY: usize = 6000;

/// Maximum number of recent frametimes returned to the UI sparkline.
pub const SPARKLINE_SAMPLES: usize = 120;

/// Column indices resolved from a PresentMon CSV header line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameColumns {
    pub process_id: usize,
    pub ms_between_presents: usize,
    pub swap_chain_address: Option<usize>,
    pub ms_between_display_change: Option<usize>,
    pub dropped: Option<usize>,
}

/// A single validated frame interval parsed from PresentMon output.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FrameSample {
    pub received_at: Instant,
    /// Interval between application `Present` calls (always > 0 and finite).
    pub presented_ms: f64,
    /// Interval between actual display changes, when reported and not dropped.
    pub displayed_ms: Option<f64>,
}

/// Aggregated frame-rate and frame-pacing metrics serialized to the UI.
#[derive(Debug, Clone, Serialize)]
pub struct FrameStats {
    pub pid: Option<u32>,
    /// Presented FPS calculated over intervals received in the last 1 second.
    pub fps: Option<f64>,
    /// Displayed FPS calculated over non-dropped display intervals in the last 1 second.
    pub displayed_fps: Option<f64>,
    /// Mean presented FPS across the retained window.
    pub average_fps: Option<f64>,
    /// 1% low FPS (inverse of mean slowest 1% of presented intervals).
    pub low_1_percent: Option<f64>,
    /// 0.1% low FPS (inverse of mean slowest 0.1% of presented intervals).
    pub low_0_1_percent: Option<f64>,
    /// Most recent presented frame interval (ms), if received within 2 seconds.
    pub frametime_ms: Option<f64>,
    /// Most recent displayed frame interval (ms), if available and within 2 seconds.
    pub displayed_frametime_ms: Option<f64>,
    /// Count of presented intervals in the retained window exceeding max(33.3 ms, 2 * median).
    pub stutter_count: usize,
    /// Bounded recent presented frame intervals (ms) for UI graphing.
    pub recent_frametimes_ms: Vec<f64>,
    /// Number of retained presented frame samples.
    pub samples: usize,
    /// Capture error or permission guidance, if any.
    pub error: Option<String>,
}

/// Bounded rolling window of frame samples for one target process.
#[derive(Default)]
pub struct FrameWindow {
    frames: VecDeque<FrameSample>,
}

impl FrameWindow {
    pub fn push(&mut self, sample: FrameSample) {
        if self.frames.len() == FRAME_WINDOW_CAPACITY {
            self.frames.pop_front();
        }
        self.frames.push_back(sample);
    }

    pub fn clear(&mut self) {
        self.frames.clear();
    }

    pub fn summarize(&self, pid: Option<u32>, error: Option<String>) -> FrameStats {
        let now = Instant::now();
        let recent_presented: Vec<f64> = self
            .frames
            .iter()
            .filter(|s| now.duration_since(s.received_at) <= Duration::from_secs(1))
            .map(|s| s.presented_ms)
            .collect();
        let recent_displayed: Vec<f64> = self
            .frames
            .iter()
            .filter(|s| now.duration_since(s.received_at) <= Duration::from_secs(1))
            .filter_map(|s| s.displayed_ms)
            .collect();

        let mut presented_desc: Vec<f64> = self.frames.iter().map(|s| s.presented_ms).collect();
        presented_desc.sort_by(|a, b| b.total_cmp(a));

        let low = |fraction: f64| -> Option<f64> {
            if presented_desc.is_empty() {
                return None;
            }
            let n = ((presented_desc.len() as f64 * fraction).ceil() as usize).max(1);
            let mean = presented_desc[..n].iter().sum::<f64>() / n as f64;
            (mean > 0.0).then_some(1000.0 / mean)
        };

        let stutter_count = if presented_desc.is_empty() {
            0
        } else {
            let median = presented_desc[presented_desc.len() / 2];
            let threshold = (median * 2.0).max(33.3);
            presented_desc.iter().filter(|&&ms| ms > threshold).count()
        };

        let start = self.frames.len().saturating_sub(SPARKLINE_SAMPLES);
        let recent_frametimes_ms = self
            .frames
            .iter()
            .skip(start)
            .map(|s| s.presented_ms)
            .collect();

        FrameStats {
            pid,
            fps: (!recent_presented.is_empty()).then(|| {
                1000.0 * recent_presented.len() as f64 / recent_presented.iter().sum::<f64>()
            }),
            displayed_fps: (!recent_displayed.is_empty()).then(|| {
                1000.0 * recent_displayed.len() as f64 / recent_displayed.iter().sum::<f64>()
            }),
            average_fps: (!presented_desc.is_empty())
                .then(|| 1000.0 * presented_desc.len() as f64 / presented_desc.iter().sum::<f64>()),
            low_1_percent: low(0.01),
            low_0_1_percent: low(0.001),
            frametime_ms: self
                .frames
                .back()
                .filter(|s| now.duration_since(s.received_at) <= Duration::from_secs(2))
                .map(|s| s.presented_ms),
            displayed_frametime_ms: self
                .frames
                .iter()
                .rev()
                .filter(|s| now.duration_since(s.received_at) <= Duration::from_secs(2))
                .find_map(|s| s.displayed_ms),
            stutter_count,
            recent_frametimes_ms,
            samples: presented_desc.len(),
            error,
        }
    }
}

/// Parses one PresentMon CSV line (handles quoted fields such as application names).
pub fn csv_fields(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = line.trim_end().chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            ',' if !quoted => fields.push(std::mem::take(&mut field)),
            _ => field.push(c),
        }
    }
    fields.push(field);
    fields
}

/// Extracts required and optional column indices from a PresentMon CSV header.
/// Matches column names case-insensitively because PresentMon v2.6.1 `--v1_metrics`
/// emits `msBetweenPresents` / `msBetweenDisplayChange` (lowercase `ms`).
pub fn frame_columns(header: &str) -> Option<FrameColumns> {
    let fields = csv_fields(header);
    let find = |name: &str| {
        fields
            .iter()
            .position(|v| v.trim().eq_ignore_ascii_case(name))
    };
    Some(FrameColumns {
        process_id: find("ProcessID")?,
        ms_between_presents: find("MsBetweenPresents")?,
        swap_chain_address: find("SwapChainAddress"),
        ms_between_display_change: find("MsBetweenDisplayChange"),
        dropped: find("Dropped"),
    })
}

/// Parses a single CSV row for the target PID and primary swap chain.
pub fn parse_frame_sample(
    line: &str,
    cols: FrameColumns,
    pid: u32,
    chain: &mut Option<String>,
) -> Option<FrameSample> {
    let fields = csv_fields(line);
    if fields.get(cols.process_id)?.trim().parse::<u32>().ok()? != pid {
        return None;
    }
    let presented_ms = fields
        .get(cols.ms_between_presents)?
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)?;

    // Startup rows can lack a valid interval. Do not lock onto their swap chain.
    if let Some(index) = cols.swap_chain_address {
        let value = fields.get(index)?.trim();
        if let Some(existing) = chain {
            if existing != value {
                return None;
            }
        } else {
            *chain = Some(value.to_owned());
        }
    }

    let is_dropped = cols
        .dropped
        .and_then(|idx| fields.get(idx))
        .is_some_and(|v| v.trim() == "1" || v.trim().eq_ignore_ascii_case("true"));

    let displayed_ms = if is_dropped {
        None
    } else {
        cols.ms_between_display_change
            .and_then(|idx| fields.get(idx))
            .and_then(|v| v.trim().parse::<f64>().ok())
            .filter(|v| v.is_finite() && *v > 0.0)
    };

    Some(FrameSample {
        received_at: Instant::now(),
        presented_ms,
        displayed_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_target_pid_and_swapchain_with_displayed_delta() {
        let cols = frame_columns(
            "Application,ProcessID,SwapChainAddress,Dropped,MsBetweenPresents,MsBetweenDisplayChange",
        )
        .unwrap();
        let mut chain = None;

        let ok =
            parse_frame_sample("\"game, name\",42,abc,0,16.5,16.6", cols, 42, &mut chain).unwrap();
        assert_eq!(ok.presented_ms, 16.5);
        assert_eq!(ok.displayed_ms, Some(16.6));

        let dropped = parse_frame_sample("game,42,abc,1,8.3,16.6", cols, 42, &mut chain).unwrap();
        assert_eq!(dropped.presented_ms, 8.3);
        assert_eq!(dropped.displayed_ms, None);

        assert!(parse_frame_sample("game,43,abc,0,12,12", cols, 42, &mut chain).is_none());
        assert!(parse_frame_sample("game,42,def,0,12,12", cols, 42, &mut chain).is_none());
        assert!(parse_frame_sample("game,42,abc,0,NaN,12", cols, 42, &mut chain).is_none());
    }

    #[test]
    fn invalid_startup_row_does_not_select_a_swap_chain() {
        let cols = frame_columns("ProcessID,SwapChainAddress,MsBetweenPresents").unwrap();
        let mut chain = None;
        assert!(parse_frame_sample("42,0x0,NA", cols, 42, &mut chain).is_none());
        assert!(chain.is_none());
        assert!(parse_frame_sample("42,0x123,16.7", cols, 42, &mut chain).is_some());
        assert_eq!(chain.as_deref(), Some("0x123"));
    }

    #[test]
    fn calculates_fps_lows_displayed_fps_and_stutters() {
        let mut window = FrameWindow::default();
        let now = Instant::now();
        for _ in 0..99 {
            window.push(FrameSample {
                received_at: now,
                presented_ms: 10.0,
                displayed_ms: Some(10.0),
            });
        }
        window.push(FrameSample {
            received_at: now,
            presented_ms: 50.0,
            displayed_ms: None,
        });

        let stats = window.summarize(Some(42), None);
        assert_eq!(stats.samples, 100);
        assert_eq!(stats.low_1_percent, Some(1000.0 / 50.0));
        assert_eq!(stats.displayed_fps, Some(100.0));
        assert_eq!(stats.stutter_count, 1);
        assert_eq!(stats.recent_frametimes_ms.len(), 100);
    }

    #[test]
    fn parses_real_presentmon_v261_lowercase_header_and_row() {
        let header = "Application,ProcessID,SwapChainAddress,Runtime,SyncInterval,PresentFlags,Dropped,TimeInSeconds,msInPresentAPI,msBetweenPresents,AllowsTearing,PresentMode,msUntilRenderComplete,msUntilDisplayed,msBetweenDisplayChange,msFlipDelay,msUntilRenderStart,msGPUActive,msSinceInput";
        let row = "<unknown>,1656,0x0000000000000000,Other,-1,0,0,2.00309500000000,0.00000000000000,996.05950000000007,0,Hardware: Legacy Flip,0.10890000000000,2.90030000000000,995.61120000000005,0.00000000000000,-996.03750000000002,0.46360000000000,0.00000000000000";
        let cols = frame_columns(header).unwrap();
        let mut chain = None;
        let sample = parse_frame_sample(row, cols, 1656, &mut chain).unwrap();
        assert!((sample.presented_ms - 996.0595).abs() < 0.001);
        assert!((sample.displayed_ms.unwrap() - 995.6112).abs() < 0.001);
    }

    #[test]
    fn enforces_bounded_window_capacity() {
        let mut window = FrameWindow::default();
        let now = Instant::now();
        for _ in 0..(FRAME_WINDOW_CAPACITY + 25) {
            window.push(FrameSample {
                received_at: now,
                presented_ms: 8.0,
                displayed_ms: Some(8.0),
            });
        }
        let stats = window.summarize(Some(1), None);
        assert_eq!(stats.samples, FRAME_WINDOW_CAPACITY);
        assert_eq!(stats.recent_frametimes_ms.len(), SPARKLINE_SAMPLES);
    }
}
