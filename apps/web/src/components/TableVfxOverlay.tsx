import type React from 'react';
import { Flame, ShieldAlert, Sparkles, Swords } from 'lucide-react';

export interface ActiveVfx {
  id: number;
  kind:
    | 'JOKER_BOMB'
    | 'BOMB_2222'
    | 'BOMB_4'
    | 'REAL_50K'
    | 'FAKE_50K'
    | 'DECLARE';
  title: string;
  subtitle: string;
  suitSymbol?: string;
}

interface TableVfxOverlayProps {
  activeVfx: ActiveVfx | null;
}

const SPARK_ANGLES = Array.from({ length: 12 }, (_, i) => i * 30);

export function TableVfxOverlay({ activeVfx }: TableVfxOverlayProps) {
  if (!activeVfx) return null;

  if (activeVfx.kind === 'JOKER_BOMB') {
    return (
      <div key={activeVfx.id} className="vfx-overlay" aria-hidden="true">
        <div className="vfx-vignette-flash" />
        <div className="vfx-shockwave" />
        <div className="vfx-shockwave secondary" />
        {SPARK_ANGLES.map((deg) => (
          <div
            key={deg}
            className="vfx-spark"
            style={{ '--deg': `${deg}deg` } as React.CSSProperties}
          />
        ))}
        <div className="vfx-joker-pair">
          <div className="vfx-joker-cards">
            <img
              src="./cards/JOKER_S.webp"
              alt=""
              className="vfx-joker-card-left"
              draggable={false}
            />
            <img
              src="./cards/JOKER_B.webp"
              alt=""
              className="vfx-joker-card-right"
              draggable={false}
            />
          </div>
          <div className="vfx-crest joker-style">
            <div className="vfx-title">{activeVfx.title}</div>
            <div className="vfx-subtitle">{activeVfx.subtitle}</div>
          </div>
        </div>
      </div>
    );
  }

  if (activeVfx.kind === 'DECLARE') {
    return (
      <div key={activeVfx.id} className="vfx-overlay" aria-hidden="true">
        <div className="vfx-declare-ribbon">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 4,
            }}
          >
            <Swords size={28} color="#fde047" />
            <span className="vfx-title">{activeVfx.title}</span>
            <Swords size={28} color="#fde047" />
          </div>
          <div className="vfx-subtitle">{activeVfx.subtitle}</div>
        </div>
      </div>
    );
  }

  if (activeVfx.kind === 'BOMB_2222' || activeVfx.kind === 'BOMB_4') {
    return (
      <div key={activeVfx.id} className="vfx-overlay" aria-hidden="true">
        <div className="vfx-shockwave" />
        {SPARK_ANGLES.filter((_, i) => i % 2 === 0).map((deg) => (
          <div
            key={deg}
            className="vfx-spark"
            style={{ '--deg': `${deg}deg` } as React.CSSProperties}
          />
        ))}
        <div className="vfx-crest bomb-style">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {activeVfx.kind === 'BOMB_2222' ? (
              <ShieldAlert size={26} color="#fb923c" />
            ) : (
              <Flame size={26} color="#fb923c" />
            )}
            <span className="vfx-title">{activeVfx.title}</span>
          </div>
          <div className="vfx-subtitle">{activeVfx.subtitle}</div>
        </div>
      </div>
    );
  }

  // REAL_50K or FAKE_50K
  return (
    <div key={activeVfx.id} className="vfx-overlay" aria-hidden="true">
      <div className="vfx-crest fiftyk-style">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={24} color="#facc15" />
          <span className="vfx-title">
            {activeVfx.suitSymbol ? `${activeVfx.suitSymbol} ` : ''}
            {activeVfx.title}
          </span>
        </div>
        <div className="vfx-subtitle">{activeVfx.subtitle}</div>
      </div>
    </div>
  );
}
