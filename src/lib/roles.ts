export type PiacRole = 'owner' | 'admin' | 'moderator' | 'user';
export const ROLE_LABELS: Record<PiacRole, string> = {
  owner: 'PiacPro Tulajdonos',
  admin: 'PiacPro Admin',
  moderator: 'PiacPro Moderátor',
  user: 'Felhasználó',
};
export function profileRole(p?: { role?: string | null; is_admin?: boolean; is_super_admin?: boolean } | null): PiacRole {
  if (p?.role === 'owner' || p?.role === 'admin' || p?.role === 'moderator') return p.role;
  if (p?.is_super_admin) return 'owner';
  if (p?.is_admin) return 'admin';
  return 'user';
}
export const isOwner = (p?: Parameters<typeof profileRole>[0]) => profileRole(p) === 'owner';
export const canModerate = (p?: Parameters<typeof profileRole>[0]) => ['owner','admin','moderator'].includes(profileRole(p));
export const canAdmin = (p?: Parameters<typeof profileRole>[0]) => ['owner','admin'].includes(profileRole(p));
