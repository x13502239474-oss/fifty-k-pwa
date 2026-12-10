import { io, type Socket } from 'socket.io-client';
import { loadProfile, loadSettings, saveProfile } from '../storage/localStore.js';

export function resolveBackendUrl(): string {
  const settings = loadSettings();
  if (settings.serverUrl.trim()) {
    return settings.serverUrl.trim().replace(/\/+$/, '');
  }
  const envUrl = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  // If hosted on GitHub Pages without a configured backend URL, return empty to prompt configuration
  if (window.location.hostname.endsWith('github.io')) {
    return '';
  }
  return window.location.origin;
}

export async function ensureGuestAuth(
  nickname: string,
): Promise<{ playerId: string; playerToken: string; nickname: string }> {
  const baseUrl = resolveBackendUrl();
  if (!baseUrl) {
    throw new Error(
      '当前静态站点未配置在线对战服务器地址，请在「设置」中填入已部署的后端服务 URL，或通过本地/Docker 服务运行。',
    );
  }
  const profile = loadProfile();
  const res = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nickname: nickname || profile.nickname || '牌友',
      playerToken: profile.playerToken ?? undefined,
    }),
  });
  if (!res.ok) {
    throw new Error(`服务器认证失败 (${res.status})`);
  }
  const data = (await res.json()) as {
    playerId: string;
    playerToken: string;
    nickname: string;
  };
  saveProfile(data);
  return data;
}

export function connectRoomSocket(playerToken: string): Socket {
  const baseUrl = resolveBackendUrl();
  if (!baseUrl) {
    throw new Error('未配置后端服务器 URL');
  }
  return io(baseUrl, {
    auth: { playerToken },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1200,
  });
}

export function emitWithAck<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('服务器响应超时'));
    }, 8000);
    socket.emit(event, payload, (res: T) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}
