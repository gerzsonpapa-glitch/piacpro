import { PIACPRO_LOGO_ICON, PIACPRO_LOGO_LOCKUP } from '../lib/logoImage';

export default function PiacLogo({
  variant = 'lockup',
  className = '',
  alt = 'PiacPro – Magyar közösségi piactér',
}: {
  variant?: 'lockup' | 'icon';
  className?: string;
  alt?: string;
}) {
  return (
    <img
      src={variant === 'icon' ? PIACPRO_LOGO_ICON : PIACPRO_LOGO_LOCKUP}
      alt={alt}
      className={className}
      draggable={false}
    />
  );
}
