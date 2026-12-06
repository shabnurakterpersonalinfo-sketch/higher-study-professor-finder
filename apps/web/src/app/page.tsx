'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Landing } from '@/components/landing/landing';
import { Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/** Signed-in people go to their workspace; everyone else sees the public landing page. */
export default function Home() {
  const { me, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && me) router.replace(me.role === 'GU' ? '/dashboard' : '/admin');
  }, [me, loading, router]);
  if (loading || me) return <div className="p-10"><Spinner /></div>;
  return <Landing />;
}
