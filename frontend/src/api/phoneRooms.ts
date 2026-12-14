import client from './client';
import type { ApiResponse, ChatRoom, Credential, GeneratedCredential } from '@/types';
import type { RoomLoginResponse } from './auth';
import { readAuthSession } from './authSession';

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

export async function requestOwnerRoomDeletion(phone: string, message: string) {
  const { data } = await client.post<ApiResponse<never>>(`${base}/deletion-requests`, { phone, message });
  return data.message ?? 'Your request has been sent to the admin for review.';
}

export async function accessOwnerRoom(mode: 'setup' | 'login', phone: string, accessCode: string, roomName?: string) {
  const { data } = await client.post<ApiResponse<{ token: string }>>(`${base}/account/${mode}`, { phone, accessCode, roomName });
  if (!data.data?.token) throw new Error('Could not open your room account.');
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
  const session = readAuthSession();
  const previousGuestToken = session?.role === 'guest' && session.roomId === id ? session.token : undefined;
  const { data } = await client.post<ApiResponse<RoomLoginResponse>>(`${base}/room/${id}/join`,
    { displayName, previousGuestToken }, { headers: authorization(token) });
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
