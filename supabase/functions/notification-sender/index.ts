import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/**
 * PiacPro értesítés-küldő (notification outbox worker).
 *
 * Állapot: váz + működő küldési logika, de élesben NINCS beállítva.
 * Amíg a környezeti változók (Supabase → Edge Functions → Secrets)
 * hiányoznak, a függvény biztonságosan no-op: nem foglal le sort,
 * nem küld semmit, és a válaszban csak a hiányzó változók NEVÉT adja
 * vissza (értéket soha). Titok kódban nincs és nem is kerülhet.
 *
 * Szükséges env (részletek: docs/notifications.md):
 *  - NOTIFICATION_CRON_SECRET  kötelező; enélkül 503, semmi nem történik.
 *                              A hívó (cron) ezt küldi fejlécben:
 *                              x-notification-cron-secret: <titok>
 *  - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (Supabase adja)
 *  - E-mail (Resend): RESEND_API_KEY + NOTIFICATION_FROM_EMAIL
 *      (ellenőrzött küldő domainről; NEM a nem létező support postafiók)
 *      opcionális: NOTIFICATION_REPLY_TO
 *  - Web-push (VAPID): VAPID_PUBLIC_KEY (base64url, 65 bájtos nyers pont),
 *      VAPID_PRIVATE_KEY (base64url, 32 bájtos skalár),
 *      VAPID_SUBJECT (mailto:... vagy https://...)
 *  - opcionális: SITE_URL (alap: https://piacpro.hu)
 *
 * Folyamat: claim_notification_outbox RPC (csak a konfigurált csatornák
 * sorait foglalja le) → hozzájárulás újraellenőrzése küldéskor →
 * küldés → státusz visszaírása (sent / skipped / újraütemezés backoffal,
 * max. 5 próbálkozás után failed).
 *
 * Konfiguráció-ellenőrzés sorfoglalás ELŐTT: hiányzó, helykitöltő
 * ([KITÖLTENDŐ] / [MEGERŐSÍTENDŐ] / TODO), formailag hibás vagy a jelenleg
 * nem valós support@piacpro.hu címet használó env esetén az érintett
 * csatorna nem indul el, sort nem foglalunk le, és a válasz csak a
 * hiányzó/hibás változók NEVÉT tartalmazza (értéket soha). Ha a support
 * postafiók később igazoltan létrejön és rendszeresen olvassák, ezt a
 * védelmet ugyanabban a jóváhagyott körben kell feloldani, amelyik a
 * címet kapcsolatként kiírja.
 */

const MAX_ATTEMPTS = 5;

interface OutboxRow {
  id: string;
  user_id: string;
  channel: "email" | "push" | "in_app";
  kind: string;
  title: string;
  body: string;
  url_path: string | null;
  payload?: Record<string, unknown> | null;
  attempts: number;
}

