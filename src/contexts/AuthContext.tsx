import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { translateMessage } from '../lib/hu';
import { logAuthFailure } from '../lib/authFailureLog';
import { runResilient, withTimeout, CORE_PROFILE_COLUMNS } from '../lib/resilientQuery';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import type { Profile } from '../lib/types';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  /** A saját profil betöltése sikertelen (user van, profile nincs) — nem „nincs jogosultság”. */
  profileError: boolean;
  /** Tiltott fiók: a felület jelezze, az írásokat az RLS is blokkolja. */
  isBanned: boolean;
  unreadCount: number;
  refreshUnread: () => Promise<void>;
  /** Minden bejövő üzenet olvasottnak jelölése (chat-jelzés törlése). */
  markAllMessagesRead: () => Promise<boolean>;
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
  const [profileError, setProfileError] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Az olvasatlan jelvényt kizárólag a saját beszélgetésekre számoljuk.
  // Admin/developer fióknál az RLS mások üzeneteit is láthatja; szűrés
  // nélkül a jelvény 2-t mutatott, miközben a saját lista üres volt, és a
  // „jelzés törlése” mások üzeneteit is olvasottnak jelölhette volna.
  const fetchOwnConversationIds = useCallback(async (userId: string): Promise<string[] | null> => {
    const { data, error } = await supabase
      .from('conversations')
      .select('id')
      .or(`buyer_id.eq.${userId},seller_id.eq.${userId}`);
    if (error || !data) return null;
    return data.map((row) => String(row.id));
  }, []);

  const refreshUnread = useCallback(async () => {
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) { setUnreadCount(0); return; }
      const conversationIds = await fetchOwnConversationIds(currentUser.id);
      if (conversationIds === null) return;
      if (conversationIds.length === 0) { setUnreadCount(0); return; }
      let total = 0;
      // Darabolva, hogy sok beszélgetésnél se legyen túl hosszú a lekérdezés.
      for (let i = 0; i < conversationIds.length; i += 100) {
        const { count, error } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .in('conversation_id', conversationIds.slice(i, i + 100))
          .eq('is_read', false)
          .neq('sender_id', currentUser.id);
        if (error) return;
        total += count || 0;
      }
      setUnreadCount(total);
    } catch { /* hálózati hiba: a jelvény a következő körben frissül */ }
  }, [fetchOwnConversationIds]);

  const markAllMessagesRead = useCallback(async () => {
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) { setUnreadCount(0); return true; }
      // Optimista törlés: a jelzés azonnal eltűnik, hiba esetén visszaállítjuk
      // a valós számlálóval, hogy ne mutassunk hamis „olvasott” állapotot.
      setUnreadCount(0);
      const conversationIds = await fetchOwnConversationIds(currentUser.id);
      if (conversationIds === null) { await refreshUnread(); return false; }
      for (let i = 0; i < conversationIds.length; i += 100) {
        const { error } = await supabase
          .from('messages')
          .update({ is_read: true, seen_at: new Date().toISOString() })
          .in('conversation_id', conversationIds.slice(i, i + 100))
          .neq('sender_id', currentUser.id)
          .eq('is_read', false);
        if (error) { await refreshUnread(); return false; }
      }
      await refreshUnread();
      return true;
    } catch {
      await refreshUnread();
      return false;
    }
  }, [refreshUnread, fetchOwnConversationIds]);

  const lastSeenAtRef = useRef(0);
  const profileRequestRef = useRef(0);
  const updateLastSeen = useCallback(async () => {
    // Legfeljebb 5 percenként írunk last_seen-t, különben minden
    // kattintás/fókusz DB-írást indítana.
    const now = Date.now();
    if (now - lastSeenAtRef.current < 5 * 60 * 1000) return;
    lastSeenAtRef.current = now;
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) return;
      await supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', currentUser.id);
    } catch { /* last_seen best-effort */ }
  }, []);

  // Realtime subscription for new messages → instantly update unread badge
  useEffect(() => {
    if (!user) { setUnreadCount(0); return; }

    refreshUnread();
    updateLastSeen();

    let unreadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleUnread = () => {
      if (unreadTimer) return;
      unreadTimer = setTimeout(() => { unreadTimer = null; void refreshUnread(); }, 800);
    };
    const channel = supabase
      .channel(`unread-messages-${user.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=neq.${user.id}`,
      }, scheduleUnread)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=neq.${user.id}`,
      }, scheduleUnread)
      .subscribe();

    // Fallback poll every 30s for last_seen + count sync
    const iv = setInterval(() => {
      refreshUnread();
      updateLastSeen();
    }, 60000);

    return () => {
      if (unreadTimer) clearTimeout(unreadTimer);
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
    let currentUserId: string | null = null;
    const applySession = (session: Session | null, event?: string) => {
      if (!active) return;
      const nextUserId = session?.user?.id ?? null;
      // Tokenfrissítés / azonos fiók: a profil és a loading állapot marad,
      // különben óránként villogna az admin/profil felület.
      if (nextUserId && nextUserId === currentUserId && event !== 'SIGNED_IN') {
        setSession(session);
        setUser(session?.user ?? null);
        return;
      }
      currentUserId = nextUserId;
      // Never carry the previous account's profile (admin/contact data)
      // across sign-out or an account switch.
      profileRequestRef.current += 1;
      setProfile(null);
      setProfileError(false);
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
    // Elakadt getSession ne ragassza be az egész felületet betöltő
    // állapotban (tulajdonosi profil/admin skeleton örökre): időkorlát
    // után vendégként indulunk, az onAuthStateChange később még
    // alkalmazhatja a valódi munkamenetet.
    withTimeout(supabase.auth.getSession(), 10_000,
      { data: { session: null }, error: null } as Awaited<ReturnType<typeof supabase.auth.getSession>>)
      .then(({ data: { session } }) => applySession(session))
      .catch(() => { if (active) { setLoading(false); } });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => applySession(session, event));
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (currentUser) await fetchProfile(currentUser.id);
    } catch { setProfileError(true); setLoading(false); }
  }, []);

  async function fetchProfile(userId: string) {
    const requestId = ++profileRequestRef.current;
    try {
      // Minden fokozat időkorlátos: korábban egyetlen elakadt RPC vagy
      // select('*') örökre betöltő állapotban tartotta a saját profilt
      // és az admint (loading csak a válasz után állt false-ra).
      let { data, error } = await withTimeout<{ data: unknown; error: { message?: string } | null }>(
        supabase.rpc('get_my_profile'), 8_000,
        { data: null, error: { message: 'timeout' } },
      );
      if (error || !data) {
        // Pre-migration fallback; after the tightening migration the RPC is
        // the only path that returns privileged own-profile fields.
        ({ data, error } = await withTimeout<{ data: unknown; error: { message?: string } | null }>(
          supabase.from('profiles').select('*').eq('id', userId).maybeSingle(), 8_000,
          { data: null, error: { message: 'timeout' } },
        ));
      }
      if (Array.isArray(data)) data = data[0] ?? null;
      if (!data) {
        // Végső fokozat: nyilvános oszlopok. Név/avatar így is betölt,
        // a jogosultsági mezők hiánya profileError-ként jelződik, nem
        // csendes „nincs jogod” állapotként.
        const fallback = await runResilient(
          (select) => supabase.from('profiles').select(select).eq('id', userId).limit(1),
          PUBLIC_PROFILE_COLUMNS,
          CORE_PROFILE_COLUMNS,
          'id,username,full_name,avatar_url',
        );
        const rows = (fallback.data as unknown as Array<Record<string, unknown>> | null) ?? [];
        data = rows[0] ?? null;
        error = fallback.error;
      }
      if (requestId !== profileRequestRef.current) return;
      // A profile is only trusted when it belongs to the current auth user.
      const own = (data as { id?: string } | null)?.id === userId ? data as Profile : null;
      setProfile(own);
      setProfileError(!own || !('is_admin' in (own as object) || 'role' in (own as object)));
    } catch {
      if (requestId !== profileRequestRef.current) return;
      setProfile(null);
      setProfileError(true);
    } finally {
      if (requestId === profileRequestRef.current) setLoading(false);
    }
  }

  async function signUp(email: string, password: string, username: string, fullName: string) {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          username,
          full_name: fullName,
          terms_accepted_at: new Date().toISOString(),
          privacy_acknowledged_at: new Date().toISOString(),
          age_confirmed_at: new Date().toISOString(),
        },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    const alreadyRegistered = !error && !!data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;
    if (error || alreadyRegistered) {
      void logAuthFailure({
        action: 'register',
        email,
        reason: alreadyRegistered ? 'email_exists' : undefined,
        errorCode: (error as { code?: string } | null)?.code || null,
        errorMessage: error?.message || null,
        username, fullName,
        detail: alreadyRegistered ? 'Ezzel az e-mail-címmel már van fiók.' : error?.message || null,
      });
    }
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
    setProfileError(false);
    setUser(null);
    setSession(null);
    setUnreadCount(0);
    setLoading(false);
    try {
      const { error } = await supabase.auth.signOut();
      // Ha a szerveroldali kijelentkezés hibázik, a helyi munkamenetet
      // akkor is töröljük, különben újratöltéskor visszajelentkezne.
      if (error) await supabase.auth.signOut({ scope: 'local' });
    } catch {
      try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* helyi állapot már törölve */ }
    }
  }

  return (
    <AuthContext.Provider value={{ user, profile, session, loading, profileError, isBanned: profile?.is_banned === true, unreadCount, refreshUnread, markAllMessagesRead, refreshProfile, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
