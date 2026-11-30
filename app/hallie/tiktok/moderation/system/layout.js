import { redirect } from 'next/navigation';
import { hasTjbAccess } from '@/lib/tjb-gate';

// The moderation system is for TJB accounts (or the admin).
export default async function SystemLayout({ children }) {
  if (!(await hasTjbAccess())) redirect('/hallie/account');
  return children;
}