// Élő séma: a tartalom payload jsonb-ben is lehet, a várakozó státusz
// 'queued'. A claim RPC normalizál, de a sender önmagában is tűrje a
// payload-only sort, hogy sémaeltérés ne okozzon üres/rossz értesítést.
function normalizeRow(row: OutboxRow): OutboxRow {
  const p = (row.payload ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  const url = str(row.url_path) ?? str(p.url_path) ?? str(p.url) ?? str(p.link);
  return {
    ...row,
    title: str(row.title) ?? str(p.title) ?? "PiacPro értesítés",
    body: row.body ?? str(p.body) ?? "",
    url_path: url && url.startsWith("/") && !url.startsWith("//") ? url : null,
  };
}

interface Prefs {
  saved_search: boolean;
  price_drop: boolean;
  messages: boolean;
  community: boolean;
  email_digest: string;
  push_enabled: boolean;
  email_consent_at: string | null;
  push_consent_at: string | null;
}

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

type SendResult =
  | { outcome: "sent"; providerMessageId?: string }
  | { outcome: "skipped"; reason: string }
  | { outcome: "retry"; error: string };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── Konfiguráció-ellenőrzés (sorfoglalás előtt, értékek kiírása nélkül) ────

// Jelenleg nem valós postafiók: feladóként, válaszcímként vagy VAPID
// kapcsolattartóként sem használható, amíg igazoltan létre nem jön.
const NON_REAL_SUPPORT_EMAIL = "support@piacpro.hu";

function envValue(name: string): string | undefined {
  const value = Deno.env.get(name)?.trim();
  return value ? value : undefined;
}

function isPlaceholderValue(value: string): boolean {
  return /KITÖLTENDŐ|MEGERŐSÍTENDŐ|TODO|CHANGE_ME|placeholder/i.test(value) ||
    (value.startsWith("[") && value.endsWith("]"));
}

function isUsableSecret(value: string | undefined, minLength = 16): boolean {
  return Boolean(value && value.length >= minLength && !isPlaceholderValue(value));
}

function extractEmail(value: string): string | null {
  const bracketed = value.match(/<([^<>\s]+)>/);
  const email = (bracketed ? bracketed[1] : value).trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : null;
}

function isUsableEmailSetting(value: string | undefined): boolean {
  if (!value || isPlaceholderValue(value)) return false;
  const email = extractEmail(value);
  return Boolean(email && email !== NON_REAL_SUPPORT_EMAIL);
}

function isHttpsUrl(value: string | undefined): boolean {
  if (!value || isPlaceholderValue(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      !url.search && !url.hash;
  } catch {
    return false;
  }
}

function isValidVapidPublicKey(value: string | undefined): boolean {
  if (!value || isPlaceholderValue(value)) return false;
  try {
    const bytes = b64urlToBytes(value);
    return bytes.length === 65 && bytes[0] === 0x04;
  } catch {
    return false;
  }
}

function isValidVapidPrivateKey(value: string | undefined): boolean {
  if (!value || isPlaceholderValue(value)) return false;
  try {
    return b64urlToBytes(value).length === 32;
  } catch {
    return false;
  }
}

function isValidVapidSubject(value: string | undefined): boolean {
  if (!value || isPlaceholderValue(value)) return false;
  if (value.toLowerCase().startsWith("mailto:")) {
    return isUsableEmailSetting(value.slice("mailto:".length));
  }
  return isHttpsUrl(value);
}

// ── Supabase REST (service_role) ─────────────────────────────────────────────

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${serviceKey}`,
    Apikey: serviceKey,
    "Content-Type": "application/json",
  };
}

async function restJson(
  url: string,
  init: RequestInit,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

async function patchOutbox(
  supabaseUrl: string,
  serviceKey: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await restJson(
    `${supabaseUrl}/rest/v1/notification_outbox?id=eq.${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { ...serviceHeaders(serviceKey), Prefer: "return=minimal" },
      body: JSON.stringify(patch),
    },
  ).catch(() => undefined);
}

async function getPrefs(
  supabaseUrl: string,
  serviceKey: string,
  userId: string,
): Promise<Prefs | null> {
  const { ok, data } = await restJson(
    `${supabaseUrl}/rest/v1/notification_preferences?user_id=eq.${
      encodeURIComponent(userId)
    }&select=saved_search,price_drop,messages,community,email_digest,push_enabled,email_consent_at,push_consent_at`,
    { headers: serviceHeaders(serviceKey) },
  );
  if (!ok || !Array.isArray(data) || data.length === 0) return null;
  return data[0] as Prefs;
}

function categoryAllowed(prefs: Prefs, kind: string): boolean {
  switch (kind) {
    case "saved_search":
      return prefs.saved_search;
    case "price_drop":
      return prefs.price_drop;
    case "message":
      return prefs.messages;
    case "community":
      return prefs.community;
    default:
      return true; // 'system'
  }
}

async function getUserEmail(
  supabaseUrl: string,
  serviceKey: string,
  userId: string,
): Promise<string | null> {
  const { ok, data } = await restJson(
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    { headers: serviceHeaders(serviceKey) },
  );
  if (!ok || !data || typeof data !== "object") return null;
  const email = (data as { email?: unknown }).email;
  return typeof email === "string" && email.includes("@") ? email : null;
}

// ── E-mail küldés (Resend HTTP API) ──────────────────────────────────────────
// SMTP alternatíva: docs/notifications.md. Deno-ban nincs beépített SMTP
// kliens, ezért az első éles út a Resend; SMTP-hez külön, tesztelt
// könyvtár kellene — addig SMTP env beállítása önmagában nem küld.

