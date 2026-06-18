use ring::{aead, pbkdf2};
use ring::aead::{Aad, LessSafeKey, UnboundKey, AES_256_GCM};
use std::num::NonZeroU32;

fn derive_key(password: &str, user_iden: &str) -> Vec<u8> {
    let mut key = vec![0u8; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(30000).unwrap(),
        user_iden.as_bytes(),
        password.as_bytes(),
        &mut key,
    );
    key
}

fn decode_base64(input: &str) -> Option<Vec<u8>> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(input.trim())
        .ok()
}

fn decrypt_aes_256_gcm(key: &[u8], nonce: &[u8], _aad: &[u8], ciphertext: &[u8], tag: &[u8]) -> Option<Vec<u8>> {
    let unbound_key = UnboundKey::new(&AES_256_GCM, key).ok()?;
    let nonce = aead::Nonce::try_assume_unique_for_key(nonce).ok()?;
    let key = LessSafeKey::new(unbound_key);
    let mut in_out = ciphertext.to_vec();
    in_out.extend_from_slice(tag);
    let plaintext = key.open_in_place(nonce, Aad::empty(), &mut in_out)
        .ok()?;
    Some(plaintext.to_vec())
}

fn try_decrypt_packed(ciphertext_b64: &str, key: &[u8]) -> Option<String> {
    let data = decode_base64(ciphertext_b64)?;
    if data.len() < 29 {
        return None;
    }
    if data[0] != b'1' {
        return None;
    }
    let tag = &data[1..17];
    let nonce = &data[17..29];
    let ciphertext = &data[29..];
    decrypt_aes_256_gcm(key, nonce, b"", ciphertext, tag)
        .and_then(|plaintext| String::from_utf8(plaintext).ok())
}

fn try_decrypt_json(encrypted: &serde_json::Value, key: &[u8]) -> Option<String> {
    let tag_str = encrypted.get("tag")?.as_str()?;
    let iv_str = encrypted.get("iv")?;
    let iv = if iv_str.is_string() {
        iv_str.as_str()?.to_string()
    } else {
        return None;
    };
    let ciphertext_str = encrypted.get("ciphertext")?.as_str()?;

    let tag = decode_base64(tag_str)?;
    let nonce = decode_base64(&iv)?;
    let ciphertext = decode_base64(ciphertext_str)?;

    if tag.len() != 16 || nonce.len() != 12 {
        return None;
    }
    decrypt_aes_256_gcm(key, &nonce, b"", &ciphertext, &tag)
        .and_then(|plaintext| String::from_utf8(plaintext).ok())
}

pub fn decrypt_sms_with_key(encrypted_data: &str, key: &[u8]) -> Option<String> {
    if let Some(result) = try_decrypt_packed(encrypted_data, key) {
        return Some(result);
    }
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(encrypted_data)
        && let Some(result) = try_decrypt_json(&val, key) {
            return Some(result);
        }
    None
}

#[allow(dead_code)]
pub fn decrypt_sms(encrypted_data: &str, password: &str, user_iden: &str) -> Option<String> {
    let key = derive_key(password, user_iden);
    decrypt_sms_with_key(encrypted_data, &key)
}

pub fn derive_encryption_key(password: &str, user_iden: &str) -> Vec<u8> {
    derive_key(password, user_iden)
}
