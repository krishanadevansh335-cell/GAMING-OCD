use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use std::{env, fs, io::Read};

fn decode_text(value: &str) -> Result<String, String> {
    let bytes = STANDARD
        .decode(value.trim())
        .map_err(|_| "Invalid base64 encoding".to_owned())?;
    String::from_utf8(bytes).map_err(|_| "Invalid UTF-8 encoding".to_owned())
}

fn verify() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.len() != 3 {
        return Err("Usage: onyx-updater-verifier <artifact> <signature.sig> <version>".into());
    }
    let key = env::var("ONYX_UPDATER_PUBLIC_KEY")
        .map_err(|_| "Public updater key is missing".to_owned())?;
    let public_key = PublicKey::decode(&decode_text(&key)?)
        .map_err(|_| "Invalid updater public key".to_owned())?;
    let signature_file =
        fs::read_to_string(&args[1]).map_err(|e| format!("Cannot read signature: {e}"))?;
    let signature = Signature::decode(&decode_text(&signature_file)?)
        .map_err(|_| "Invalid updater signature".to_owned())?;
    // Tauri signs the version in the trusted comment. Check it after verifying the signature.
    let mut verifier = public_key
        .verify_stream(&signature)
        .map_err(|_| "Unsupported updater signature".to_owned())?;
    let mut artifact =
        fs::File::open(&args[0]).map_err(|e| format!("Cannot open artifact: {e}"))?;
    let mut buffer = [0u8; 65536];
    loop {
        let count = artifact
            .read(&mut buffer)
            .map_err(|e| format!("Cannot read artifact: {e}"))?;
        if count == 0 {
            break;
        }
        verifier.update(&buffer[..count]);
    }
    verifier
        .finalize()
        .map_err(|_| "Updater signature does not match the artifact or public key".to_owned())?;
    let version = signature
        .trusted_comment()
        .split('\t')
        .find_map(|field| field.strip_prefix("version:"));
    if version != Some(args[2].trim_start_matches('v')) {
        return Err("Signed version does not match the release version".into());
    }
    Ok(())
}

fn main() {
    if let Err(error) = verify() {
        eprintln!("{error}");
        std::process::exit(1);
    }
    println!("Updater artifact signature and version verified.");
}
