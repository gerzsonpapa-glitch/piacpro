import type { ProducerOrder } from './types';

/**
 * Rendelésenkénti állapot párosítása az üzenetekkel.
 *
 * Egy beszélgetésben több rendelés is lehet: minden rendelésüzenet a
 * SAJÁT rendelésének állapotát mutassa, ne a legutóbbiét. Új rendelésnél
 * a message_id pontosan köt; régi (message_id nélküli) rendeléseket
 * időrendben párosítjuk a még párosítatlan rendelésüzenetekhez.
 */
export interface OrderMessageLike {
  id: string;
  created_at: string;
  content: string;
}

export function isProducerOrderMessage(content: string): boolean {
  return content.includes('Szeretnék rendelni:') && content.split('\n').some((l) => l.startsWith('•'));
}

/** message_id -> rendelés térkép a beszélgetés összes rendelésére. */
export function pairOrdersWithMessages(
  messages: OrderMessageLike[],
  orders: ProducerOrder[],
): Map<string, ProducerOrder> {
  const byMessage = new Map<string, ProducerOrder>();
  const orderMessages = messages
    .filter((m) => isProducerOrderMessage(m.content))
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const sortedOrders = orders
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const legacyOrders: ProducerOrder[] = [];
  for (const order of sortedOrders) {
    if (order.message_id && orderMessages.some((m) => m.id === order.message_id)) {
      byMessage.set(order.message_id, order);
    } else {
      legacyOrders.push(order);
    }
  }
  const unmatched = orderMessages.filter((m) => !byMessage.has(m.id));
  legacyOrders.forEach((order, i) => {
    const msg = unmatched[i];
    if (msg) byMessage.set(msg.id, order);
  });
  return byMessage;
}

export const PRODUCER_ORDER_STATUS_LABEL: Record<ProducerOrder['status'], string> = {
  sent: 'Rendelés elküldve – válaszra vár',
  accepted: 'Rendelés elfogadva',
  delivered: 'Rendelés átadva',
  rejected: 'Rendelés elutasítva',
};
