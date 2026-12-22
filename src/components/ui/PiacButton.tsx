import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline';

const variants: Record<Variant, string> = {
  primary:
    'piac-btn-burgundy text-white font-bold bg-[#7a1f2b] shadow-[0_10px_28px_rgba(122,31,43,0.25)] hover:bg-[#651824] hover:scale-[1.03] active:scale-[0.97]',
  secondary:
    'text-[#211d1a] bg-[#fffdf8] border border-[#e3d5bd] hover:border-[#7a1f2b]/50 hover:scale-[1.03] active:scale-[0.97]',
  ghost: 'text-[#4a4239] hover:text-[#7a1f2b] hover:bg-[#f3e7cf] hover:scale-[1.03] active:scale-[0.97]',
  outline:
    'text-[#7a1f2b] border border-[#7a1f2b]/45 bg-[#fffdf8] hover:border-[#7a1f2b] hover:bg-[#f7f1e7] hover:scale-[1.03] active:scale-[0.97]',
};

export default function PiacButton({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}) {
  const sizes = {
    sm: 'min-h-[44px] px-3.5 py-2 text-xs rounded-xl gap-1.5',
    md: 'min-h-[44px] px-4 py-2.5 text-sm rounded-2xl gap-2',
    lg: 'min-h-[48px] px-6 py-3 text-base rounded-2xl gap-2',
  };

  return (
    <button
      type={type}
      className={`inline-flex max-w-full items-center justify-center text-center font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
