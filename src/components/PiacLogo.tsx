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
      width={variant === 'icon' ? 256 : 560}
      height={variant === 'icon' ? 256 : 379}
      draggable={false}
      loading={loading}
      decoding="async"
    />
  );
}
