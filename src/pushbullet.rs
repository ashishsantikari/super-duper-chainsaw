use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct PushbulletUser {
    pub iden: String,
    pub email: String,
    pub name: String,
}

pub struct PushbulletClient {
    token: String,
    client: reqwest::Client,
}

impl PushbulletClient {
    pub fn new(token: &str) -> Self {
        Self {
            token: token.to_string(),
            client: reqwest::Client::new(),
        }
    }

    pub async fn get_current_user(&self) -> Result<PushbulletUser, reqwest::Error> {
        let resp = self
            .client
            .get("https://api.pushbullet.com/v2/users/me")
            .header("Access-Token", &self.token)
            .send()
            .await?;

        let resp = resp.error_for_status()?;
        resp.json::<PushbulletUser>().await
    }
}
