import { PIACPRO_LOGO_ICON } from '../lib/logoImage';

export default function PiacLogo({
  variant = 'lockup',
  className = '',
  alt = 'PiacPro – Magyar közösségi piactér',
  loading = 'eager',
  showSubtitle = true,
}: {
  variant?: 'lockup' | 'icon';
  className?: string;
  alt?: string;
  /** Láblécben/dialogban 'lazy' érdemes; fejlécben az alapértelmezett 'eager'. */
  loading?: 'eager' | 'lazy';
  /** Fejlécben kikapcsolható, hogy mobilon ne legyen olvashatatlan apró szöveg. */
  showSubtitle?: boolean;
}) {
  if (variant === 'icon') {
    return (
      <img
        src={PIACPRO_LOGO_ICON}
        alt={alt}
        className={`piac-logo ${className}`}
        style={{
          backgroundColor: 'transparent',
          padding: '7%',
          boxSizing: 'border-box' as const,
          objectFit: 'contain' as const,
          boxShadow: 'none',
          outline: 'none',
          filter: 'contrast(1.22) saturate(1.16) brightness(0.97)',
        }}
        width={256}
        height={256}
        draggable={false}
        loading={loading}
        decoding="async"
      />
    );
  }

  return (
    <svg
      viewBox="0 0 190 68"
      className={`piac-logo piac-logo-lockup ${className}`}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
    >
      <g fill="none" stroke="#7a1f2b" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M95 2.5 106 13.5 95 24.5 84 13.5Z" />
        <path d="M95 7.5 101 13.5 95 19.5 89 13.5Z" fill="#7a1f2b" fillOpacity="0.12" />
      </g>
      <circle cx="95" cy="13.5" r="1.7" fill="#7a1f2b" />
      <text
        x="95"
        y="47"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="34"
        fontWeight="600"
        letterSpacing="-0.4"
      >
        <tspan fill="#211d1a">Piac</tspan>
        <tspan fill="#7a1f2b">Pro</tspan>
      </text>
      {showSubtitle && (
        <text
          className="piac-logo-subtitle"
          x="95"
          y="63"
          textAnchor="middle"
          textLength="168"
          lengthAdjust="spacingAndGlyphs"
          fontFamily="Inter, Arial, sans-serif"
          fontSize="9.5"
          fontWeight="600"
          letterSpacing="1.8"
          fill="#6b5f52"
        >
          MAGYAR KÖZÖSSÉGI PIACTÉR
        </text>
      )}
    </svg>
  );
}
