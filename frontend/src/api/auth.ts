import client from './client';
import type { ApiResponse, AdminInfo } from '@/types';

const loginOptions = { timeout: 90_000 };

export async function warmAuthBackend(signal: AbortSignal) {
  const backend = import.meta.env.VITE_API_URL;
  if (backend) await fetch(new URL('/health', backend), { signal });
}

export interface AdminLoginResponse {
  token: string;
  admin: AdminInfo;
}

export interface RoomLoginResponse {
  token: string;
  room: { id: number; roomCode: string; name: string };
  username: string;
  displayName?: string;
}

export async function adminLogin(username: string, password: string) {
  const res = await client.post<ApiResponse<AdminLoginResponse>>('/auth/admin/login', {
    username,
    password,
  }, loginOptions);
  return res.data.data as AdminLoginResponse;
}

export async function joinRoomInvite(roomCode: string, inviteToken: string, displayName: string, password: string) {
  const res = await client.post<ApiResponse<RoomLoginResponse>>('/auth/room/invite', {
    roomCode, inviteToken, displayName, password,
  }, loginOptions);
  return res.data.data as RoomLoginResponse;
}
