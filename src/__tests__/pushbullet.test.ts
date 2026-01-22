import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { PushbulletClient, PushbulletUser } from '../api/pushbullet.ts';
import axios from 'axios';

// Mock axios
jest.mock('axios');
const mockAxios = axios as jest.Mocked<typeof axios>;

describe('PushbulletClient', () => {
    let client: PushbulletClient;
    const mockToken = 'test_token_12345';
    const baseUrl = 'https://api.pushbullet.com/v2';

    beforeEach(() => {
        jest.clearAllMocks();
        client = new PushbulletClient(mockToken);
    });

    describe('constructor', () => {
        it('should create instance with provided token', () => {
            const newClient = new PushbulletClient('another_token');
            expect(newClient).toBeInstanceOf(PushbulletClient);
        });
    });

    describe('getCurrentUser', () => {
        it('should fetch current user data successfully', async () => {
            const mockUserData: PushbulletUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };

            mockAxios.get.mockResolvedValue({
                data: mockUserData,
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as any
            });

            const user = await client.getCurrentUser();

            expect(user).toEqual(mockUserData);
            expect(mockAxios.get).toHaveBeenCalledWith(
                `${baseUrl}/users/me`,
                {
                    headers: { 'Access-Token': mockToken }
                }
            );
        });

        it('should use correct endpoint and headers', async () => {
            const mockUserData: PushbulletUser = {
                iden: 'user456',
                email: 'another@example.com',
                name: 'Another User'
            };

            mockAxios.get.mockResolvedValue({
                data: mockUserData,
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as any
            });

            await client.getCurrentUser();

            expect(mockAxios.get).toHaveBeenCalledTimes(1);
            expect(mockAxios.get).toHaveBeenCalledWith(
                'https://api.pushbullet.com/v2/users/me',
                expect.objectContaining({
                    headers: expect.objectContaining({
                        'Access-Token': mockToken
                    })
                })
            );
        });

        it('should handle API errors', async () => {
            const errorMessage = 'Unauthorized';
            mockAxios.get.mockRejectedValue(new Error(errorMessage));

            await expect(client.getCurrentUser()).rejects.toThrow(errorMessage);
            expect(mockAxios.get).toHaveBeenCalledTimes(1);
        });

        it('should handle network errors', async () => {
            mockAxios.get.mockRejectedValue(new Error('Network Error'));

            await expect(client.getCurrentUser()).rejects.toThrow('Network Error');
        });

        it('should handle 401 unauthorized response', async () => {
            const error = {
                response: {
                    status: 401,
                    data: { error: { message: 'Invalid Access Token' } }
                }
            };
            mockAxios.get.mockRejectedValue(error);

            await expect(client.getCurrentUser()).rejects.toEqual(error);
        });

        it('should handle 403 forbidden response', async () => {
            const error = {
                response: {
                    status: 403,
                    data: { error: { message: 'Access Denied' } }
                }
            };
            mockAxios.get.mockRejectedValue(error);

            await expect(client.getCurrentUser()).rejects.toEqual(error);
        });

        it('should handle 404 not found response', async () => {
            const error = {
                response: {
                    status: 404,
                    data: { error: { message: 'Not Found' } }
                }
            };
            mockAxios.get.mockRejectedValue(error);

            await expect(client.getCurrentUser()).rejects.toEqual(error);
        });

        it('should handle 500 server error response', async () => {
            const error = {
                response: {
                    status: 500,
                    data: { error: { message: 'Internal Server Error' } }
                }
            };
            mockAxios.get.mockRejectedValue(error);

            await expect(client.getCurrentUser()).rejects.toEqual(error);
        });

        it('should return user with all required fields', async () => {
            const mockUserData: PushbulletUser = {
                iden: 'iden_value',
                email: 'user@test.com',
                name: 'Full Name'
            };

            mockAxios.get.mockResolvedValue({
                data: mockUserData,
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as any
            });

            const user = await client.getCurrentUser();

            expect(user).toHaveProperty('iden');
            expect(user).toHaveProperty('email');
            expect(user).toHaveProperty('name');
            expect(typeof user.iden).toBe('string');
            expect(typeof user.email).toBe('string');
            expect(typeof user.name).toBe('string');
        });

        it('should handle user data with additional fields', async () => {
            const mockUserData = {
                iden: 'user789',
                email: 'extra@example.com',
                name: 'Extra User',
                created: 1234567890,
                modified: 1234567899,
                max_upload_size: 26214400
            };

            mockAxios.get.mockResolvedValue({
                data: mockUserData,
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as any
            });

            const user = await client.getCurrentUser();

            expect(user.iden).toBe('user789');
            expect(user.email).toBe('extra@example.com');
            expect(user.name).toBe('Extra User');
        });

        it('should work with different tokens', async () => {
            const newToken = 'different_token_67890';
            const newClient = new PushbulletClient(newToken);

            const mockUserData: PushbulletUser = {
                iden: 'different_user',
                email: 'different@example.com',
                name: 'Different User'
            };

            mockAxios.get.mockResolvedValue({
                data: mockUserData,
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as any
            });

            await newClient.getCurrentUser();

            expect(mockAxios.get).toHaveBeenCalledWith(
                `${baseUrl}/users/me`,
                {
                    headers: { 'Access-Token': newToken }
                }
            );
        });
    });
});
