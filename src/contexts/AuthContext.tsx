import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { translateMessage } from '../lib/hu';
import type { Profile } from '../lib/types';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  unreadCount: number;
  refreshUnread: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signUp: (email: string, password: string, username: string, fullName: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshUnread = useCallback(async () => {
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) return;
    const { count } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('is_read', false)
      .neq('sender_id', currentUser.id);
    setUnreadCount(count || 0);
  }, []);

  const lastSeenAtRef = useRef(0);
  const profileRequestRef = useRef(0);
  const updateLastSeen = useCallback(async () => {
    // Legfeljebb 5 percenként írunk last_seen-t, különben minden
    // kattintás/fókusz DB-írást indítana.
    const now = Date.now();
    if (now - lastSeenAtRef.current < 5 * 60 * 1000) return;
    lastSeenAtRef.current = now;
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) return;
    await supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', currentUser.id);
  }, []);

  // Realtime subscription for new messages → instantly update unread badge
  useEffect(() => {
    if (!user) { setUnreadCount(0); return; }

    refreshUnread();
    updateLastSeen();

    const channel = supabase
      .channel(`unread-messages-${user.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=neq.${user.id}`,
      }, () => {
        refreshUnread();
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=neq.${user.id}`,
      }, () => {
        refreshUnread();
      })
      .subscribe();

    // Fallback poll every 30s for last_seen + count sync
    const iv = setInterval(() => {
      refreshUnread();
      updateLastSeen();
    }, 60000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(iv);
    };
  }, [user, refreshUnread, updateLastSeen]);

  // Update last_seen on user activity
  useEffect(() => {
    if (!user) return;
    const handleActivity = () => { if (!document.hidden) updateLastSeen(); };
    window.addEventListener('focus', handleActivity);
    document.addEventListener('visibilitychange', handleActivity);
    return () => {
      window.removeEventListener('focus', handleActivity);
      document.removeEventListener('visibilitychange', handleActivity);
    };
  }, [user, updateLastSeen]);

  useEffect(() => {
    let active = true;
    const applySession = (session: Session | null) => {
      if (!active) return;
      // Never carry the previous account's profile (admin/contact data)
      // across sign-out or an account switch.
      profileRequestRef.current += 1;
      setProfile(null);
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        setLoading(true);
        fetchProfile(session.user.id);
      } else {
        setUnreadCount(0);
        setLoading(false);
      }
    };
    supabase.auth.getSession().then(({ data: { session } }) => applySession(session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => applySession(session));
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const refreshProfile = useCallback(async () => {
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (currentUser) await fetchProfile(currentUser.id);
  }, []);

  async function fetchProfile(userId: string) {
    const requestId = ++profileRequestRef.current;
    let { data, error } = await supabase.rpc('get_my_profile');
    if (error || !data) {
      // Pre-migration fallback; after the tightening migration the RPC is
      // the only path that returns privileged own-profile fields.
      ({ data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle());
    }
    if (Array.isArray(data)) data = data[0] ?? null;
    if (requestId !== profileRequestRef.current) return;
    // A profile is only trusted when it belongs to the current auth user.
    setProfile(data?.id === userId ? data : null);
    setLoading(false);
  }

  async function signUp(email: string, password: string, username: string, fullName: string) {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { username, full_name: fullName },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    const alreadyRegistered = !error && !!data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;
    const needsConfirmation = !error && !data.session && !alreadyRegistered;
    return { error: alreadyRegistered ? 'Ezzel az e-mail-címmel már van fiók. Jelentkezz be, vagy kérj jelszó-visszaállítást.' : error ? translateMessage((error as { code?: string }).code || error.message) : null, needsConfirmation };
  }

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    return { error: error ? translateMessage((error as { code?: string }).code || error.message) : null };
  }

  async function signOut() {
    profileRequestRef.current += 1;
    setProfile(null);
    setUser(null);
    setSession(null);
    setUnreadCount(0);
    setLoading(false);
    await supabase.auth.signOut();
  }

  return (
    <AuthContext.Provider value={{ user, profile, session, loading, unreadCount, refreshUnread, refreshProfile, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
