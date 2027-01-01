import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { translateMessage } from '../lib/hu';
import { logAuthFailure } from '../lib/authFailureLog';
import { runResilient, withTimeout, CORE_PROFILE_COLUMNS } from '../lib/resilientQuery';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { setActiveStorageUser } from '../lib/userStorage';
import { revokeDevicePushSubscription } from '../lib/pushClient';
import {
  EXPLICIT_SIGN_OUT_KEY,
  clearExplicitSignOut,
  clearExplicitSignOutForAuthLink,
  hasExplicitSignOut,
  markExplicitSignOut,
  purgeStoredSupabaseSession,
} from '../lib/authSessionGuard';
import type { Profile } from '../lib/types';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  /** Lejárt munkamenet: a felület nem mutat bejelentkezett állapotot. */
  sessionExpired: boolean;
  /** A saját profil betöltése sikertelen (user van, profile nincs) — nem „nincs jogosultság”. */
  profileError: boolean;
  /** Tiltott fiók: a felület jelezze, az írásokat az RLS is blokkolja. */
  isBanned: boolean;
  unreadCount: number;
  /** Harangszámláló: olvasatlan sorok a notifications táblában. */
  notificationUnreadCount: number;
  refreshUnread: () => Promise<void>;
  refreshNotificationUnread: () => Promise<void>;
  /** Minden bejövő üzenet olvasottnak jelölése (chat-jelzés törlése). */
  markAllMessagesRead: () => Promise<boolean>;
  refreshProfile: () => Promise<void>;
  signUp: (email: string, password: string, username: string, fullName: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Lejárt-e a session access tokenje (expires_at epoch másodperc). */
export function isSessionExpired(session: Session | null, nowMs = Date.now()): boolean {
  return Boolean(session?.expires_at && session.expires_at * 1000 <= nowMs);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [sessionExpired, setSessionExpired] = useState(false);
  const manualSignOutRef = useRef(false);
  const hadUserRef = useRef(false);
  const expiryHandledForRef = useRef<string | null>(null);
  const signOutCleanupAtRef = useRef(0);

  // Azonos fióknál tartsuk meg a meglévő user objektumot: tokenfrissítés
  // és fókuszváltás új objektumot adna, amire a user-től függő effektek
  // (admin betöltés, elfogadási kapu) újraindulnának és villogna a felület.
  const keepSameUser = useCallback((next: User | null) => {
    setUser((prev) => (prev && next && prev.id === next.id ? prev : next));
  }, []);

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

  const refreshNotificationUnread = useCallback(async () => {
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) { setNotificationUnreadCount(0); return; }
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', currentUser.id)
        .eq('is_read', false);
      if (!error) setNotificationUnreadCount(count || 0);
    } catch { /* következő körben frissül */ }
  }, []);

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
    if (!user) { setUnreadCount(0); setNotificationUnreadCount(0); return; }

    refreshUnread();
    void refreshNotificationUnread();
    updateLastSeen();

    let unreadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleUnread = () => {
      if (unreadTimer) return;
      unreadTimer = setTimeout(() => { unreadTimer = null; void refreshUnread(); void refreshNotificationUnread(); }, 800);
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
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${user.id}`,
      }, scheduleUnread)
      .subscribe();

    const onFocus = () => { void refreshUnread(); void refreshNotificationUnread(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    // Fallback poll every 60s for last_seen + count sync
    const iv = setInterval(() => {
      refreshUnread();
      void refreshNotificationUnread();
      updateLastSeen();
    }, 60000);

    return () => {
      if (unreadTimer) clearTimeout(unreadTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      supabase.removeChannel(channel);
      clearInterval(iv);
    };
  }, [user, refreshUnread, refreshNotificationUnread, updateLastSeen]);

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
    const expireSession = async (expired: Session) => {
      // Egy lejárt tokenre egyszer próbálunk frissíteni; ha nem megy,
      // helyi kijelentkezéssel töröljük a tárolt munkamenetet is, hogy
      // újratöltéskor se támadjon fel bejelentkezett látszatként.
      const key = `${expired.user.id}:${expired.expires_at ?? 0}`;
      if (expiryHandledForRef.current === key) return;
      expiryHandledForRef.current = key;
      if (hasExplicitSignOut()) return;
      try {
        const { data, error } = await supabase.auth.refreshSession();
        if (!error && data.session && !isSessionExpired(data.session)) {
          if (active) applySession(data.session, 'TOKEN_REFRESHED');
          return;
        }
      } catch { /* frissítés nem sikerült: lejáratként kezeljük */ }
      if (!active) return;
      // Lejárt munkamenet: az eszköz push-feliratkozása se maradjon az
      // előző fiókhoz kötve, a helyi névtér vendégre vált.
      void revokeDevicePushSubscription();
      setActiveStorageUser(null);
      currentUserId = null;
      profileRequestRef.current += 1;
      setProfile(null);
      setProfileError(false);
      setSession(null);
      setUser(null);
      setUnreadCount(0);
      setLoading(false);
      setSessionExpired(true);
      try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* állapot már törölve */ }
    };
    const applySession = (session: Session | null, event?: string) => {
      if (!active) return;
      // Tartós kijelentkezés-őr: kifejezett kijelentkezés után késői
      // tokenfrissítés / másik fül / késve érkező auth-esemény sem
      // hozhatja vissza a bejelentkezett állapotot. Csak kifejezett
      // bejelentkezés törli a jelölést (signIn/signUp/Google/auth link).
      if (session?.user && hasExplicitSignOut()) {
        currentUserId = null;
        profileRequestRef.current += 1;
        setProfile(null);
        setProfileError(false);
        setSession(null);
        setUser(null);
        setUnreadCount(0);
        setLoading(false);
        setActiveStorageUser(null);
        const now = Date.now();
        if (now - signOutCleanupAtRef.current > 1000) {
          signOutCleanupAtRef.current = now;
          purgeStoredSupabaseSession();
          void supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        }
        return;
      }
      if (session && isSessionExpired(session)) {
        void expireSession(session);
        return;
      }
      if (session?.user) {
        hadUserRef.current = true;
        setSessionExpired(false);
      } else if (event === 'SIGNED_OUT' && hadUserRef.current && !manualSignOutRef.current) {
        // Nem általunk kezdeményezett kijelentkezés (lejárat/revokálás):
        // jelezzük, ne tűnjön el némán a bejelentkezett állapot.
        setSessionExpired(true);
      }
      if (event === 'SIGNED_OUT') hadUserRef.current = false;
      const nextUserId = session?.user?.id ?? null;
      // Helyi adatok névtere az aktív fiókhoz igazodik; közvetlen
      // fiókváltásnál (kijelentkezés nélkül) az előző fiók eszköz-
      // push-feliratkozását is visszavonjuk, hogy az ő értesítései
      // ne érkezzenek erre az eszközre.
      if (currentUserId && currentUserId !== nextUserId) {
        void revokeDevicePushSubscription();
      }
      setActiveStorageUser(nextUserId);
      // Tokenfrissítés / azonos fiók (fókuszváltáskor érkező SIGNED_IN
      // is): a profil és a loading állapot marad, különben villogna az
      // admin/profil felület. Valódi bejelentkezésnél currentUserId még
      // null vagy másik fiók, tehát az nem esik ebbe az ágba.
      if (nextUserId && nextUserId === currentUserId) {
        setSession(session);
        keepSameUser(session?.user ?? null);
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
    clearExplicitSignOutForAuthLink();
    withTimeout(supabase.auth.getSession(), 10_000,
      { data: { session: null }, error: null } as Awaited<ReturnType<typeof supabase.auth.getSession>>)
      .then(({ data: { session } }) => applySession(session))
      .catch(() => { if (active) { setLoading(false); } });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => applySession(session, event));
    // Másik fülben történt kijelentkezés ebben a fülben is azonnal
    // vendég állapotot ad, és a helyi auto-refresh nem írhatja vissza.
    // Másik fül kifejezett bejelentkezésekor a jelölés törlődik, ekkor
    // a tárolt session elfogadható.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== EXPLICIT_SIGN_OUT_KEY) return;
      if (e.newValue) {
        applySession(null, 'SIGNED_OUT');
        purgeStoredSupabaseSession();
        void supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      } else {
        void supabase.auth.getSession()
          .then(({ data }) => applySession(data.session, 'SIGNED_IN'))
          .catch(() => undefined);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => { active = false; subscription.unsubscribe(); window.removeEventListener('storage', onStorage); };
  }, [keepSameUser]);

  // Lejárat időzítő + fókusz-ellenőrzés: alvó fülben lejárt token se
  // mutasson bejelentkezett állapotot ébredéskor.
  useEffect(() => {
    if (!session?.expires_at) return;
    let cancelled = false;
    const check = async () => {
      if (hasExplicitSignOut()) return;
      if (cancelled || (session.expires_at ?? 0) * 1000 - Date.now() > 5 * 60 * 1000) return;
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      if (cancelled) return;
      if (data.session && !isSessionExpired(data.session)) {
        setSession(data.session);
        keepSameUser(data.session.user);
        return;
      }
      if (!data.session || (data.session.expires_at ?? 0) * 1000 - Date.now() <= 5 * 60 * 1000) {
        // Az onAuthStateChange/applySession kezeli a frissítést és a
        // figyelmeztetést; itt csak kiváltjuk az ellenőrzést.
        const { data: refreshed, error } = await supabase.auth.refreshSession().catch(
          () => ({ data: { session: null }, error: new Error('refresh') }),
        );
        if (cancelled) return;
        if (!error && refreshed.session && !isSessionExpired(refreshed.session)) {
          setSession(refreshed.session);
          keepSameUser(refreshed.session.user);
          return;
        }
        if (error || !refreshed.session || isSessionExpired(refreshed.session)) {
          void revokeDevicePushSubscription();
          setActiveStorageUser(null);
          profileRequestRef.current += 1;
          setProfile(null);
          setSession(null);
          setUser(null);
          setUnreadCount(0);
          setLoading(false);
          setSessionExpired(true);
          try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* állapot törölve */ }
        }
      }
    };
    const ms = Math.min(Math.max(session.expires_at * 1000 - Date.now() - 5 * 60 * 1000, 0), 2_147_000_000);
    const timer = setTimeout(() => void check(), ms);
    const onVisible = () => { if (!document.hidden) void check(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, keepSameUser]);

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
    clearExplicitSignOut();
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
    // Azonnali sessionnél az elfogadást a profilba is rögzítjük; e-mail
    // megerősítésnél a handle_new_user trigger teszi ugyanezt metadata-ból.
    if (!error && data.session && !alreadyRegistered) {
      try {
        await supabase.rpc('record_registration_acceptance', {
          p_terms: true, p_privacy: true, p_age_18: true,
        });
      } catch { /* metadata + trigger a tartalék út */ }
    }
    if (error || alreadyRegistered || !data.session) markExplicitSignOut(null);
    const needsConfirmation = !error && !data.session && !alreadyRegistered;
    return { error: alreadyRegistered ? 'Ezzel az e-mail-címmel már van fiók. Jelentkezz be, vagy kérj jelszó-visszaállítást.' : error ? translateMessage((error as { code?: string }).code || error.message) : null, needsConfirmation };
  }

  async function signIn(email: string, password: string) {
    clearExplicitSignOut();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) markExplicitSignOut(null);
    return { error: error ? translateMessage((error as { code?: string }).code || error.message) : null };
  }

  async function signOut() {
    const previousUserId = user?.id ?? null;
    // Először tartós jelölés: innentől késői tokenfrissítés, másik fül
    // vagy késve érkező auth-esemény sem hozhatja vissza a sessiont.
    markExplicitSignOut(previousUserId);
    manualSignOutRef.current = true;
    // Az eszköz push-feliratkozását még érvényes munkamenettel vonjuk
    // vissza. Időkorlátos és hibabiztos: a kijelentkezést nem tartja fel.
    await revokeDevicePushSubscription(previousUserId);
    setActiveStorageUser(null);
    hadUserRef.current = false;
    setSessionExpired(false);
    profileRequestRef.current += 1;
    setProfile(null);
    setProfileError(false);
    setUser(null);
    setSession(null);
    setUnreadCount(0);
    setLoading(false);
    try {
      try { await supabase.auth.stopAutoRefresh(); } catch { /* signOut akkor is megy */ }
      const { error } = await supabase.auth.signOut();
      // Ha a szerveroldali kijelentkezés hibázik, a helyi munkamenetet
      // akkor is töröljük, különben újratöltéskor visszajelentkezne.
      if (error) await supabase.auth.signOut({ scope: 'local' });
    } catch {
      try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* helyi állapot már törölve */ }
    } finally {
      purgeStoredSupabaseSession();
      manualSignOutRef.current = false;
      // A tartós jelölés szándékosan megmarad: csak kifejezett
      // bejelentkezés törli, oldalváltás/frissítés nem.
    }
  }

  return (
    <AuthContext.Provider value={{ user, profile, session, loading, sessionExpired, profileError, isBanned: profile?.is_banned === true, unreadCount, notificationUnreadCount, refreshUnread, refreshNotificationUnread, markAllMessagesRead, refreshProfile, signUp, signIn, signOut }}>
      {sessionExpired && !user && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login') && (
        <div role="alert" className="fixed inset-x-3 bottom-3 z-[120] mx-auto flex max-w-xl flex-wrap items-center justify-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] px-4 py-3 text-center shadow-lg sm:inset-x-0">
          <p className="text-sm font-semibold text-[#211d1a]">A munkameneted lejárt, ezért kijelentkeztettünk.</p>
          <a
            href={`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
            className="inline-flex min-h-[44px] items-center rounded-full bg-[#7a1f2b] px-5 py-2 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          >
            Bejelentkezés újra
          </a>
          <button
            type="button"
            onClick={() => setSessionExpired(false)}
            className="inline-flex min-h-[44px] items-center rounded-full px-3 text-sm font-semibold text-[#6b5f52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
          >
            Bezárás
          </button>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
