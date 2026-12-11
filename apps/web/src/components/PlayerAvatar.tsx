import type { SeatIndex } from '@fifty-k/engine';

interface PlayerAvatarProps {
  seat: SeatIndex;
  isAi: boolean;
  size?: number;
}

const SEAT_COLORS: Record<SeatIndex, { bg: string; ring: string; accent: string }> = {
  0: { bg: '#2c2418', ring: '#e2b462', accent: '#f6d591' },
  1: { bg: '#182538', ring: '#60a5fa', accent: '#bfdbfe' },
  2: { bg: '#261d38', ring: '#a78bfa', accent: '#ddd6fe' },
  3: { bg: '#172d25', ring: '#34d399', accent: '#a7f3d0' },
};

export function PlayerAvatar({ seat, isAi, size = 28 }: PlayerAvatarProps) {
  const palette = SEAT_COLORS[seat];

  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: palette.bg,
        border: `1.5px solid ${palette.ring}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
      }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.68)}
        height={Math.round(size * 0.68)}
        viewBox="0 0 24 24"
        fill="none"
      >
        {seat === 0 && (
          <>
            <circle cx="12" cy="8.5" r="3.6" fill={palette.accent} />
            <path
              d="M5.5 19.5c0-3.2 2.9-5.2 6.5-5.2s6.5 2 6.5 5.2"
              stroke={palette.accent}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </>
        )}
        {seat === 1 && (
          <>
            <circle cx="12" cy="8.5" r="3.4" fill={palette.accent} />
            <path
              d="M8.5 7.5h7M6 19.5c.4-3 2.8-5 6-5s5.6 2 6 5"
              stroke={palette.accent}
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}
        {seat === 2 && (
          <>
            <circle cx="12" cy="8.5" r="3.5" fill={palette.accent} />
            <path
              d="M9 5.5l3-2 3 2M5.8 19.5c.4-3.1 2.9-5 6.2-5s5.8 1.9 6.2 5"
              stroke={palette.accent}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {seat === 3 && (
          <>
            <circle cx="12" cy="8.5" r="3.5" fill={palette.accent} />
            <path
              d="M6 19.5c.5-3.1 2.8-5 6-5s5.5 1.9 6 5"
              stroke={palette.accent}
              strokeWidth="2"
              strokeLinecap="round"
            />
            {isAi && (
              <circle cx="18.2" cy="5.8" r="2.2" fill={palette.ring} />
            )}
          </>
        )}
      </svg>
    </span>
  );
}
