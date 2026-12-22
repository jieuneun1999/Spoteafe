/**
 * Utility to clear corrupted or stuck orders from localStorage and Supabase
 * This file can be run once to clean up problematic orders like AURA-2762
 */

import { useAppStore } from '../store';
import { bootstrapSupabaseDemo } from '../lib/supabaseSync';
import { syncSupabaseOrderDelete } from '../lib/supabaseSync';
import { isBlockedQueueOrder } from './orderFilters';

export const clearCorruptedOrders = async () => {
    const store = useAppStore.getState();

    // Find orders that are stuck or corrupted by order number / id.
    const corruptedOrders = store.orders.filter(order => {
        const hasAura = isBlockedQueueOrder(order);
        // Or check if order is very old and still in preparing state (stuck)
        const isStuck = order.status === 'preparing' && (Date.now() - order.createdAt) > 86400000; // older than 1 day
        return hasAura || isStuck;
    });

    console.log('🗑️ Found corrupted orders:', corruptedOrders);

    const remoteSnapshot = await bootstrapSupabaseDemo().catch(() => null);
    const remoteCorruptedOrders = (remoteSnapshot?.orders ?? []).filter(order => {
        return isBlockedQueueOrder(order);
    });

    // Delete each corrupted order
    for (const order of [...corruptedOrders, ...remoteCorruptedOrders]) {
        console.log(`Deleting corrupted order: ${order.id}`);
        store.deleteOrder(order.id);
        // Also sync deletion to Supabase
        await syncSupabaseOrderDelete(order.id);
    }

    // Clear localStorage to remove any stale cache
    try {
        const persistedState = localStorage.getItem('aura-cafe-storage');
        if (persistedState) {
            const parsed = JSON.parse(persistedState);
            if (parsed.state && parsed.state.orders) {
                parsed.state.orders = parsed.state.orders.filter((order: { id?: string; orderNumber?: string }) => {
                    return !isBlockedQueueOrder(order);
                });
                localStorage.setItem('aura-cafe-storage', JSON.stringify(parsed));
            }
        }
    } catch (error) {
        console.error('Error clearing localStorage:', error);
    }

    console.log('✅ Cleanup complete. Refresh the page to see changes.');
};

// Export a manual command that can be run from browser console
declare global {
    interface Window {
        clearCorruptedOrders: typeof clearCorruptedOrders;
    }
}

if (typeof window !== 'undefined') {
    (window as any).clearCorruptedOrders = clearCorruptedOrders;
}
