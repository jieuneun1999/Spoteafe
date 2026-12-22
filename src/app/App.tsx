import { RouterProvider } from 'react-router';
import { router } from './routes';
import { Toaster } from 'sonner';
import { useEffect, useRef } from 'react';
import { useAppStore, type SyncTrigger } from './store';
import { bootstrapSupabaseDemo, fetchPublicCatalog, reconcileSupabaseOrders, syncSupabaseHistoryEvents } from './lib/supabaseSync';
import { subscribeDashboardRealtime, subscribePublicCatalogRealtime } from './lib/supabaseRealtime';
import { toast } from 'sonner';
import { clearCorruptedOrders } from './utils/clearCorruptedOrders';
import { isBlockedQueueOrder } from './utils/orderFilters';

const STORAGE_KEY = 'aura-cafe-storage';

export default function App() {
  const hydrateRemoteData = useAppStore((state) => state.hydrateRemoteData);
  const historyEvents = useAppStore((state) => state.historyEvents);
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const userRole = useAppStore((state) => state.userRole);
  const isStaff = isAuthenticated && (userRole === 'admin' || userRole === 'barista');
  const syncedHistoryEventIds = useRef<Set<string>>(new Set());
  const startupCleanupPromise = useRef<Promise<void> | null>(null);

  const ensureStartupCleanup = async () => {
    if (!startupCleanupPromise.current) {
      startupCleanupPromise.current = clearCorruptedOrders().catch((error) => {
        console.warn('Error checking for corrupted orders:', error);
      });
    }

    await startupCleanupPromise.current;
  };

  useEffect(() => {
    // Prevent framer-motion useScroll offset calculation warning
    document.documentElement.style.position = 'relative';
    document.body.style.position = 'relative';

    let active = true;
    let debounceTimer: number | null = null;
    let followUpTimer: number | null = null;
    let syncInFlight = false;
    let queuedSource: SyncTrigger | null = null;
    let lastOrderUpdateTime = 0;
    let lastInventoryUpdateTime = 0;

    const syncSnapshot = async (source: SyncTrigger = 'initial') => {
      if (!active) return;
      // Debounce rapid order status updates - don't resync immediately after order change
      // Give Supabase time to propagate the update (250ms buffer)
      if (source === 'realtime') {
        const timeSinceOrderUpdate = Date.now() - lastOrderUpdateTime;
        if (timeSinceOrderUpdate < 250) {
          console.log(`[Sync] Skipping sync - order update still propagating (${timeSinceOrderUpdate}ms ago)`);
          return;
        }

        const timeSinceInventoryUpdate = Date.now() - lastInventoryUpdateTime;
        if (timeSinceInventoryUpdate < 750) {
          console.log(`[Sync] Skipping sync - inventory update still propagating (${timeSinceInventoryUpdate}ms ago)`);
          return;
        }
      }

      if (syncInFlight) {
        queuedSource = source;
        return;
      }

      syncInFlight = true;

      try {
        await ensureStartupCleanup();

        if (isStaff) {
          const localState = useAppStore.getState();
          console.log('[Sync] Staff detected, fetching full Supabase snapshot...');
          const snapshot = await bootstrapSupabaseDemo().catch((err) => {
            console.error('[Sync] bootstrapSupabaseDemo failed:', err);
            return null;
          });
          if (!snapshot || !active) {
            console.warn('[Sync] Snapshot failed or component unmounted');
            return;
          }
          console.log('[Sync] Snapshot retrieved, inventory items:', snapshot.inventory.length);

          const filteredLocalOrders = localState.orders.filter((order) => !isBlockedQueueOrder(order));
          const filteredSnapshotOrders = snapshot.orders.filter((order) => !isBlockedQueueOrder(order));

          // Skip reconciliation if we just updated an order - trust the Supabase snapshot instead
          const skipReconciliation = source === 'realtime' && (Date.now() - lastOrderUpdateTime) < 1000;

          if (skipReconciliation) {
            console.log('[Sync] Skipping order reconciliation - recent update still propagating');
          } else {
            const reconcileResult = await reconcileSupabaseOrders(
            filteredLocalOrders,
            filteredSnapshotOrders.map((order) => ({ id: order.id, status: order.status })),
            localState.receipts
            ).catch(() => ({ created: 0, updated: 0 }));

            if (reconcileResult.created > 0) {
            toast.success(
              `Recovered ${reconcileResult.created} missing order(s) to Supabase.`,
              { duration: 5000 }
            );
            }
          }

          hydrateRemoteData({
            products: snapshot.products,
            productRecipes: snapshot.productRecipes,
            inventory: snapshot.inventory,
            orders: filteredSnapshotOrders,
            receipts: snapshot.receipts,
            historyEvents: snapshot.historyEvents,
            inventoryAdjustments: snapshot.inventoryAdjustments,
            wasteLogs: snapshot.wasteLogs,
            supplierContacts: snapshot.supplierContacts,
            supplierRequests: snapshot.supplierRequests,
          }, { source });
          return;
        }

        console.log('[Sync] Not staff (isStaff=false), fetching public catalog only. isAuthenticated:', isAuthenticated, 'role:', userRole);
        const catalog = await fetchPublicCatalog().catch((err) => {
          console.error('[Sync] fetchPublicCatalog failed:', err);
          return null;
        });
        if (!catalog || !active) {
          console.warn('[Sync] Catalog fetch failed');
          return;
        }
        hydrateRemoteData({ products: catalog }, { source });
      } finally {
        syncInFlight = false;
        if (queuedSource) {
          const nextSource = queuedSource;
          queuedSource = null;
          void syncSnapshot(nextSource);
        }
      }
    };

    const scheduleSync = (source: SyncTrigger, debounceMs = 140, includeFollowUp = false, followUpMs = 1100) => {
      if (!active) return;
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        void syncSnapshot(source);
      }, debounceMs);

      if (includeFollowUp) {
        if (followUpTimer) {
          window.clearTimeout(followUpTimer);
        }
        followUpTimer = window.setTimeout(() => {
          void syncSnapshot(source);
        }, followUpMs);
      }
    };

    void syncSnapshot('initial');

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleSync('visibility', 140, true, 1100);
      }
    };

    const onFocus = () => scheduleSync('focus', 140, true, 1100);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      scheduleSync('storage', 80, true, 900);
    };
    const onAppSyncSignal = (event: Event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason ?? 'manual';
      const isOrderWrite = reason.startsWith('order-');
      const isInventoryWrite = reason.startsWith('inventory-');
            if (isOrderWrite) {
              lastOrderUpdateTime = Date.now();
              console.log('[Sync] Order update detected, timestamp recorded:', lastOrderUpdateTime);
            }
      if (isInventoryWrite) {
        lastInventoryUpdateTime = Date.now();
        console.log('[Sync] Inventory update detected, timestamp recorded:', lastInventoryUpdateTime);
      }
      scheduleSync('realtime', isOrderWrite ? 240 : 100, true, isOrderWrite ? 900 : 1100);
    };

    const onSyncError = (event: Event) => {
      const detail = (event as CustomEvent<{ label?: string; error?: string }>).detail ?? {};
      const label = detail.label || '';
      const msg = detail.error || detail.label || 'Sync failed';

      if (label === 'admin-delete-fallback') {
        toast(`Admin API failed — used fallback to Supabase. Changes persisted.`, { duration: 6000 });
      } else {
        toast.error(`Supabase sync failed: ${msg}`, { duration: 5000 });
      }
      console.warn('[Sync Error]', detail);
    };

    const realtimeUnsubscribe = isStaff
      ? subscribeDashboardRealtime(() => scheduleSync('realtime', 100, true, 1100))
      : subscribePublicCatalogRealtime(() => scheduleSync('realtime', 100, true, 1100));
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      scheduleSync('interval', 140);
    }, 30000);

    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    window.addEventListener('aura-cafe-sync', onAppSyncSignal as EventListener);
    window.addEventListener('aura-cafe-sync-error', onSyncError as EventListener);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
      }
      if (followUpTimer) {
        window.clearTimeout(followUpTimer);
      }
      realtimeUnsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('aura-cafe-sync', onAppSyncSignal as EventListener);
      window.removeEventListener('aura-cafe-sync-error', onSyncError as EventListener);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrateRemoteData, isStaff]);

  useEffect(() => {
    if (!isStaff || historyEvents.length === 0) return;

    const unsyncedEvents = historyEvents.filter((event) => !syncedHistoryEventIds.current.has(event.id));
    if (unsyncedEvents.length === 0) return;

    void (async () => {
      // Always mark as synced attempt (whether successful or not) to prevent infinite queuing.
      // History events are audit logs - nice to have but not critical if sync fails.
      const synced = await syncSupabaseHistoryEvents(unsyncedEvents);
      unsyncedEvents.forEach((event) => syncedHistoryEventIds.current.add(event.id));

      if (!synced) {
        console.debug(`[App] History event sync skipped. Queue auto-cleared (${unsyncedEvents.length} events).`);
      }
    })();
  }, [historyEvents, isStaff]);

  return (
    <>
      <RouterProvider router={router} />
      <Toaster position="bottom-right" />
    </>
  );
}
