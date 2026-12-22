import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, Inbox, Mail, Search, Ban, Clock3, RefreshCcw, Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { toast } from 'sonner';
import { useAppStore, type SupplierContact, type SupplierRequest, type SupplierRequestStatus } from '../../store';
import { bootstrapSupabaseDemo, fetchSupplierSnapshot, fetchSupplierDataFromBackend } from '../../lib/supabaseSync';

const STATUS_STYLES: Record<SupplierRequestStatus, { chip: string; dot: string; label: string }> = {
  pending: { chip: 'bg-amber-100 text-amber-800 border-amber-200', dot: 'bg-amber-500', label: 'Pending' },
  approved: { chip: 'bg-emerald-100 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500', label: 'Approved' },
  void: { chip: 'bg-rose-100 text-rose-800 border-rose-200', dot: 'bg-rose-500', label: 'Void' },
};

const ACTION_META: Record<'approved' | 'void', { title: string; body: string; buttonClass: string }> = {
  approved: {
    title: 'Approve Supplier Request',
    body: 'This will mark the request as approved and sync it live across active dashboards.',
    buttonClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  },
  void: {
    title: 'Void Supplier Request',
    body: 'This will mark the request as void and sync it live across active dashboards.',
    buttonClass: 'bg-rose-600 hover:bg-rose-700 text-white',
  },
};