async function sendEmail(
  row: OutboxRow,
  to: string,
  siteUrl: string,
): Promise<SendResult> {
  const apiKey = envValue("RESEND_API_KEY")!;
  const from = envValue("NOTIFICATION_FROM_EMAIL")!;
  const replyTo = envValue("NOTIFICATION_REPLY_TO");

  const link = row.url_path ? `${siteUrl}${row.url_path}` : siteUrl;
  const text = [
    row.body || row.title,
    "",
    `Megnyitás: ${link}`,
    "",
    "Ezt az értesítést azért kapod, mert a PiacPrón bekapcsoltad az " +
      "e-mail értesítést. Kikapcsolni a Profil oldalon tudod: " +
      `${siteUrl}/profile`,
  ].join("\n");

  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // Ugyanaz az outbox-sor újrafutáskor sem küld kétszer.
        "Idempotency-Key": `piacpro-outbox-${row.id}`,
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: row.title,
        text,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
  } catch (err) {
    return { outcome: "retry", error: `resend_fetch_failed: ${String(err).slice(0, 200)}` };
  }

  if (res.ok) {
    const data = await res.json().catch(() => null) as { id?: string } | null;
    return { outcome: "sent", providerMessageId: data?.id };
  }
  const detail = (await res.text().catch(() => "")).slice(0, 300);
  // 4xx (pl. érvénytelen cím, nem ellenőrzött domain) újrafutással sem
  // javul magától, de a domain-ellenőrzés befejezése után igen — ezért
  // korlátozott számú újrapróbálkozás jár neki, nem azonnali 'failed'.
  return { outcome: "retry", error: `resend_http_${res.status}: ${detail}` };
}

// ── Web-push (VAPID + RFC 8291 aes128gcm, külső függőség nélkül) ───────────

function b64urlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToB64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function vapidAuthorization(endpoint: string): Promise<string> {
  const publicKey = b64urlToBytes(envValue("VAPID_PUBLIC_KEY")!);
  const privateScalar = envValue("VAPID_PRIVATE_KEY")!;
  const subject = envValue("VAPID_SUBJECT")!;
  if (publicKey.length !== 65 || publicKey[0] !== 0x04) {
    throw new Error("VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 point (base64url)");
  }
  if (b64urlToBytes(privateScalar).length !== 32) {
    throw new Error("VAPID_PRIVATE_KEY must be a 32-byte scalar (base64url)");
  }
  const signingKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToB64url(publicKey.slice(1, 33)),
      y: bytesToB64url(publicKey.slice(33, 65)),
      d: privateScalar,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = bytesToB64url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToB64url(new TextEncoder().encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  })));
  const unsigned = `${header}.${payload}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      new TextEncoder().encode(unsigned),
    ),
  );
  return `vapid t=${unsigned}.${bytesToB64url(signature)}, k=${envValue("VAPID_PUBLIC_KEY")}`;
}

async function encryptPushPayload(
  subscription: PushSubscriptionRow,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const uaPublic = b64urlToBytes(subscription.p256dh); // 65 bájt
  const authSecret = b64urlToBytes(subscription.auth); // 16 bájt
  if (uaPublic.length !== 65 || authSecret.length !== 16) {
    throw new Error("invalid push subscription keys");
  }

  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  ) as CryptoKeyPair;
  const asPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey },
      ephemeral.privateKey,
      256,
    ),
  );

  const encoder = new TextEncoder();
  const ikm = await hkdf(
    authSecret,
    sharedSecret,
    concatBytes(encoder.encode("WebPush: info\0"), uaPublic, asPublic),
    32,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // A 0x02 a padding-delimiter (RFC 8291): utána nincs padding.
  const padded = concatBytes(plaintext, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded),
  );

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

async function sendPushToSubscription(
  subscription: PushSubscriptionRow,
  payload: Uint8Array,
): Promise<{ status: number; error?: string }> {
  try {
    const body = await encryptPushPayload(subscription, payload);
    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(subscription.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body,
    });
    return { status: res.status };
  } catch (err) {
    return { status: 0, error: String(err).slice(0, 200) };
  }
}

async function sendPush(
  row: OutboxRow,
  supabaseUrl: string,
  serviceKey: string,
  _siteUrl: string,
): Promise<SendResult> {
  const { ok, data } = await restJson(
    `${supabaseUrl}/rest/v1/push_subscriptions?user_id=eq.${
      encodeURIComponent(row.user_id)
    }&revoked_at=is.null&select=id,endpoint,p256dh,auth`,
    { headers: serviceHeaders(serviceKey) },
  );
  if (!ok || !Array.isArray(data) || data.length === 0) {
    return { outcome: "skipped", reason: "no_push_subscription" };
  }

  const payload = new TextEncoder().encode(JSON.stringify({
    title: row.title,
    body: row.body,
    url_path: row.url_path && row.url_path.startsWith("/") && !row.url_path.startsWith("//") ? row.url_path : "/",
  }));

  let delivered = 0;
  let lastError = "";
  for (const sub of data as PushSubscriptionRow[]) {
    const result = await sendPushToSubscription(sub, payload);
    if (result.status >= 200 && result.status < 300) {
      delivered++;
    } else if (result.status === 404 || result.status === 410) {
      // Lejárt/visszavont feliratkozás: többé nem próbáljuk.
      await restJson(
        `${supabaseUrl}/rest/v1/push_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
        {
          method: "PATCH",
          headers: { ...serviceHeaders(serviceKey), Prefer: "return=minimal" },
          body: JSON.stringify({ revoked_at: new Date().toISOString() }),
        },
      ).catch(() => undefined);
      lastError = `push_subscription_gone_${result.status}`;
    } else {
      lastError = result.error ?? `push_http_${result.status}`;
    }
  }

  if (delivered > 0) return { outcome: "sent" };
  if (lastError.startsWith("push_subscription_gone")) {
    return { outcome: "skipped", reason: "push_subscription_gone" };
  }
  return { outcome: "retry", error: lastError || "push_failed" };
}

