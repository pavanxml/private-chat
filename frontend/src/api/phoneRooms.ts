import client from './client';
import type { ApiResponse, ChatRoom, Credential, GeneratedCredential } from '@/types';
import type { RoomLoginResponse } from './auth';

const base = '/phone-rooms';
const sessionKey = 'pc_room_owner_token';

export function readOwnerToken() {
  try { return sessionStorage.getItem(sessionKey); } catch { return null; }
}

export function saveOwnerToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(sessionKey, token);
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // A session can still be used on the current page.
  }
}

const authorization = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function requestRoomCode(phone: string) {
  const { data } = await client.post<ApiResponse<{ challenge: string }>>(`${base}/verification/start`, { phone });
  if (!data.data?.challenge) throw new Error('No verification code was issued. Try again.');
  return data.data.challenge;
}

export async function verifyRoomCode(challenge: string, code: string) {
  const { data } = await client.post<ApiResponse<{ token: string }>>(`${base}/verification/check`, { challenge, code });
  if (!data.data?.token) throw new Error('Verify your mobile number again.');
  return data.data.token;
}

export async function accessOwnerRoom(mode: 'setup' | 'login', phone: string, accessCode: string) {
  const { data } = await client.post<ApiResponse<{ token: string }>>(`${base}/account/${mode}`, { phone, accessCode });
  if (!data.data?.token) throw new Error('Could not open your room account.');
  return data.data.token;
}

export async function recoverOwnerAccess(token: string, accessCode: string) {
  const { data } = await client.post<ApiResponse<{ token: string }>>(`${base}/account/recover`, { accessCode }, { headers: authorization(token) });
  if (!data.data?.token) throw new Error('Could not recover your room.');
  return data.data.token;
}

export async function getOwnerRoom(token: string, signal?: AbortSignal) {
  const { data } = await client.get<ApiResponse<ChatRoom | null>>(`${base}/room`, { headers: authorization(token), signal });
  return data.data ?? null;
}

export async function createOwnerRoom(token: string, name: string) {
  const { data } = await client.post<ApiResponse<ChatRoom>>(`${base}/room`, { name }, { headers: authorization(token) });
  if (!data.data) throw new Error('The room could not be created.');
  return data.data;
}

export async function createRoomInvite(token: string, id: number) {
  const { data } = await client.post<ApiResponse<GeneratedCredential>>(`${base}/room/${id}/invites`, {}, { headers: authorization(token) });
  if (!data.data) throw new Error('An invite could not be created.');
  return data.data;
}

export async function joinOwnerRoom(token: string, id: number, displayName: string) {
  const { data } = await client.post<ApiResponse<RoomLoginResponse>>(`${base}/room/${id}/join`, { displayName }, { headers: authorization(token) });
  if (!data.data) throw new Error('The room could not be opened.');
  return data.data;
}

export async function listRoomInvites(token: string, id: number) {
  const { data } = await client.get<ApiResponse<Credential[]>>(`${base}/room/${id}/invites`, { headers: authorization(token) });
  return data.data ?? [];
}

export async function revokeRoomInvite(token: string, roomId: number, inviteId: number) {
  await client.patch(`${base}/room/${roomId}/invites/${inviteId}/revoke`, {}, { headers: authorization(token) });
}

export async function deleteOwnerRoom(token: string, id: number) {
  await client.delete(`${base}/room/${id}`, { headers: authorization(token) });
}
