/**
 * PiacAI belépő gomb — jelenleg nem jelenik meg.
 *
 * Az AI-chat oldal (/piac-ai) nincs élesítve, a cím jelenleg a
 * főoldalra irányít vissza. Amíg nincs döntés az AI-chat
 * élesítéséről, nem mutatunk olyan gombot, ami zsákutcába visz,
 * és nem ígérünk működő asszisztenst. A komponens helye megmarad,
 * hogy élesítéskor egy helyen lehessen visszakapcsolni.
 */
export default function PiacAIHomeWidget({ compact = false }: { compact?: boolean }) {
  void compact;
  return null;
}
