use keyring::Entry;

const SERVICE_NAME: &str = "pbsms";

pub fn store_token(account_name: &str, token: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, account_name)
        .map_err(|e| format!("Keychain error: {}", e))?;
    entry.set_password(token)
        .map_err(|e| format!("Failed to store token in keychain: {}", e))?;
    Ok(())
}

pub fn get_token(account_name: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(SERVICE_NAME, account_name)
        .map_err(|e| format!("Keychain error: {}", e))?;
    match entry.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read token from keychain: {}", e)),
    }
}

pub fn delete_token(account_name: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, account_name)
        .map_err(|e| format!("Keychain error: {}", e))?;
    entry.delete_credential()
        .map_err(|e| format!("Failed to delete token from keychain: {}", e))?;
    Ok(())
}
