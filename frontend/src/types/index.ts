export type Role = 'admin' | 'guest';

export interface AdminInfo {
  id: number;
  username: string;
}

export interface RoomDeletionRequest {
  id: number;
  can_reset_access: boolean;
  phone_number: string;
  message: string;
  created_at: string;
  room: Pick<ChatRoom, 'id' | 'name' | 'room_code' | 'status'> | null;
}

export interface ChatRoom {
  id: number;
  room_code: string;
  name: string;
  status: 'open' | 'closed';
  created_at: string;
  closed_at: string | null;
  owner_managed?: boolean;
  online_count?: number;
  credential_count?: number;
}

export interface Credential {
  id: number;
  expires_at: string | null;
  is_active?: boolean;
  created_at: string;
}

export interface GeneratedCredential extends Credential {
  password: string;
  roomCode: string;
  joinUrl: string;
}

export interface ChatMention {
  id: string;
  start: number;
  end: number;
}

export type ReplyMessage = Pick<ChatMessage, 'sender_name' | 'content' | 'message_type' | 'deleted_at'> & {
  id: number | string;
};

export interface ChatMessage {
  id: number;
  sender_name: string;
  sender_presence_id?: string | null;
  socket_id?: string | null;
  content: string;
  mentions?: ChatMention[] | null;
  reply_to_id?: number | string | null;
  reply?: ReplyMessage | null;
  message_type: 'text' | 'system' | 'image' | 'file' | 'voice';
  file_url?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  created_at: string;
  owned?: boolean | null;
  edited_at?: string | null;
  deleted_at?: string | null;
}

export interface OnlineUser {
  id: number;
  display_name: string;
  socket_id: string;
  joined_at: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  errors?: { field: string; message: string }[];
}
