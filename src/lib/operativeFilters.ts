import { getUserDisplayName, type UserDisplaySource } from './userDisplay';

export type OperativeRoleFilter = 'all' | 'member' | 'moderator' | 'admin' | 'suspended';
export type OperativeStatusFilter = 'all' | 'linked' | 'severed';

export type OperativeRecord = UserDisplaySource & {
  email?: string | null;
  role: string;
};

export const OPERATIVE_ROLE_FILTERS: OperativeRoleFilter[] = ['all', 'member', 'moderator', 'admin', 'suspended'];
export const OPERATIVE_STATUS_FILTERS: OperativeStatusFilter[] = ['all', 'linked', 'severed'];

export function operativeLinkStatus(user: { role?: string | null }): 'linked' | 'severed' {
  return user.role === 'suspended' ? 'severed' : 'linked';
}

export function filterOperatives<T extends OperativeRecord>(
  users: T[],
  opts: { search?: string; role?: string; status?: string } = {}
): T[] {
  const search = String(opts.search || '').trim().toLowerCase();
  const role = opts.role && opts.role !== 'all' ? opts.role : '';
  const status = opts.status && opts.status !== 'all' ? opts.status : '';

  return users.filter((user) => {
    if (role && user.role !== role) return false;
    if (status && operativeLinkStatus(user) !== status) return false;
    if (!search) return true;
    const haystacks = [getUserDisplayName(user), user.username || '', user.email || ''];
    return haystacks.some((value) => value.toLowerCase().includes(search));
  });
}