const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function SupplierView() {
  const supplierRequests = useAppStore((state) => state.supplierRequests);
  const supplierContacts = useAppStore((state) => state.supplierContacts);
  const hydrateRemoteData = useAppStore((state) => state.hydrateRemoteData);
  const addSupplierContact = useAppStore((state) => state.addSupplierContact);
  const toggleSupplierContactActive = useAppStore((state) => state.toggleSupplierContactActive);
  const deleteSupplierContact = useAppStore((state) => state.deleteSupplierContact);
  const updateSupplierRequestStatus = useAppStore((state) => state.updateSupplierRequestStatus);
  const [searchQuery, setSearchQuery] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierDisplayName, setSupplierDisplayName] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');
  const [supplierActive, setSupplierActive] = useState(true);
  const [confirming, setConfirming] = useState<{ id: string; action: 'approved' | 'void' } | null>(null);

  const pendingRequests = useMemo(
    () => supplierRequests.filter((request) => request.status === 'pending'),
    [supplierRequests]
  );

  const summary = useMemo(() => {
    const pending = pendingRequests.length;
    return { total: pending, pending };
  }, [pendingRequests]);

  const filteredRequests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...pendingRequests]
      .filter((request) => {
        if (!query) return true;
        return (
          request.itemName.toLowerCase().includes(query) ||
          request.supplierEmail.toLowerCase().includes(query) ||
          String(request.quantity).includes(query)
        );
      })
        .sort((a, b) => b.createdAt - a.createdAt);
      }, [pendingRequests, searchQuery]);

  const sortedContacts = useMemo(
    () => [...supplierContacts].sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt - a.createdAt),
    [supplierContacts]
  );

  const contactSummary = useMemo(() => ({
    total: supplierContacts.length,
    active: supplierContacts.filter((contact) => contact.active).length,
  }), [supplierContacts]);

  useEffect(() => {
    let active = true;
    void (async () => {
      console.log('[SupplierView] Initial load: fetching supplier data...');
      
      // Try backend first (avoids RLS 403 errors)
      let snapshot = await fetchSupplierDataFromBackend().catch((err) => {
        console.error('[SupplierView] fetchSupplierDataFromBackend failed:', err);
        return null;
      });
      
      // Fall back to Supabase if backend unavailable
      if (!snapshot) {
        console.log('[SupplierView] Backend unavailable, trying Supabase bootstrap...');
        const bootstrapSnapshot = await bootstrapSupabaseDemo().catch((err) => {
          console.error('[SupplierView] bootstrapSupabaseDemo failed:', err);
          return null;
        });
        snapshot = bootstrapSnapshot
          ? { supplierRequests: bootstrapSnapshot.supplierRequests, supplierContacts: bootstrapSnapshot.supplierContacts }
          : await fetchSupplierSnapshot().catch((err) => {
            console.error('[SupplierView] fetchSupplierSnapshot fallback failed:', err);
            return null;
          });
      }
      
      console.log('[SupplierView] Using snapshot:', snapshot ? `${snapshot.supplierRequests.length} requests, ${snapshot.supplierContacts.length} contacts` : 'null');
      if (!active || !snapshot) return;

      hydrateRemoteData(
        {
          supplierRequests: snapshot.supplierRequests,
          supplierContacts: snapshot.supplierContacts,
        },
        { source: 'manual' }
      );
    })();

    return () => {
      active = false;
    };
  }, [hydrateRemoteData, supplierRequests.length]);

  useEffect(() => {
    let active = true;

    const syncNow = async () => {
      // Try backend first, then fall back to Supabase
      let snapshot = await fetchSupplierDataFromBackend().catch(() => null);
      
      if (!snapshot) {
        const bootstrapSnapshot = await bootstrapSupabaseDemo().catch(() => null);
        snapshot = bootstrapSnapshot
          ? { supplierRequests: bootstrapSnapshot.supplierRequests, supplierContacts: bootstrapSnapshot.supplierContacts }
          : await fetchSupplierSnapshot().catch(() => null);
      }
      
      if (!active || !snapshot) return;

      hydrateRemoteData(
        {
          supplierRequests: snapshot.supplierRequests,
          supplierContacts: snapshot.supplierContacts,
        },
        { source: 'manual' }
      );
    };

    void syncNow();
    const timer = window.setInterval(() => {
      void syncNow();
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hydrateRemoteData]);

  const adminApi = (import.meta as any).env.VITE_ADMIN_API_URL?.replace(/\/$/, '');

  const refreshSupplierSnapshot = useCallback(async () => {
    // Try backend first, then fall back to Supabase
    let snapshot = await fetchSupplierDataFromBackend().catch(() => null);
    
    if (!snapshot) {
      const bootstrapSnapshot = await bootstrapSupabaseDemo().catch(() => null);
      snapshot = bootstrapSnapshot
        ? { supplierRequests: bootstrapSnapshot.supplierRequests, supplierContacts: bootstrapSnapshot.supplierContacts }
        : await fetchSupplierSnapshot().catch(() => null);
    }
    
    if (!snapshot) return;

    hydrateRemoteData(
      {
        supplierRequests: snapshot.supplierRequests,
        supplierContacts: snapshot.supplierContacts,
      },
      { source: 'manual' }
    );
  }, [hydrateRemoteData]);

  const handleStatusChange = async (request: SupplierRequest, status: SupplierRequestStatus) => {
    if (request.status === status) return;

    if (adminApi) {
      try {
        const response = await fetch(`${adminApi}/supplier_requests/${encodeURIComponent(request.id)}/status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw new Error(text || `Admin API responded ${response.status}`);
        }

        await refreshSupplierSnapshot();
        toast.success(`${request.itemName} marked ${STATUS_STYLES[status].label.toLowerCase()}.`);
        return;
      } catch (error) {
        console.error('Supplier status update via admin API failed:', error);
      }
    }

    updateSupplierRequestStatus(request.id, status);
    toast.success(`${request.itemName} marked ${STATUS_STYLES[status].label.toLowerCase()}.`);
  };

  const handleAddSupplierContact = () => {
    const email = supplierEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Enter a valid supplier email.');
      return;
    }

    const doLocalUpdate = () => {
      // update local store so UI reflects immediately
      addSupplierContact({
        email,
        displayName: supplierDisplayName,
        notes: supplierNotes,
        active: supplierActive,
      });
      setSupplierEmail('');
      setSupplierDisplayName('');
      setSupplierNotes('');
      setSupplierActive(true);
      toast.success(supplierDisplayName ? `${supplierDisplayName} saved.` : 'Supplier email saved.');
    };

    if (adminApi) {
      // Try admin service first (service-role upsert). In dev you can run admin server with ADMIN_MODE=dev.
      fetch(`${adminApi}/supplier_contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, displayName: supplierDisplayName, notes: supplierNotes, active: supplierActive }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const txt = await res.text().catch(() => '');
            throw new Error(txt || `Admin API responded ${res.status}`);
          }

          // Refresh snapshot from Supabase to ensure store is authoritative
          const snapshot = await bootstrapSupabaseDemo().catch(() => null);
          const supplierSnapshot = snapshot
            ? { supplierContacts: snapshot.supplierContacts }
            : await fetchSupplierSnapshot().catch(() => null);
          if (supplierSnapshot) {
            hydrateRemoteData({ supplierContacts: supplierSnapshot.supplierContacts }, { source: 'manual' });
            toast.success('Supplier email saved and synced.');
          } else {
            // Fallback to local update
            doLocalUpdate();
          }
        })
        .catch((err) => {
          console.error('Admin API upsert failed:', err?.message ?? err);
          // fallback to local update which will try to sync via existing sync path
          doLocalUpdate();
        });
    } else {
      // No admin API configured — use existing client-side flow
      doLocalUpdate();
    }
  };

  const handleToggleContact = (contact: SupplierContact) => {
    toggleSupplierContactActive(contact.id, !contact.active);
    toast.success(`${contact.email} ${contact.active ? 'disabled' : 'enabled'}.`);
  };

  const handleDeleteContact = (contact: SupplierContact) => {
    deleteSupplierContact(contact.id);
    toast.success(`${contact.email} removed.`);
  };

  return (
    <div className="w-full flex flex-col gap-4 sm:gap-5 md:gap-6 h-full px-2 sm:px-4 md:px-0">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 lg:gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D8C4AC]/40 bg-white/60 px-2.5 sm:px-3 py-1.5 text-[10px] sm:text-xs font-bold uppercase tracking-[0.18em] text-[#4D0E13]/65">
            <Inbox size={13} /> Supplier Dashboard
          </div>
          <h2 className="mt-3 text-2xl sm:text-3xl md:text-4xl font-serif text-[#4D0E13] tracking-tight">Supplier Requests</h2>
          <p className="mt-1 text-xs sm:text-sm font-medium text-[#4D0E13]/60 max-w-2xl">
            Incoming supplier emails are parsed by the backend and stored as pending requests here. Change the status to approved, pending, or void and it will sync to Supabase.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 sm:gap-3">
          <div className="rounded-2xl border border-white/60 bg-white/55 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-3 shadow-sm min-w-max">
            <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.18em] text-[#4D0E13]/45">Pending</p>
            <p className="mt-1 text-xl sm:text-2xl font-serif text-[#4D0E13]">{summary.pending}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 sm:gap-3 items-center">
        <div className="flex items-center gap-2 bg-white/55 border border-[#D8C4AC]/35 rounded-2xl px-3 sm:px-3.5 py-2 sm:py-3 backdrop-blur-md shadow-sm">
          <Search size={15} className="text-[#4D0E13]/55 shrink-0" />
          <input
            type="text"
            placeholder="Search item, supplier email, or quantity"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent text-sm text-[#4D0E13] placeholder:text-[#4D0E13]/35 outline-none"
          />
        </div>

        <div className="rounded-full px-3 sm:px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
          Pending only
        </div>
      </div>

      <div className="rounded-[1.5rem] border border-white/60 bg-white/50 backdrop-blur-xl shadow-[0_14px_34px_rgba(77,14,19,0.08)] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-[#D8C4AC]/25 bg-white/45">
          <div>
            <h3 className="font-serif text-lg sm:text-xl text-[#4D0E13]">Request Queue</h3>
            <p className="text-xs sm:text-sm text-[#4D0E13]/55 font-medium">
              {summary.total} pending request{summary.total === 1 ? '' : 's'} in queue
            </p>
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#4D0E13]/55 whitespace-nowrap">
            <Clock3 size={13} /> Auto-polls every 10s
          </div>
        </div>

        <div className="p-3 sm:p-4 md:p-6">
          <AnimatePresence mode="popLayout">
            {filteredRequests.length > 0 ? (
              <div className="w-full">
                <ul className="divide-y divide-[#EFE7DF]">
                  {filteredRequests.map((request) => {
                    const tone = STATUS_STYLES[request.status];
                    return (
                      <motion.li
                        key={request.id}
                        layout
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.14 }}
                        className="px-2 py-3 sm:px-3 sm:py-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-[150px_minmax(0,1fr)_110px_140px_120px] xl:grid-cols-[200px_minmax(0,1fr)_140px_180px_140px] gap-2 sm:gap-2.5 items-start sm:items-center">
                          {/* Status */}
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.14em] ${tone.chip}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                              <span className="hidden sm:inline">{tone.label}</span>
                              <span className="sm:hidden">{tone.label.slice(0, 3)}</span>
                            </span>
                          </div>

                          {/* Product name */}
                          <div className="min-w-0 sm:col-span-1 md:col-span-1">
                            <div className="flex items-center gap-2 sm:gap-3">
                              <h4 className="text-sm sm:text-base md:text-[18px] lg:text-[20px] font-serif font-semibold text-[#2b1a18] truncate">
                                {request.inventoryItemName ?? request.itemName}
                              </h4>
                            </div>
                            <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-[#4D0E13]/65 truncate">
                              <span className="font-medium">{request.supplierEmail}</span>
                            </p>
                          </div>

                          {/* Quantity + unit */}
                          <div className="flex items-center justify-start gap-1.5 sm:gap-2">
                            <div className="text-base sm:text-lg md:text-[20px] font-serif font-bold text-[#3B1014] tabular-nums">
                              {request.quantity}
                            </div>
                            <div className="text-[11px] sm:text-sm font-bold uppercase text-[#4D0E13]/75">{request.unit ?? ''}</div>
                          </div>

                          {/* Date - hidden on small screens, shown on md+ */}
                          <div className="hidden md:block text-[11px] md:text-sm text-[#4D0E13]/65">
                            <div className="hidden lg:block">{formatDate(request.createdAt)}</div>
                            <div className="lg:hidden text-[10px]">{new Date(request.createdAt).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}</div>
                          </div>

                          {/* Actions */}
                          <div className="flex items-center justify-start sm:justify-end gap-1 sm:gap-2 col-span-1 sm:col-span-2 md:col-span-1">
                            <button
                              type="button"
                              onClick={() => setConfirming({ id: request.id, action: 'approved' })}
                              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-0.5 sm:gap-1 rounded-full border px-2 sm:px-3 py-1.5 text-[9px] sm:text-[10px] lg:text-[11px] font-bold tracking-[0.08em] ${
                                request.status === 'approved'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              <CheckCircle2 size={12} className="hidden sm:inline" /> <span className="hidden sm:inline">Approve</span><span className="sm:hidden">✓</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirming({ id: request.id, action: 'void' })}
                              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-0.5 sm:gap-1 rounded-full border px-2 sm:px-3 py-1.5 text-[9px] sm:text-[10px] lg:text-[11px] font-bold tracking-[0.08em] ${
                                request.status === 'void'
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                              }`}
                            >
                              <Ban size={12} className="hidden sm:inline" /> <span className="hidden sm:inline">Void</span><span className="sm:hidden">✕</span>
                            </button>
                          </div>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="py-16 text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F5EFE6] text-[#4D0E13]/40">
                  <Inbox size={28} />
                </div>
                <h4 className="font-serif text-2xl text-[#4D0E13]">No supplier requests found</h4>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#4D0E13]/55 font-medium">
                  This queue shows pending requests only. Approved and void requests are moved to History under the Supplier section.
                </p>
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="rounded-[1.5rem] border border-white/60 bg-white/50 backdrop-blur-xl shadow-[0_14px_34px_rgba(77,14,19,0.08)] overflow-hidden">
        <div className="flex flex-col gap-3 sm:gap-4 px-4 sm:px-6 py-3 sm:py-4 border-b border-[#D8C4AC]/25 bg-white/45">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 sm:gap-3">
            <div>
              <h3 className="font-serif text-lg sm:text-xl text-[#4D0E13]">Supplier Email Registry</h3>
              <p className="mt-1 text-xs sm:text-sm text-[#4D0E13]/55 font-medium max-w-2xl">
                Add supplier inboxes here. The backend listener reads this list from Supabase, so any active address will start producing pending requests without editing env files.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 sm:gap-3 text-xs font-bold uppercase tracking-[0.16em] text-[#4D0E13]/55 whitespace-nowrap">
              <span className="rounded-full border border-[#D8C4AC]/35 bg-white/70 px-2 sm:px-3 py-1.5 sm:py-2">{contactSummary.active} active</span>
              <span className="rounded-full border border-[#D8C4AC]/35 bg-white/70 px-2 sm:px-3 py-1.5 sm:py-2">{contactSummary.total} total</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1.1fr_1fr_1fr_auto] gap-3 items-end">
            <input
              type="email"
              value={supplierEmail}
              onChange={(e) => setSupplierEmail(e.target.value)}
              placeholder="supplier@example.com"
              className="rounded-2xl border border-[#D8C4AC]/35 bg-white/80 px-4 py-2.5 sm:py-3 text-sm text-[#4D0E13] placeholder:text-[#4D0E13]/35 outline-none"
            />
            <input
              type="text"
              value={supplierDisplayName}
              onChange={(e) => setSupplierDisplayName(e.target.value)}
              placeholder="Supplier name"
              className="rounded-2xl border border-[#D8C4AC]/35 bg-white/80 px-4 py-2.5 sm:py-3 text-sm text-[#4D0E13] placeholder:text-[#4D0E13]/35 outline-none"
            />
            <input
              type="text"
              value={supplierNotes}
              onChange={(e) => setSupplierNotes(e.target.value)}
              placeholder="Notes or branch"
              className="hidden md:block rounded-2xl border border-[#D8C4AC]/35 bg-white/80 px-4 py-3 text-sm text-[#4D0E13] placeholder:text-[#4D0E13]/35 outline-none"
            />
            <button
              type="button"
              onClick={handleAddSupplierContact}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#4D0E13] px-3 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-sm font-bold text-[#EEE4DA] shadow-sm transition-colors hover:bg-[#3f0c10]"
            >
              <Plus size={16} /> <span className="hidden sm:inline">Save Email</span><span className="sm:hidden">Save</span>
            </button>
          </div>
          {/* Notes field for mobile */}
          <input
            type="text"
            value={supplierNotes}
            onChange={(e) => setSupplierNotes(e.target.value)}
            placeholder="Notes or branch"
            className="md:hidden rounded-2xl border border-[#D8C4AC]/35 bg-white/80 px-4 py-2.5 text-sm text-[#4D0E13] placeholder:text-[#4D0E13]/35 outline-none"
          />

          <p className="text-xs text-[#4D0E13]/55 font-medium">
            Only active emails in this registry are allowed to send Restock Approval requests.
          </p>

          <label className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#4D0E13]/60">
            <input
              type="checkbox"
              checked={supplierActive}
              onChange={(e) => setSupplierActive(e.target.checked)}
              className="h-4 w-4 rounded border-[#D8C4AC] text-[#4D0E13]"
            />
            Start active
          </label>
        </div>

        <div className="p-3 sm:p-4 md:p-6">
          {sortedContacts.length > 0 ? (
            <ul className="divide-y divide-[#EFE7DF] rounded-2xl border border-[#E7D9CC]/70 bg-white/80 overflow-hidden">
              {sortedContacts.map((contact) => (
                <li key={contact.id} className="px-3 sm:px-4 py-3 sm:py-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2.5 sm:gap-3 items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 sm:px-2.5 py-1 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.16em] ${contact.active ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-rose-100 text-rose-800 border-rose-200'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${contact.active ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          {contact.active ? 'Active' : 'Disabled'}
                        </span>
                        <span className="text-sm sm:text-[15px] font-semibold text-[#2b1a18] font-serif truncate">
                          {contact.displayName || 'Unnamed supplier'}
                        </span>
                      </div>

                      <p className="mt-1 sm:mt-1.5 flex items-start sm:items-center gap-2 text-xs sm:text-sm text-[#4D0E13]/65 break-all">
                        <Mail size={13} className="shrink-0 mt-0.5 sm:mt-0" />
                        <span>{contact.email}</span>
                      </p>
                      {contact.notes ? <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#4D0E13]/45 font-medium truncate">{contact.notes}</p> : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:flex-col sm:items-end sm:justify-end">
                      <button
                        type="button"
                        onClick={() => handleToggleContact(contact)}
                        className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-full border px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] transition-colors ${
                          contact.active
                            ? 'bg-amber-100 text-amber-800 border-amber-200'
                            : 'bg-white text-[#4D0E13] border-[#D8C4AC]/40 hover:bg-[#FBF7F2]'
                        }`}
                      >
                        {contact.active ? <Ban size={12} className="hidden sm:inline" /> : <CheckCircle2 size={12} className="hidden sm:inline" />}
                        <span className="hidden sm:inline">{contact.active ? 'Disable' : 'Enable'}</span>
                        <span className="sm:hidden">{contact.active ? 'Off' : 'On'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-full border px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] transition-colors bg-white text-[#4D0E13] border-[#D8C4AC]/40 hover:bg-[#FBF7F2]"
                      >
                        <Trash2 size={12} className="hidden sm:inline" /> <span className="hidden sm:inline">Remove</span><span className="sm:hidden">Del</span>
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-14 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F5EFE6] text-[#4D0E13]/40">
                <Mail size={28} />
              </div>
              <h4 className="font-serif text-2xl text-[#4D0E13]">No supplier emails added yet</h4>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#4D0E13]/55 font-medium">
                Add the supplier inboxes you want the backend listener to accept. Active contacts will start generating pending requests automatically.
              </p>
            </div>
          )}
        </div>
      </div>

      <Dialog open={Boolean(confirming)} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
        {confirming ? (
          <DialogContent className="max-w-md rounded-2xl border-[#D8C4AC]/65 bg-white p-0 shadow-[0_18px_48px_rgba(77,14,19,0.16)]">
            <DialogHeader className="px-5 pt-5 pb-2 text-left">
              <DialogTitle className="font-serif text-3xl leading-none text-[#4D0E13] tracking-tight">
                {ACTION_META[confirming.action].title}
              </DialogTitle>
              <DialogDescription className="pt-2 text-sm font-medium leading-relaxed text-[#4D0E13]/65">
                {ACTION_META[confirming.action].body}
              </DialogDescription>
            </DialogHeader>

            <div className="mx-5 mb-2 rounded-xl border border-[#E6D8CB] bg-[#FCF8F3] px-4 py-3">
              <p className="text-[11px] uppercase tracking-[0.13em] font-bold text-[#4D0E13]/45">Selected request</p>
              <p className="mt-1 font-serif text-lg font-semibold text-[#3B1014]">
                {supplierRequests.find((entry) => entry.id === confirming.id)?.inventoryItemName ?? supplierRequests.find((entry) => entry.id === confirming.id)?.itemName}
              </p>
            </div>

            <div className="px-5 pb-5 pt-1 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(null)}
                className="rounded-full border border-[#D8C4AC]/60 bg-white px-4 py-2 text-sm font-semibold text-[#4D0E13] hover:bg-[#FBF7F2]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = supplierRequests.find((entry) => entry.id === confirming.id);
                  if (req) {
                    void handleStatusChange(req, confirming.action);
                  }
                  setConfirming(null);
                }}
                className={`rounded-full px-4 py-2 text-sm font-bold ${ACTION_META[confirming.action].buttonClass}`}
              >
                Confirm {confirming.action === 'approved' ? 'Approval' : 'Void'}
              </button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}
