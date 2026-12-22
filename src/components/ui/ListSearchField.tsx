import { Search, X } from 'lucide-react';

/**
 * Egy keresőmező minden listára (aukció, termelő, vállalkozás, állás).
 * Tervkép: elefántcsont mező, grafit szöveg, bordó fókuszgyűrű
 * (piac-input), törlés gomb csak ha van szöveg.
 * - hero: nagy, lekerekített (állások fő keresője)
 * - toolbar: kompakt, szűrőgombok mellé
 */
export default function ListSearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  variant = 'toolbar',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  variant?: 'hero' | 'toolbar';
  className?: string;
}) {
  const hero = variant === 'hero';
  return (
    <div className={`relative min-w-0 max-w-full ${className}`}>
      <Search
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b5f52] ${hero ? 'left-3.5' : 'left-3.5'}`}
      />
      <input
        type="text"
        inputMode="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={
          hero
            ? 'piac-input w-full min-w-0 rounded-full py-4 pl-11 pr-11 text-base text-[#211d1a] placeholder-[#8a7a68] focus:outline-none'
            : 'piac-input min-h-[44px] w-full min-w-0 rounded-2xl py-3 pl-10 pr-11 text-base text-[#211d1a] placeholder-[#8a7a68] focus:outline-none sm:text-sm'
        }
      />
      {value && (
        <button
          type="button"
          aria-label="Keresés törlése"
          onClick={() => onChange('')}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[#6b5f52] hover:text-[#211d1a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
