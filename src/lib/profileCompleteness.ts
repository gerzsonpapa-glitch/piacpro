/**
 * Profil teljessége kizárólag a tulajdonosnak, konkrét hiányokkal.
 * A százalék bizalmi segítség, nem nyilvános rangsor: más felhasználó
 * nem látja, mi hiányzik a profilodból.
 */
export interface ProfileCompletenessInput {
  full_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  settlement?: string | null;
  location?: string | null;
  phone?: string | null;
  contact_email?: string | null;
}

export interface ProfileCompletenessItem {
  key: string;
  label: string;
  hint: string;
  weight: number;
  done: boolean;
}

export interface ProfileCompleteness {
  percent: number;
  items: ProfileCompletenessItem[];
  missing: ProfileCompletenessItem[];
}

const filled = (value: string | null | undefined, min = 1) =>
  typeof value === 'string' && value.trim().length >= min;

export function profileCompleteness(profile: ProfileCompletenessInput): ProfileCompleteness {
  const items: ProfileCompletenessItem[] = [
    {
      key: 'avatar', label: 'Profilkép', weight: 20,
      hint: 'Arccal vagy logóval könnyebb megbízni benned.',
      done: filled(profile.avatar_url),
    },
    {
      key: 'bio', label: 'Bemutatkozás', weight: 20,
      hint: 'Írj legalább egy mondatot arról, mit árulsz vagy keresel.',
      done: filled(profile.bio, 20),
    },
    {
      key: 'settlement', label: 'Település', weight: 15,
      hint: 'Csak a település neve kell, pontos cím soha.',
      done: filled(profile.settlement),
    },
    {
      key: 'username', label: 'Felhasználónév', weight: 15,
      hint: 'Így könnyebben megjegyeznek és megtalálnak.',
      done: filled(profile.username, 3),
    },
    {
      key: 'name', label: 'Név', weight: 10,
      hint: 'A neved bizalmat ad az üzenetváltásnál.',
      done: filled(profile.full_name, 2),
    },
    {
      key: 'county', label: 'Megye', weight: 10,
      hint: 'Segít a közeli keresésben, ha a települést rejted.',
      done: filled(profile.location),
    },
    {
      key: 'contact', label: 'Kapcsolati elérhetőség', weight: 10,
      hint: 'Telefon vagy e-mail, csak ha szeretnéd megadni.',
      done: filled(profile.phone) || filled(profile.contact_email),
    },
  ];
  const percent = items.reduce((sum, item) => sum + (item.done ? item.weight : 0), 0);
  return { percent, items, missing: items.filter((item) => !item.done) };
}
