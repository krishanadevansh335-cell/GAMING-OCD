use serde::Serialize;
use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
    time::Duration,
};

const MAX_PACKET: usize = 8 * 1024 * 1024;
const PROTOCOL: u32 = 1;

#[derive(Clone, Serialize)]
pub struct LightDevice {
    id: String,
    name: String,
    vendor: String,
    leds: usize,
    color: Option<[u8; 3]>,
}

fn packet(stream: &mut impl Write, device: u32, kind: u32, payload: &[u8]) -> Result<(), String> {
    let mut header = Vec::with_capacity(16);
    header.extend_from_slice(b"ORGB");
    header.extend_from_slice(&device.to_le_bytes());
    header.extend_from_slice(&kind.to_le_bytes());
    header.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    stream
        .write_all(&header)
        .and_then(|_| stream.write_all(payload))
        .map_err(|e| e.to_string())
}
fn response(stream: &mut impl Read, expected: u32) -> Result<Vec<u8>, String> {
    for _ in 0..16 {
        let mut header = [0; 16];
        stream.read_exact(&mut header).map_err(|e| e.to_string())?;
        if &header[..4] != b"ORGB" {
            return Err("Invalid OpenRGB response.".into());
        }
        let kind = u32::from_le_bytes(header[8..12].try_into().unwrap());
        let size = u32::from_le_bytes(header[12..16].try_into().unwrap()) as usize;
        if size > MAX_PACKET {
            return Err("OpenRGB response exceeds the size limit.".into());
        }
        let mut data = vec![0; size];
        stream.read_exact(&mut data).map_err(|e| e.to_string())?;
        if kind == expected {
            return Ok(data);
        }
    }
    Err("Unexpected OpenRGB response.".into())
}
struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self.pos.checked_add(n).ok_or("Invalid OpenRGB data.")?;
        let bytes = self
            .data
            .get(self.pos..end)
            .ok_or("Truncated OpenRGB data.")?;
        self.pos = end;
        Ok(bytes)
    }
    fn u16(&mut self) -> Result<usize, String> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()) as usize)
    }
    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn string(&mut self) -> Result<String, String> {
        let n = self.u16()?;
        let bytes = self.take(n)?;
        Ok(String::from_utf8_lossy(bytes.strip_suffix(&[0]).unwrap_or(bytes)).into_owned())
    }
}
fn parse_device(index: u32, data: &[u8]) -> Result<LightDevice, String> {
    let mut r = Reader { data, pos: 0 };
    if r.u32()? as usize != data.len() {
        return Err("Invalid OpenRGB device size.".into());
    }
    r.u32()?; // device type
    let name = r.string()?;
    let vendor = r.string()?; // protocol 1
    r.string()?;
    r.string()?;
    let serial = r.string()?;
    let location = r.string()?;
    let modes = r.u16()?;
    r.u32()?;
    for _ in 0..modes {
        r.string()?;
        r.take(8 * 4)?; // value, flags, speed min/max, color min/max, speed, direction
        r.take(4)?; // color mode
        let colors = r.u16()?;
        r.take(colors * 4)?;
    }
    let zones = r.u16()?;
    for _ in 0..zones {
        r.string()?;
        r.take(4 * 4)?; // type and LED min/max/count
        let matrix = r.u16()?;
        r.take(matrix)?;
    }
    let leds = r.u16()?;
    for _ in 0..leds {
        r.string()?;
        r.u32()?;
    }
    let colors = r.u16()?;
    let bytes = r.take(colors * 4)?;
    let color = (colors > 0).then(|| [bytes[0], bytes[1], bytes[2]]);
    let mut hash = DefaultHasher::new();
    (index, &name, &vendor, &serial, &location).hash(&mut hash);
    Ok(LightDevice {
        id: format!("{index}:{}", hash.finish()),
        name,
        vendor,
        leds: if colors == leds { leds } else { 0 },
        color,
    })
}
fn connect() -> Result<TcpStream, String> {
    let addr: SocketAddr = "127.0.0.1:6742".parse().unwrap();
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).map_err(|_| {
        "OpenRGB is unavailable. Start its local SDK server on port 6742.".to_owned()
    })?;
    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(3)))
        .map_err(|e| e.to_string())?;
    packet(&mut stream, 0, 40, &PROTOCOL.to_le_bytes())?;
    let version = response(&mut stream, 40)?;
    if version.len() != 4 || u32::from_le_bytes(version[..4].try_into().unwrap()) < PROTOCOL {
        return Err("OpenRGB SDK protocol 1 or newer is required.".into());
    }
    packet(&mut stream, 0, 50, b"ONYX Launcher\0")?;
    Ok(stream)
}
fn devices(stream: &mut (impl Read + Write)) -> Result<Vec<LightDevice>, String> {
    packet(stream, 0, 0, &[])?;
    let count = response(stream, 0)?;
    if count.len() != 4 {
        return Err("Invalid OpenRGB controller count.".into());
    }
    let count = u32::from_le_bytes(count[..4].try_into().unwrap());
    if count > 256 {
        return Err("Too many OpenRGB controllers.".into());
    }
    let mut result = Vec::new();
    for index in 0..count {
        packet(stream, index, 1, &PROTOCOL.to_le_bytes())?;
        result.push(parse_device(index, &response(stream, 1)?)?);
    }
    Ok(result)
}

