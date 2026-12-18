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
      className={className}
      style={{
        filter: 'contrast(1.22) saturate(1.16) brightness(0.97) drop-shadow(0 1px 1px rgba(33,29,26,0.16))',
      }}
      width={variant === 'icon' ? 1024 : 2360}
      height={variant === 'icon' ? 1024 : 1600}
      draggable={false}
      loading={loading}
      decoding="async"
    />
  );
}
