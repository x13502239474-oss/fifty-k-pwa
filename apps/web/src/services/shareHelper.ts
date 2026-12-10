export function buildInviteUrl(roomCode: string): string {
  const envOrigin = (import.meta.env.VITE_PUBLIC_ORIGIN as string | undefined)?.trim();
  const baseUrl = envOrigin
    ? envOrigin.replace(/\/+$/, '')
    : `${window.location.origin}${window.location.pathname.replace(/\/room\/.*$/, '').replace(/\/+$/, '')}`;
  return `${baseUrl}/?room=${roomCode.toUpperCase()}`;
}

export function buildWeChatInviteText(roomCode: string): string {
  const url = buildInviteUrl(roomCode);
  return `来玩五十K！我创建了一个私人房间，点击链接即可加入：房间号${roomCode.toUpperCase()}，邀请链接${url}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function nativeShareInvite(roomCode: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  try {
    await navigator.share({
      title: `五十K 私人房间 ${roomCode}`,
      text: buildWeChatInviteText(roomCode),
      url: buildInviteUrl(roomCode),
    });
    return true;
  } catch {
    return false;
  }
}
