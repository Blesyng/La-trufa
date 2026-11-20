import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../apiClient', () => ({
  api: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../apiClient';
import {
  login,
  googleLogin,
  logout,
  register,
  forgotPassword,
  verifyResetCode,
  resetPassword,
  generate2FA,
  verify2FA,
  disable2FA,
  login2FA,
  changePassword,
  getMyAccount,
  updateEmail,
  updatePhone,
  linkGoogle,
  unlinkGoogle,
  exportMyData,
  requestAccountDeletion,
} from './auth';

const getMock = api.get as unknown as ReturnType<typeof vi.fn>;
const postMock = api.post as unknown as ReturnType<typeof vi.fn>;

describe('auth.ts', () => {
  beforeEach(() => {
    getMock.mockClear();
    postMock.mockClear();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('login and authentication', () => {
    it('login calls POST /auth/login with credentials', async () => {
      const credentials = { email: 'test@test.com', password: 'pass123' };
      await login(credentials);
      expect(postMock).toHaveBeenCalledWith('/auth/login', credentials);
    });

    it('googleLogin calls POST /auth/google-login with token', async () => {
      await googleLogin('google-token-xyz');
      expect(postMock).toHaveBeenCalledWith('/auth/google-login', { token: 'google-token-xyz' });
    });

    it('register calls POST /auth/register with data', async () => {
      const data = {
        name: 'John Doe',
        email: 'john@test.com',
        password: 'pass123',
      };
      await register(data);
      expect(postMock).toHaveBeenCalledWith('/auth/register', data);
    });

  });

  describe('logout', () => {
    it('logout calls POST /auth/logout', async () => {
      await logout();
      expect(postMock).toHaveBeenCalledWith('/auth/logout');
    });

    it('logout não grava nem lê nada no localStorage (token fica só no cookie)', async () => {
      localStorage.setItem('ladoces_user', 'user_data');
      await logout();
      expect(localStorage.getItem('ladoces_user')).toBe('user_data');
      expect(localStorage.length).toBe(1);
    });
  });

  describe('password reset', () => {
    it('forgotPassword calls POST /auth/forgot-password', async () => {
      await forgotPassword('test@test.com');
      expect(postMock).toHaveBeenCalledWith('/auth/forgot-password', { email: 'test@test.com' });
    });

    it('verifyResetCode calls POST /auth/verify-reset-code', async () => {
      await verifyResetCode('test@test.com', '123456');
      expect(postMock).toHaveBeenCalledWith('/auth/verify-reset-code', { email: 'test@test.com', code: '123456' });
    });

    it('resetPassword calls POST /auth/reset-password', async () => {
      const payload = { email: 'test@test.com', code: '123456', new_password: 'newpass' };
      await resetPassword(payload);
      expect(postMock).toHaveBeenCalledWith('/auth/reset-password', payload);
    });

    it('changePassword calls POST /auth/change-password', async () => {
      const data = { currentPassword: 'old', newPassword: 'new' };
      await changePassword(data);
      expect(postMock).toHaveBeenCalledWith('/auth/change-password', data);
    });
  });

  describe('2FA', () => {
    it('generate2FA calls POST /auth/2fa/generate', async () => {
      await generate2FA();
      expect(postMock).toHaveBeenCalledWith('/auth/2fa/generate');
    });

    it('verify2FA calls POST /auth/2fa/verify with token', async () => {
      await verify2FA('123456');
      expect(postMock).toHaveBeenCalledWith('/auth/2fa/verify', { token: '123456' });
    });

    it('disable2FA calls POST /auth/2fa/disable', async () => {
      await disable2FA();
      expect(postMock).toHaveBeenCalledWith('/auth/2fa/disable');
    });

    it('login2FA calls POST /auth/2fa/login-verify', async () => {
      await login2FA('user@test.com', '123456');
      expect(postMock).toHaveBeenCalledWith('/auth/2fa/login-verify', { username: 'user@test.com', token: '123456', pendingToken: undefined });
    });

    it('login2FA envia o pendingToken (prova do passo da senha)', async () => {
      await login2FA('user@test.com', '123456', 'jwt-pendente');
      expect(postMock).toHaveBeenCalledWith('/auth/2fa/login-verify', { username: 'user@test.com', token: '123456', pendingToken: 'jwt-pendente' });
    });
  });

  describe('account management', () => {
    it('getMyAccount calls GET /auth/me', async () => {
      await getMyAccount();
      expect(getMock).toHaveBeenCalledWith('/auth/me');
    });

    it('updateEmail calls POST /auth/update-email', async () => {
      const data = { new_email: 'newemail@test.com', current_password: 'pass123' };
      await updateEmail(data);
      expect(postMock).toHaveBeenCalledWith('/auth/update-email', data);
    });

    it('updatePhone calls POST /auth/update-phone', async () => {
      await updatePhone('+5511999999999');
      expect(postMock).toHaveBeenCalledWith('/auth/update-phone', { phone: '+5511999999999' });
    });
  });

  describe('Google account linking', () => {
    it('linkGoogle calls POST /auth/link-google', async () => {
      await linkGoogle('google-token-xyz');
      expect(postMock).toHaveBeenCalledWith('/auth/link-google', { google_token: 'google-token-xyz' });
    });

    it('unlinkGoogle calls POST /auth/unlink-google', async () => {
      await unlinkGoogle();
      expect(postMock).toHaveBeenCalledWith('/auth/unlink-google');
    });
  });

  describe('LGPD and account deletion', () => {
    it('exportMyData calls GET /auth/export-data with blob response', async () => {
      getMock.mockResolvedValueOnce({ data: new Blob(['test']) });
      await exportMyData();
      expect(getMock).toHaveBeenCalledWith('/auth/export-data', { responseType: 'blob' });
    });

    it('requestAccountDeletion calls POST /auth/request-account-deletion', async () => {
      await requestAccountDeletion('password123');
      expect(postMock).toHaveBeenCalledWith('/auth/request-account-deletion', { currentPassword: 'password123' });
    });
  });

});
