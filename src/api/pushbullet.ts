import axios from 'axios';

export interface PushbulletUser {
    iden: string;
    email: string;
    name: string;
}

export class PushbulletClient {
    private token: string;
    private baseUrl = 'https://api.pushbullet.com/v2';

    constructor(token: string) {
        this.token = token;
    }

    async getCurrentUser(): Promise<PushbulletUser> {
        const response = await axios.get(`${this.baseUrl}/users/me`, {
            headers: { 'Access-Token': this.token }
        });
        return response.data;
    }
}