fn color_payload(leds: usize, color: [u8; 3]) -> Vec<u8> {
    let mut data = Vec::with_capacity(6 + leds * 4);
    data.extend_from_slice(&((6 + leds * 4) as u32).to_le_bytes());
    data.extend_from_slice(&(leds as u16).to_le_bytes());
    for _ in 0..leds {
        data.extend_from_slice(&[color[0], color[1], color[2], 0]);
    }
    data
}
#[tauri::command]
pub async fn lighting_list() -> Result<Vec<LightDevice>, String> {
    tokio::task::spawn_blocking(|| devices(&mut connect()?))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn lighting_set(id: String, color: [u8; 3]) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let mut stream = connect()?;
        let device = devices(&mut stream)?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or("Lighting device changed. Refresh the device list.")?;
        if device.leds == 0 {
            return Err("This device has no controllable LED colors.".into());
        }
        let index: u32 = id
            .split(':')
            .next()
            .unwrap_or("")
            .parse()
            .map_err(|_| "Invalid device ID.")?;
        // Select the controller's custom mode, then send the uniform LED color.
        packet(&mut stream, index, 1100, &[])?;
        let data = color_payload(device.leds, color);
        packet(&mut stream, index, 1050, &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Vec<u8> {
        fn string(out: &mut Vec<u8>, s: &str) {
            out.extend_from_slice(&((s.len() + 1) as u16).to_le_bytes());
            out.extend_from_slice(s.as_bytes());
            out.push(0);
        }
        let mut out = vec![0; 8];
        for s in ["Keyboard", "Vendor", "Description", "1", "serial", "usb"] {
            string(&mut out, s);
        }
        out.extend_from_slice(&0u16.to_le_bytes()); // modes
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // zones
        out.extend_from_slice(&1u16.to_le_bytes()); // LEDs
        string(&mut out, "LED");
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&[12, 34, 56, 0]);
        let size = out.len() as u32;
        out[..4].copy_from_slice(&size.to_le_bytes());
        out
    }
    #[test]
    fn parses_device_and_encodes_uniform_color() {
        let data = fixture();
        let device = parse_device(3, &data).unwrap();
        assert_eq!(device.name, "Keyboard");
        assert_eq!(device.color, Some([12, 34, 56]));
        assert_eq!(device.leds, 1);
        assert_eq!(
            color_payload(2, [1, 2, 3]),
            vec![14, 0, 0, 0, 2, 0, 1, 2, 3, 0, 1, 2, 3, 0]
        );
        for len in 0..data.len() {
            assert!(parse_device(0, &data[..len]).is_err());
        }
    }
    #[test]
    fn discovers_devices_from_sdk_packets() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            response(&mut stream, 0).unwrap();
            packet(&mut stream, 0, 0, &1u32.to_le_bytes()).unwrap();
            assert_eq!(response(&mut stream, 1).unwrap(), 1u32.to_le_bytes());
            packet(&mut stream, 0, 1, &fixture()).unwrap();
        });
        let list = devices(&mut TcpStream::connect(addr).unwrap()).unwrap();
        assert_eq!(list.len(), 1);
        server.join().unwrap();
    }
}
