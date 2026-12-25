/**
 * E-mail megerősítési kapu — kliensoldali előellenőrzés + a szerveroldali
 * trigger (supabase/migrations/20261225170000_email_gate_server.sql)
 * hibájának felismerése.
 *
 * A valódi kapu a szerveren van: a listings/messages BEFORE INSERT
 * trigger P0001 kóddal és EMAIL_NOT_CONFIRMED: előtagú üzenettel dob,
 * ha a feladó/eladó e-mailje nincs megerősítve (OAuth és stáb kivétel).
 * A kliensoldali needsEmailConfirmation csak gyors visszajelzés a
 * bejelentkezett felhasználó saját állapotáról; elavult sessionnél a
 * szerverhiba az irányadó, ezért minden küldési út azt is megjeleníti.
 */

export function needsEmailConfirmation(
  user:
    | {
        email_confirmed_at?: string | null;
        confirmed_at?: string | null;
        app_metadata?: { provider?: string };
      }
    | null
    | undefined,
): boolean {
  return Boolean(
    user &&
      user.app_metadata?.provider === 'email' &&
      !user.email_confirmed_at &&
      !user.confirmed_at,
  );
}

/** A szerveroldali trigger gépileg felismerhető jelölése az üzenet elején. */
export const EMAIL_GATE_ERROR_MARKER = 'EMAIL_NOT_CONFIRMED';

/** Magyar, cselekvésre ösztönző üzenet a kapu hibájára. */
export const EMAIL_GATE_MESSAGE =
  'Az első hirdetés vagy üzenet előtt erősítsd meg az e-mail-címedet. ' +
  'Nézd meg a postafiókodat (a spam mappát is), és kattints a megerősítő levél linkjére.';

export type EmailGateErrorLike =
  | {
      message?: string | null;
      details?: string | null;
      hint?: string | null;
      code?: string | null;
    }
  | string
  | null
  | undefined;

/**
 * A szerveroldali e-mail kapu hibája-e?
 *
 * Szándékosan NEM a P0001 hibakódra figyel önmagában: más raise
 * exception (pl. üzenet-RPC-k magyar üzleti hibái) is P0001-et ad.
 * Az EMAIL_NOT_CONFIRMED jelölés az elsődleges; a magyar mondat
 * tartalék, ha valamelyik köztes réteg az előtagot levágná.
 */
export function isEmailGateError(error: EmailGateErrorLike): boolean {
  if (!error) return false;
  const text =
    typeof error === 'string'
      ? error
      : [error.message, error.details, error.hint].filter(Boolean).join(' ');
  if (!text) return false;
  return (
    text.includes(EMAIL_GATE_ERROR_MARKER) ||
    /erősítsd meg az e-mail-címedet/i.test(text)
  );
}

/** Magyar kapuüzenet, ha a hiba a szerveroldali kaputól jött; különben null. */
export function emailGateMessage(error: EmailGateErrorLike): string | null {
  return isEmailGateError(error) ? EMAIL_GATE_MESSAGE : null;
}
