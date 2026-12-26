import { PIACPRO_LOGO_ICON, PIACPRO_LOGO_LOCKUP } from '../lib/logoImage';

export default function PiacLogo({
  variant = 'lockup',
  className = '',
  alt = 'PiacPro – Magyar közösségi piactér',
  loading = 'eager',
}: {
  variant?: 'lockup' | 'icon';
  className?: string;
  alt?: string;
  /** Láblécben/dialogban 'lazy' érdemes; fejlécben az alapértelmezett 'eager'. */
  loading?: 'eager' | 'lazy';
}) {
  return (
    <img
      src={variant === 'icon' ? PIACPRO_LOGO_ICON : PIACPRO_LOGO_LOCKUP}
      alt={alt}
      className={`piac-logo ${className}`}
      style={{
        backgroundColor: 'transparent',
        ...(variant === 'icon' ? { padding: '7%', boxSizing: 'border-box' as const, objectFit: 'contain' as const } : {}),
        ...(variant === 'lockup' ? { border: 'none', borderRadius: 0 } : {}),
        boxShadow: 'none',
        outline: 'none',
        filter: 'contrast(1.22) saturate(1.16) brightness(0.97)',
      }}
      width={variant === 'icon' ? 256 : 760}
      height={variant === 'icon' ? 256 : 515}
      draggable={false}
      loading={loading}
      decoding="async"
    />
  );
}