// ── Fő folyamat ──────────────────────────────────────────────────────────────

async function processRow(
  row: OutboxRow,
  supabaseUrl: string,
  serviceKey: string,
  siteUrl: string,
): Promise<SendResult> {
  // Hozzájárulás újraellenőrzése küldéskor: sorba állítás óta a
  // felhasználó kikapcsolhatta az értesítést — akkor nem küldünk.
  const prefs = await getPrefs(supabaseUrl, serviceKey, row.user_id);
  if (!prefs) return { outcome: "skipped", reason: "no_preferences" };
  if (!categoryAllowed(prefs, row.kind)) {
    return { outcome: "skipped", reason: "category_off_at_send" };
  }

  if (row.channel === "email") {
    if (prefs.email_digest === "off" || !prefs.email_consent_at) {
      return { outcome: "skipped", reason: "no_email_consent_at_send" };
    }
    const to = await getUserEmail(supabaseUrl, serviceKey, row.user_id);
    if (!to) return { outcome: "skipped", reason: "user_email_missing" };
    return sendEmail(row, to, siteUrl);
  }

  if (row.channel === "push") {
    if (!prefs.push_enabled || !prefs.push_consent_at) {
      return { outcome: "skipped", reason: "no_push_consent_at_send" };
    }
    return sendPush(row, supabaseUrl, serviceKey, siteUrl);
  }

  return { outcome: "skipped", reason: `unsupported_channel_${row.channel}` };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json(405, { ok: false, error: "method_not_allowed" });
  }

  const cronSecret = envValue("NOTIFICATION_CRON_SECRET");
  if (!isUsableSecret(cronSecret)) {
    // Beállítás nélkül (vagy helykitöltő/rövid titokkal) a függvény nem
    // hívható és nem küld: no-op. Értéket sosem adunk vissza.
    return json(503, {
      ok: false,
      configured: false,
      claimed: 0,
      ...(cronSecret
        ? { invalid: ["NOTIFICATION_CRON_SECRET"] }
        : { missing: ["NOTIFICATION_CRON_SECRET"] }),
    });
  }
  const provided = req.headers.get("x-notification-cron-secret") ?? "";
  if (!timingSafeEqual(provided, cronSecret!)) {
    return json(401, { ok: false, error: "unauthorized" });
  }

  const supabaseUrlRaw = envValue("SUPABASE_URL");
  const serviceKey = envValue("SUPABASE_SERVICE_ROLE_KEY");
  if (!isHttpsUrl(supabaseUrlRaw) || !isUsableSecret(serviceKey)) {
    return json(503, {
      ok: false,
      configured: false,
      claimed: 0,
      missing: ["SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY"],
    });
  }
  const supabaseUrl = supabaseUrlRaw!.replace(/\/$/, "");

  // Csatornánkénti ellenőrzés sorfoglalás előtt: a hibásan/helykitöltővel
  // beállított csatorna sorai queued állapotban maradnak, nem égnek el
  // próbálkozásokon. A másik, helyesen beállított csatorna mehet.
  const invalid: string[] = [];
  const checkSetting = (name: string, usable: boolean): boolean => {
    if (!usable && envValue(name)) invalid.push(name);
    return usable;
  };

  // Nem &&-lánc: minden hibás változó neve bekerüljön az `invalid` listába.
  const emailConfigured = [
    checkSetting("RESEND_API_KEY", isUsableSecret(envValue("RESEND_API_KEY"))),
    checkSetting(
      "NOTIFICATION_FROM_EMAIL",
      isUsableEmailSetting(envValue("NOTIFICATION_FROM_EMAIL")),
    ),
    checkSetting(
      "NOTIFICATION_REPLY_TO",
      !envValue("NOTIFICATION_REPLY_TO") ||
        isUsableEmailSetting(envValue("NOTIFICATION_REPLY_TO")),
    ),
  ].every(Boolean);
  const pushConfigured = [
    checkSetting("VAPID_PUBLIC_KEY", isValidVapidPublicKey(envValue("VAPID_PUBLIC_KEY"))),
    checkSetting("VAPID_PRIVATE_KEY", isValidVapidPrivateKey(envValue("VAPID_PRIVATE_KEY"))),
    checkSetting("VAPID_SUBJECT", isValidVapidSubject(envValue("VAPID_SUBJECT"))),
  ].every(Boolean);

  const channels: string[] = [];
  if (emailConfigured) channels.push("email");
  if (pushConfigured) channels.push("push");

  const siteUrlRaw = envValue("SITE_URL");
  if (siteUrlRaw && !isHttpsUrl(siteUrlRaw)) {
    return json(503, {
      ok: false,
      configured: false,
      claimed: 0,
      invalid: [...invalid, "SITE_URL"],
    });
  }

  if (channels.length === 0) {
    // Egyik csatorna sincs (helyesen) beállítva: nem foglalunk sort,
    // semmi nem vész el.
    return json(200, {
      ok: true,
      configured: false,
      claimed: 0,
      missing: [
        "RESEND_API_KEY + NOTIFICATION_FROM_EMAIL (e-mail)",
        "VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY + VAPID_SUBJECT (push)",
      ],
      ...(invalid.length > 0 ? { invalid } : {}),
    });
  }

  const siteUrl = (siteUrlRaw ?? "https://piacpro.hu").replace(/\/$/, "");

  let limit = 20;
  try {
    const body = await req.json().catch(() => null) as { limit?: unknown } | null;
    if (typeof body?.limit === "number" && Number.isFinite(body.limit)) {
      limit = Math.max(1, Math.min(50, Math.floor(body.limit)));
    }
  } catch {
    // Üres/hibás body esetén az alapértelmezett limit marad.
  }

  const claim = await restJson(`${supabaseUrl}/rest/v1/rpc/claim_notification_outbox`, {
    method: "POST",
    headers: serviceHeaders(serviceKey!),
    body: JSON.stringify({
      p_channels: channels,
      p_limit: limit,
      p_worker: "notification-sender",
    }),
  });
  if (!claim.ok || !Array.isArray(claim.data)) {
    return json(502, { ok: false, error: "claim_failed", status: claim.status });
  }

  const rows = (claim.data as OutboxRow[]).map(normalizeRow);
  const summary = { claimed: rows.length, sent: 0, skipped: 0, retry: 0, failed: 0 };

  for (const row of rows) {
    let result: SendResult;
    try {
      result = await processRow(row, supabaseUrl, serviceKey!, siteUrl);
    } catch (err) {
      result = { outcome: "retry", error: `unexpected: ${String(err).slice(0, 200)}` };
    }

    if (result.outcome === "sent") {
      summary.sent++;
      await patchOutbox(supabaseUrl, serviceKey!, row.id, {
        status: "sent",
        sent_at: new Date().toISOString(),
        last_error: null,
        locked_at: null,
      });
    } else if (result.outcome === "skipped") {
      summary.skipped++;
      await patchOutbox(supabaseUrl, serviceKey!, row.id, {
        status: "skipped",
        last_error: result.reason,
        locked_at: null,
      });
    } else if (row.attempts >= MAX_ATTEMPTS) {
      summary.failed++;
      await patchOutbox(supabaseUrl, serviceKey!, row.id, {
        status: "failed",
        last_error: result.error.slice(0, 1000),
        locked_at: null,
      });
    } else {
      summary.retry++;
      const backoffMinutes = Math.min(5 * 2 ** row.attempts, 360);
      await patchOutbox(supabaseUrl, serviceKey!, row.id, {
        // Élő kanonikus várakozó státusz; 'pending' constraint-hibát adna.
        status: "queued",
        last_error: result.error.slice(0, 1000),
        next_attempt_at: new Date(Date.now() + backoffMinutes * 60_000).toISOString(),
        locked_at: null,
      });
    }
  }

  return json(200, {
    ok: true,
    configured: true,
    channels,
    ...summary,
    ...(invalid.length > 0 ? { invalid } : {}),
  });
});
