import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarClock,
  Plus,
  Search,
  Filter,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Play,
  Pause,
  Trash2,
  Edit3,
  User,
  Phone,
  Check,
  ArrowRight,
  Shield,
  Zap,
  Sparkles,
  AlertTriangle,
  Eye,
  Calendar,
  DollarSign,
  Tag,
  MessageCircle,
  Layers,
  ChevronRight,
  X,
  History,
  Activity,
  UserCheck,
  Ban
} from 'lucide-react';
import {
  RecurringCustomerSchedule,
  RecurringScheduleStatus,
  RecurringFrequencyType,
  DayOfWeek,
  Booking,
  GamingResource
} from '../../types';
import { recurringApi, ScheduleWithBookings } from '../../services/recurringApi';
import { bookingApi } from '../../services/bookingApi';
import { equipmentApi } from '../../services/equipmentApi';
import { getNowInKolkata, formatTo12Hour, timeToMinutes, minutesToTime, getDayOfWeekFromDate } from '../../utils/timezone';

interface AdminRecurringCustomersProps {
  passcode: string;
  targetScheduleId?: string | null;
  onClearTargetSchedule?: () => void;
}

const ALL_DAYS: { key: DayOfWeek; label: string; full: string }[] = [
  { key: 'mon', label: 'Mon', full: 'Monday' },
  { key: 'tue', label: 'Tue', full: 'Tuesday' },
  { key: 'wed', label: 'Wed', full: 'Wednesday' },
  { key: 'thu', label: 'Thu', full: 'Thursday' },
  { key: 'fri', label: 'Fri', full: 'Friday' },
  { key: 'sat', label: 'Sat', full: 'Saturday' },
  { key: 'sun', label: 'Sun', full: 'Sunday' },
];

export const AdminRecurringCustomers: React.FC<AdminRecurringCustomersProps> = ({
  passcode,
  targetScheduleId,
  onClearTargetSchedule,
}) => {
  const [schedules, setSchedules] = useState<RecurringCustomerSchedule[]>([]);
  const [todayBookings, setTodayBookings] = useState<Booking[]>([]);
  const [resources, setResources] = useState<GamingResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | RecurringScheduleStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [equipmentFilter, setEquipmentFilter] = useState<string>('all');

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<RecurringCustomerSchedule | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ScheduleWithBookings | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [occurrenceEditTarget, setOccurrenceEditTarget] = useState<{ schedule: RecurringCustomerSchedule; booking: Booking } | null>(null);

  // Form State for Add / Edit
  const [formData, setFormData] = useState({
    customerName: '',
    phone: '',
    resourceId: '',
    startTime: '18:00',
    endTime: '19:00',
    frequency: 'daily' as RecurringFrequencyType,
    selectedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as DayOfWeek[],
    startDate: getNowInKolkata().dateStr,
    endDate: '',
    agreedPrice: 240,
    discountType: 'none' as 'none' | 'fixed' | 'percentage',
    discountValue: 0,
    notes: '',
  });

  // Today in Asia/Kolkata
  const todayKolkata = useMemo(() => getNowInKolkata().dateStr, []);
  const todayDayOfWeek = useMemo(() => getDayOfWeekFromDate(todayKolkata), [todayKolkata]);

  // Load all initial data
  const loadData = useCallback(async (isSilent = false) => {
    if (isSilent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [schedulesData, todayBookingsData, eqData] = await Promise.all([
        recurringApi.getRecurringSchedules(passcode),
        bookingApi.getAdminBookings(passcode, { date: todayKolkata }),
        equipmentApi.getEquipmentSummary(passcode).catch(() => ({ resources: [] })),
      ]);

      setSchedules(schedulesData || []);
      setTodayBookings(todayBookingsData || []);
      if (eqData && Array.isArray(eqData.resources) && eqData.resources.length > 0) {
        setResources(eqData.resources);
      }
    } catch (err: any) {
      console.error('Error loading recurring schedules:', err);
      setError(err?.message || 'Failed to load regular customer schedules.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [passcode, todayKolkata]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Notification Banner dismiss helper
  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => setSuccessMessage(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  // Recalculate price when resource or time changes in Add/Edit form
  const computePrice = useCallback((resourceId: string, startTime: string, endTime: string): number => {
    const startM = timeToMinutes(startTime);
    const endM = timeToMinutes(endTime);
    if (endM <= startM) return 0;
    const duration = endM - startM;

    const res = resources.find(r => r.id === resourceId);
    if (!res) {
      // Fallback
      if (resourceId.toLowerCase().includes('pool')) return duration * 4;
      return Math.round((250 / 60) * duration);
    }

    if (res.category === 'pool' || res.id.toLowerCase().includes('pool')) {
      return duration * 4;
    }

    const rate = res.ratePerHour || 250;
    return Math.round((rate / 60) * duration);
  }, [resources]);

  // When form time or resource changes, auto-suggest agreedPrice
  const handleFormTimeChange = (startTime: string, endTime: string, resourceId: string) => {
    const calculated = computePrice(resourceId, startTime, endTime);
    setFormData(prev => ({
      ...prev,
      startTime,
      endTime,
      resourceId,
      agreedPrice: calculated,
    }));
  };

  // Open Add Regular Customer modal
  const handleOpenAddModal = () => {
    const defaultResource = resources[0]?.id || 'ps5-1';
    const initialPrice = computePrice(defaultResource, '18:00', '19:00');
    setFormData({
      customerName: '',
      phone: '',
      resourceId: defaultResource,
      startTime: '18:00',
      endTime: '19:00',
      frequency: 'daily',
      selectedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      startDate: todayKolkata,
      endDate: '',
      agreedPrice: initialPrice,
      discountType: 'none',
      discountValue: 0,
      notes: '',
    });
    setShowAddModal(true);
  };

  // Open Edit Schedule modal
  const handleOpenEditModal = (sch: RecurringCustomerSchedule) => {
    setEditingSchedule(sch);
    setFormData({
      customerName: sch.customerName,
      phone: sch.phone,
      resourceId: sch.resourceId,
      startTime: sch.startTime,
      endTime: sch.endTime,
      frequency: sch.frequency,
      selectedDays: sch.selectedDays || ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      startDate: sch.startDate,
      endDate: sch.endDate || '',
      agreedPrice: sch.agreedPrice,
      discountType: sch.discountType || 'none',
      discountValue: sch.discountValue || 0,
      notes: sch.notes || '',
    });
  };

  // Submit Add Customer Schedule
  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.customerName.trim()) {
      alert('Please enter a customer name.');
      return;
    }
    if (!formData.phone.trim() || formData.phone.trim().length < 10) {
      alert('Please enter a valid 10-digit mobile number.');
      return;
    }

    const matchedRes = resources.find(r => r.id === formData.resourceId);
    const resourceName = matchedRes ? matchedRes.name : formData.resourceId;

    try {
      setLoading(true);
      await recurringApi.createRecurringSchedule(passcode, {
        customerName: formData.customerName.trim(),
        phone: formData.phone.trim(),
        resourceId: formData.resourceId,
        resourceName,
        startTime: formData.startTime,
        endTime: formData.endTime,
        frequency: formData.frequency,
        selectedDays: formData.selectedDays,
        startDate: formData.startDate,
        endDate: formData.endDate || undefined,
        agreedPrice: Number(formData.agreedPrice),
        discountType: formData.discountType,
        discountValue: Number(formData.discountValue),
        notes: formData.notes.trim() || undefined,
      });

      setShowAddModal(false);
      setSuccessMessage(`Regular customer schedule created for ${formData.customerName}! 14-day upcoming bookings generated.`);
      await loadData(true);
    } catch (err: any) {
      alert(err?.message || 'Failed to create recurring customer schedule.');
    } finally {
      setLoading(false);
    }
  };

  // Submit Edit Customer Schedule
  const handleUpdateSchedule = async (e: React.FormEvent, applyToFuture: boolean = true) => {
    e.preventDefault();
    if (!editingSchedule) return;

    const matchedRes = resources.find(r => r.id === formData.resourceId);
    const resourceName = matchedRes ? matchedRes.name : formData.resourceId;

    try {
      setLoading(true);
      await recurringApi.updateRecurringSchedule(
        passcode,
        editingSchedule.id,
        {
          customerName: formData.customerName.trim(),
          phone: formData.phone.trim(),
          resourceId: formData.resourceId,
          resourceName,
          startTime: formData.startTime,
          endTime: formData.endTime,
          frequency: formData.frequency,
          selectedDays: formData.selectedDays,
          startDate: formData.startDate,
          endDate: formData.endDate || undefined,
          agreedPrice: Number(formData.agreedPrice),
          discountType: formData.discountType,
          discountValue: Number(formData.discountValue),
          notes: formData.notes.trim() || undefined,
        },
        applyToFuture
      );

      setEditingSchedule(null);
      setSuccessMessage(`Recurring schedule for ${formData.customerName} updated! Future bookings synchronized.`);
      await loadData(true);
    } catch (err: any) {
      alert(err?.message || 'Failed to update recurring schedule.');
    } finally {
      setLoading(false);
    }
  };

  // Toggle Status: Pause or Resume
  const handleToggleStatus = async (sch: RecurringCustomerSchedule) => {
    const nextStatus: RecurringScheduleStatus = sch.status === 'active' ? 'paused' : 'active';
    const confirmText = nextStatus === 'paused'
      ? `Pause recurring schedule for ${sch.customerName}? Future uncompleted slots will be released immediately.`
      : `Resume recurring schedule for ${sch.customerName}? 14-day slots will be re-reserved immediately.`;

    if (!window.confirm(confirmText)) return;

    try {
      setLoading(true);
      await recurringApi.setRecurringScheduleStatus(passcode, sch.id, nextStatus);
      setSuccessMessage(`Schedule ${nextStatus === 'active' ? 'resumed' : 'paused'} for ${sch.customerName}.`);
      await loadData(true);
    } catch (err: any) {
      alert(err?.message || 'Failed to update schedule status.');
    } finally {
      setLoading(false);
    }
  };

  // Delete Schedule Permanently
  const handleDeleteSchedule = async (id: string) => {
    try {
      setLoading(true);
      await recurringApi.deleteRecurringSchedule(passcode, id);
      setDeleteConfirmId(null);
      setSuccessMessage('Recurring schedule deleted and upcoming reservations released.');
      await loadData(true);
    } catch (err: any) {
      alert(err?.message || 'Failed to delete recurring schedule.');
    } finally {
      setLoading(false);
    }
  };

  // Quick Action on Occurrence: 'arrived' | 'not_coming' | 'skipped' | 'cancelled' | 'released'
  const handleOccurrenceAction = async (
    sch: RecurringCustomerSchedule,
    date: string,
    action: 'arrived' | 'not_coming' | 'skipped' | 'cancelled' | 'released'
  ) => {
    const actionLabel =
      action === 'arrived'
        ? 'mark as Arrived'
        : action === 'not_coming'
        ? `mark as Not Coming (freeing slot on ${date})`
        : action === 'skipped'
        ? `skip the session on ${date}`
        : action === 'cancelled'
        ? `cancel the occurrence on ${date}`
        : `release the slot on ${date}`;

    if (action !== 'arrived') {
      const confirmRelease = window.confirm(
        `Are you sure you want to ${actionLabel} for ${sch.customerName} on ${date}?\n\n` +
        `This ONLY cancels ${date}. The rest of the recurring schedule stays active.`
      );
      if (!confirmRelease) return;
    }

    try {
      setRefreshing(true);
      const res = await recurringApi.recordRecurringOccurrenceAction(passcode, sch.id, date, action);
      setSuccessMessage(res.message);
      await loadData(true);
      if (historyTarget && historyTarget.id === sch.id) {
        const detailed = await recurringApi.getRecurringScheduleById(passcode, sch.id);
        setHistoryTarget(detailed);
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to record occurrence action.');
    } finally {
      setRefreshing(false);
    }
  };

  // Open History / linked bookings drawer
  const handleViewHistory = useCallback(async (sch: RecurringCustomerSchedule) => {
    try {
      setHistoryLoading(true);
      const detailed = await recurringApi.getRecurringScheduleById(passcode, sch.id);
      setHistoryTarget(detailed);
    } catch (err: any) {
      alert(err?.message || 'Failed to load booking history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [passcode]);

  // Deep-link directly from consolidated recurring notification to the exact schedule
  useEffect(() => {
    if (!targetScheduleId || loading || schedules.length === 0) return;
    const match = schedules.find((s) => s.id === targetScheduleId);
    if (match) {
      setStatusFilter('all');
      setSearchQuery(match.customerName);
      handleViewHistory(match);
    }
    onClearTargetSchedule?.();
  }, [targetScheduleId, loading, schedules, handleViewHistory, onClearTargetSchedule]);

  // Trigger manual 14-day rolling generation
  const handleTriggerSync = async () => {
    try {
      setRefreshing(true);
      const res = await recurringApi.triggerRecurringGeneration(passcode, 14);
      setSuccessMessage(`Sync Complete: ${res.generatedCount} new slots reserved, ${res.conflictsCount} conflicts detected.`);
      await loadData(true);
    } catch (err: any) {
      alert(err?.message || 'Failed to trigger recurring generation.');
    } finally {
      setRefreshing(false);
    }
  };

  // Filtered schedules
  const filteredSchedules = useMemo(() => {
    return schedules.filter(sch => {
      // Status filter
      if (statusFilter !== 'all' && sch.status !== statusFilter) return false;

      // Equipment filter
      if (equipmentFilter !== 'all' && sch.resourceId !== equipmentFilter) return false;

      // Day of week filter
      if (dayFilter !== 'all') {
        const d = dayFilter as DayOfWeek;
        if (!sch.selectedDays.includes(d)) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const nameMatch = sch.customerName.toLowerCase().includes(q);
        const phoneMatch = sch.phone.includes(q);
        const resMatch = (sch.resourceName || '').toLowerCase().includes(q) || sch.resourceId.toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch && !resMatch) return false;
      }

      return true;
    });
  }, [schedules, statusFilter, equipmentFilter, dayFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const total = schedules.length;
    const active = schedules.filter(s => s.status === 'active').length;
    const paused = schedules.filter(s => s.status === 'paused').length;

    // Today's recurring bookings
    const todayRecurring = todayBookings.filter(b => Boolean(b.recurringScheduleId) || Boolean(b.isRecurring));
    const todayArrived = todayRecurring.filter(b => b.attendanceStatus === 'arrived').length;
    const todaySkipped = todayRecurring.filter(b => b.status === 'cancelled' || b.attendanceStatus === 'not_coming' || b.attendanceStatus === 'skipped').length;
    const todayPending = todayRecurring.filter(b => b.status === 'confirmed' && (!b.attendanceStatus || b.attendanceStatus === 'scheduled')).length;

    return { total, active, paused, todayRecurringCount: todayRecurring.length, todayArrived, todaySkipped, todayPending };
  }, [schedules, todayBookings]);

  return (
    <div className="space-y-6">
      {/* 1. Header & Title Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-brand-surface/60 border border-brand-border/60 rounded-2xl p-5 backdrop-blur-md">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-brand-gold/20 via-brand-surface to-brand-gold/10 border border-brand-gold/40 flex items-center justify-center text-brand-gold shadow-lg shadow-brand-gold/10">
            <CalendarClock className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold tracking-wide text-brand-cream font-mono uppercase">
                Regular Customers
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-brand-gold/20 text-brand-gold border border-brand-gold/40">
                Auto-Recurring
              </span>
            </div>
            <p className="text-xs text-brand-subtle mt-0.5">
              Automated daily & weekly recurring slot reservations with independent daily occurrence controls.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-brand-border/80 bg-brand-surface/80 hover:bg-brand-surface text-brand-subtle hover:text-brand-cream text-xs font-mono transition-all disabled:opacity-50"
            title="Refresh All Schedules"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-brand-gold' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleTriggerSync}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-gold/30 bg-brand-gold/10 hover:bg-brand-gold/20 text-brand-gold text-xs font-mono font-medium transition-all"
            title="Re-run 14-day rolling window generator across MongoDB"
          >
            <Zap className="w-3.5 h-3.5 text-brand-gold" />
            <span>Sync 14-Day Slots</span>
          </button>

          <button
            onClick={handleOpenAddModal}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-brand-gold via-amber-400 to-brand-gold text-brand-bg text-xs font-mono font-bold uppercase tracking-wider hover:brightness-110 active:scale-95 transition-all shadow-md shadow-brand-gold/20"
          >
            <Plus className="w-4 h-4" />
            <span>Add Regular Customer</span>
          </button>
        </div>
      </div>

      {/* Success Notification Alert */}
      {successMessage && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-xs font-mono animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-400 hover:text-emerald-200 p-1 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs font-mono">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-rose-400 hover:text-rose-200 p-1 rounded">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Key Metrics & Today's Attendance Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-brand-subtle">Total Regulars</div>
          <div className="text-2xl font-bold font-mono text-brand-cream mt-1">{stats.total}</div>
          <div className="text-[10px] text-brand-subtle/70 mt-0.5">Recurring profiles</div>
        </div>

        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-emerald-400">Active Schedules</div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1">{stats.active}</div>
          <div className="text-[10px] text-emerald-400/70 mt-0.5">Reserving automatically</div>
        </div>

        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-amber-400">Paused Schedules</div>
          <div className="text-2xl font-bold font-mono text-amber-400 mt-1">{stats.paused}</div>
          <div className="text-[10px] text-amber-400/70 mt-0.5">Slots released</div>
        </div>

        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-brand-gold">Today Scheduled</div>
          <div className="text-2xl font-bold font-mono text-brand-gold mt-1">{stats.todayRecurringCount}</div>
          <div className="text-[10px] text-brand-gold/70 mt-0.5">For {todayKolkata}</div>
        </div>

        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-green-400">Arrived Today</div>
          <div className="text-2xl font-bold font-mono text-green-400 mt-1">{stats.todayArrived}</div>
          <div className="text-[10px] text-green-400/70 mt-0.5">Checked-in</div>
        </div>

        <div className="bg-brand-surface/40 border border-brand-border/60 rounded-xl p-3">
          <div className="text-[11px] font-mono uppercase text-rose-400">Skipped / Released</div>
          <div className="text-2xl font-bold font-mono text-rose-400 mt-1">{stats.todaySkipped}</div>
          <div className="text-[10px] text-rose-400/70 mt-0.5">Slot freed for guests</div>
        </div>
      </div>

      {/* 3. Filters and Search Bar */}
      <div className="bg-brand-surface/40 border border-brand-border/60 rounded-2xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-brand-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, phone, or station..."
            className="w-full pl-9 pr-3 py-2 bg-brand-bg/80 border border-brand-border rounded-xl text-xs text-brand-cream placeholder-brand-subtle/50 focus:outline-none focus:border-brand-gold font-mono"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-subtle hover:text-brand-cream"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Status selector */}
          <div className="flex items-center bg-brand-bg/80 border border-brand-border/80 rounded-xl p-0.5 text-xs font-mono">
            {(['all', 'active', 'paused', 'ended'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg capitalize transition-all ${
                  statusFilter === st
                    ? 'bg-brand-gold text-brand-bg font-bold shadow-sm'
                    : 'text-brand-subtle hover:text-brand-cream'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {/* Equipment selector */}
          <select
            value={equipmentFilter}
            onChange={(e) => setEquipmentFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-brand-bg/80 border border-brand-border/80 rounded-xl text-xs text-brand-cream font-mono focus:outline-none focus:border-brand-gold"
          >
            <option value="all">All Equipment Units</option>
            {resources.map((res) => (
              <option key={res.id} value={res.id}>
                {res.name}
              </option>
            ))}
          </select>

          {/* Day of Week Filter */}
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-brand-bg/80 border border-brand-border/80 rounded-xl text-xs text-brand-cream font-mono focus:outline-none focus:border-brand-gold"
          >
            <option value="all">All Days</option>
            {ALL_DAYS.map((d) => (
              <option key={d.key} value={d.key}>
                {d.full}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4. Regular Customer Cards List */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-8 h-8 text-brand-gold animate-spin" />
          <span className="text-xs font-mono text-brand-subtle">Loading recurring customer schedules...</span>
        </div>
      ) : filteredSchedules.length === 0 ? (
        <div className="py-16 text-center bg-brand-surface/20 border border-dashed border-brand-border/60 rounded-2xl p-8">
          <div className="w-12 h-12 rounded-full bg-brand-gold/10 text-brand-gold flex items-center justify-center mx-auto mb-3">
            <User className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold font-mono text-brand-cream uppercase tracking-wide">
            {schedules.length === 0 ? 'No Regular Customers Yet' : 'No Matching Schedules Found'}
          </h3>
          <p className="text-xs text-brand-subtle max-w-md mx-auto mt-1">
            {schedules.length === 0
              ? 'Create your first recurring customer profile to automatically reserve their favorite equipment and time slot ahead of time.'
              : 'Try clearing your search query or adjusting your status and equipment filters.'}
          </p>
          {schedules.length === 0 && (
            <button
              onClick={handleOpenAddModal}
              className="mt-4 px-4 py-2 rounded-xl bg-brand-gold text-brand-bg text-xs font-mono font-bold uppercase tracking-wider hover:brightness-110 transition-all inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Regular Customer</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredSchedules.map((sch) => {
            // Find today's booking for this schedule if scheduled for today
            const isScheduledForToday =
              sch.selectedDays.includes(todayDayOfWeek) &&
              todayKolkata >= sch.startDate &&
              (!sch.endDate || todayKolkata <= sch.endDate);

            const todayBooking = todayBookings.find(
              (b) =>
                b.recurringScheduleId === sch.id ||
                (b.phone === sch.phone && b.resourceId === sch.resourceId && b.date === todayKolkata)
            );

            const isArrived = todayBooking?.attendanceStatus === 'arrived';
            const isSkippedOrCancelled =
              todayBooking?.status === 'cancelled' ||
              todayBooking?.attendanceStatus === 'not_coming' ||
              todayBooking?.attendanceStatus === 'skipped';
            const isSlotPending = todayBooking && todayBooking.status === 'confirmed' && !isArrived;

            return (
              <div
                key={sch.id}
                className={`relative bg-brand-surface/50 border rounded-2xl p-5 transition-all flex flex-col justify-between ${
                  sch.status === 'active'
                    ? 'border-brand-border/80 hover:border-brand-gold/50 shadow-md shadow-black/20'
                    : sch.status === 'paused'
                    ? 'border-amber-500/30 opacity-80'
                    : 'border-zinc-800 opacity-60'
                }`}
              >
                {/* Header: Customer info & Status pill */}
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-brand-surface border border-brand-border flex items-center justify-center text-brand-gold font-mono font-bold text-sm shrink-0">
                        {sch.customerName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-sm text-brand-cream">{sch.customerName}</h4>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1 ${
                              sch.status === 'active'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                : sch.status === 'paused'
                                ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                                : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                sch.status === 'active'
                                  ? 'bg-emerald-400 animate-pulse'
                                  : sch.status === 'paused'
                                  ? 'bg-amber-400'
                                  : 'bg-zinc-500'
                              }`}
                            />
                            {sch.status}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 mt-1 text-xs font-mono text-brand-subtle">
                          <Phone className="w-3 h-3 text-brand-gold" />
                          <span>{sch.phone}</span>
                          <a
                            href={`https://wa.me/91${sch.phone.replace(/\D/g, '').slice(-10)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#25D366] hover:underline flex items-center gap-0.5 ml-1"
                            title="Chat on WhatsApp"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    </div>

                    {/* Schedule ID badge */}
                    <span className="text-[10px] font-mono text-brand-subtle/70 bg-brand-bg/60 px-2 py-1 rounded-lg border border-brand-border/40">
                      {sch.id}
                    </span>
                  </div>

                  {/* Equipment & Timing Grid */}
                  <div className="grid grid-cols-2 gap-2 mt-4 bg-brand-bg/50 border border-brand-border/50 rounded-xl p-3 text-xs font-mono">
                    <div>
                      <span className="text-[10px] uppercase text-brand-subtle block">Equipment Unit</span>
                      <span className="font-bold text-brand-cream flex items-center gap-1.5 mt-0.5">
                        <Layers className="w-3.5 h-3.5 text-brand-gold" />
                        {sch.resourceName || sch.resourceId}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase text-brand-subtle block">Slot Timing</span>
                      <span className="font-bold text-brand-cream flex items-center gap-1.5 mt-0.5">
                        <Clock className="w-3.5 h-3.5 text-brand-gold" />
                        {formatTo12Hour(sch.startTime)} - {formatTo12Hour(sch.endTime)} ({sch.durationMinutes}m)
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase text-brand-subtle block">Frequency</span>
                      <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                        {sch.frequency === 'daily' ? (
                          <span className="text-brand-cream font-medium">Daily (Every Day)</span>
                        ) : (
                          <div className="flex gap-1">
                            {ALL_DAYS.map((d) => {
                              const isSelected = sch.selectedDays.includes(d.key);
                              return (
                                <span
                                  key={d.key}
                                  className={`px-1.5 py-0.5 text-[9px] rounded ${
                                    isSelected
                                      ? 'bg-brand-gold/20 text-brand-gold font-bold border border-brand-gold/40'
                                      : 'text-zinc-600'
                                  }`}
                                >
                                  {d.label}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase text-brand-subtle block">Agreed Price</span>
                      <span className="font-bold text-emerald-400 flex items-center gap-1 mt-0.5">
                        <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                        ₹{sch.agreedPrice}
                        {sch.discountType && sch.discountType !== 'none' && (
                          <span className="text-[10px] text-brand-subtle font-normal">
                            ({sch.discountType === 'percentage' ? `${sch.discountValue}% off` : `₹${sch.discountValue} off`})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Notes if present */}
                  {sch.notes && (
                    <div className="mt-2 text-[11px] font-mono text-brand-subtle bg-brand-surface/30 px-3 py-1.5 rounded-lg border border-brand-border/40">
                      <span className="text-brand-gold font-semibold">Note:</span> {sch.notes}
                    </div>
                  )}

                  {/* Date range */}
                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-brand-subtle/80">
                    <span>
                      Active from: <strong className="text-brand-cream">{sch.startDate}</strong>
                    </span>
                    <span>
                      {sch.endDate ? (
                        <>
                          Until: <strong className="text-brand-cream">{sch.endDate}</strong>
                        </>
                      ) : (
                        <span className="text-emerald-400/90 font-medium">Ongoing Schedule</span>
                      )}
                    </span>
                  </div>
                </div>

                {/* 5. TODAY'S OCCURRENCE CONTROL BOX (Requirement 3) */}
                <div className="mt-4 pt-3.5 border-t border-brand-border/60">
                  <div className="flex items-center justify-between text-xs font-mono mb-2">
                    <span className="text-brand-subtle flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-brand-gold" />
                      <span>Today's Status ({todayKolkata}):</span>
                    </span>

                    {/* Today's status badge */}
                    {isArrived ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/40 flex items-center gap-1 text-[11px]">
                        <CheckCircle2 className="w-3 h-3" /> Arrived Today
                      </span>
                    ) : isSkippedOrCancelled ? (
                      <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 font-medium border border-rose-500/40 flex items-center gap-1 text-[11px]">
                        <XCircle className="w-3 h-3" /> Skipped / Slot Freed
                      </span>
                    ) : isSlotPending ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40 flex items-center gap-1 text-[11px]">
                        <Clock className="w-3 h-3" /> Reserved & Pending
                      </span>
                    ) : !isScheduledForToday ? (
                      <span className="text-brand-subtle/60 text-[11px]">Not scheduled today</span>
                    ) : (
                      <span className="text-brand-subtle/60 text-[11px]">No slot booked</span>
                    )}
                  </div>

                  {/* Independent Occurrence Quick Action Buttons */}
                  {isSlotPending && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <button
                        onClick={() => handleOccurrenceAction(sch, todayKolkata, 'arrived')}
                        className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-mono font-bold transition-all"
                        title="Mark regular customer as arrived"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Mark Arrived</span>
                      </button>

                      <button
                        onClick={() => handleOccurrenceAction(sch, todayKolkata, 'not_coming')}
                        className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-mono font-medium transition-all"
                        title="Customer called to cancel today. Releases slot immediately without affecting future dates."
                      >
                        <XCircle className="w-3.5 h-3.5 text-amber-400" />
                        <span>Not Coming Today (Free Slot)</span>
                      </button>
                    </div>
                  )}

                  {isSkippedOrCancelled && (
                    <div className="text-[11px] font-mono text-brand-subtle/80 bg-brand-bg/40 p-2 rounded-lg border border-brand-border/40 mt-1 flex items-center justify-between">
                      <span>Today's reservation was released for public/walk-in guests.</span>
                      <span className="text-emerald-400 font-semibold">Future intact</span>
                    </div>
                  )}

                  {/* Bottom Action Footer */}
                  <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-brand-border/40 text-xs font-mono">
                    <button
                      onClick={() => handleViewHistory(sch)}
                      className="text-brand-subtle hover:text-brand-cream flex items-center gap-1 transition-colors"
                      title="View attendance rate & linked bookings history"
                    >
                      <History className="w-3.5 h-3.5 text-brand-gold" />
                      <span>History & Stats</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      {/* Pause / Resume */}
                      <button
                        onClick={() => handleToggleStatus(sch)}
                        className={`p-1.5 rounded-lg border transition-all ${
                          sch.status === 'active'
                            ? 'border-amber-500/40 text-amber-400 hover:bg-amber-500/10'
                            : 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10'
                        }`}
                        title={sch.status === 'active' ? 'Pause schedule (releases future slots)' : 'Resume schedule'}
                      >
                        {sch.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>

                      {/* Edit Schedule */}
                      <button
                        onClick={() => handleOpenEditModal(sch)}
                        className="p-1.5 rounded-lg border border-brand-border hover:border-brand-gold text-brand-subtle hover:text-brand-cream hover:bg-brand-surface transition-all"
                        title="Edit schedule timing, pricing, or days"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete */}
                      <button
                        onClick={() => setDeleteConfirmId(sch.id)}
                        className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 transition-all"
                        title="Delete schedule permanently"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 6. ADD REGULAR CUSTOMER MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-brand-bg border border-brand-gold/40 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-brand-border/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-gold/20 text-brand-gold flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold font-mono text-brand-cream uppercase tracking-wide">
                  Add Regular Customer
                </h3>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-brand-subtle hover:text-brand-cream p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSchedule} className="space-y-4 text-xs font-mono">
              {/* Customer Name & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Customer Full Name *</label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-brand-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={formData.customerName}
                      onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                      placeholder="e.g. Sahil Verma"
                      className="w-full pl-9 pr-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-brand-subtle block mb-1">Phone Number (10 Digits) *</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-brand-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="e.g. 9876543210"
                      className="w-full pl-9 pr-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                    />
                  </div>
                </div>
              </div>

              {/* Equipment Unit */}
              <div>
                <label className="text-brand-subtle block mb-1">Gaming Station / Resource Unit *</label>
                <select
                  value={formData.resourceId}
                  onChange={(e) => {
                    const nextRes = e.target.value;
                    handleFormTimeChange(formData.startTime, formData.endTime, nextRes);
                  }}
                  className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                >
                  {resources.map((res) => (
                    <option key={res.id} value={res.id}>
                      {res.name} ({res.category.toUpperCase()} - ₹{res.ratePerHour}/hr)
                    </option>
                  ))}
                </select>
              </div>

              {/* Start Time & End Time */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Start Time *</label>
                  <input
                    type="time"
                    required
                    value={formData.startTime}
                    onChange={(e) => handleFormTimeChange(e.target.value, formData.endTime, formData.resourceId)}
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div>
                  <label className="text-brand-subtle block mb-1">End Time *</label>
                  <input
                    type="time"
                    required
                    value={formData.endTime}
                    onChange={(e) => handleFormTimeChange(formData.startTime, e.target.value, formData.resourceId)}
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>
              </div>

              {/* Duration info */}
              <div className="p-2.5 rounded-xl bg-brand-surface/40 border border-brand-border flex items-center justify-between text-brand-subtle">
                <span>Calculated Duration:</span>
                <span className="font-bold text-brand-gold">
                  {Math.max(0, timeToMinutes(formData.endTime) - timeToMinutes(formData.startTime))} minutes
                </span>
              </div>

              {/* Frequency Selection */}
              <div>
                <label className="text-brand-subtle block mb-1">Recurrence Frequency *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFormData({
                        ...formData,
                        frequency: 'daily',
                        selectedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
                      })
                    }
                    className={`py-2 px-3 rounded-xl border text-center font-mono font-medium transition-all ${
                      formData.frequency === 'daily'
                        ? 'border-brand-gold bg-brand-gold/15 text-brand-gold font-bold'
                        : 'border-brand-border bg-brand-surface text-brand-subtle'
                    }`}
                  >
                    Every Day (Daily)
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, frequency: 'selected_days' })}
                    className={`py-2 px-3 rounded-xl border text-center font-mono font-medium transition-all ${
                      formData.frequency === 'selected_days'
                        ? 'border-brand-gold bg-brand-gold/15 text-brand-gold font-bold'
                        : 'border-brand-border bg-brand-surface text-brand-subtle'
                    }`}
                  >
                    Selected Days of Week
                  </button>
                </div>
              </div>

              {/* Weekday Checkboxes (if selected_days) */}
              {formData.frequency === 'selected_days' && (
                <div className="space-y-1.5 p-3 rounded-xl bg-brand-surface/40 border border-brand-border">
                  <span className="text-[11px] text-brand-subtle block">Select Recurring Weekdays:</span>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ALL_DAYS.map((d) => {
                      const isChecked = formData.selectedDays.includes(d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => {
                            const next = isChecked
                              ? formData.selectedDays.filter((k) => k !== d.key)
                              : [...formData.selectedDays, d.key];
                            setFormData({ ...formData, selectedDays: next });
                          }}
                          className={`px-3 py-1 rounded-lg border font-mono text-xs transition-all ${
                            isChecked
                              ? 'bg-brand-gold text-brand-bg font-bold border-brand-gold'
                              : 'bg-brand-surface text-brand-subtle border-brand-border hover:border-brand-gold/50'
                          }`}
                        >
                          {d.full}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Date Range: Start Date & Optional End Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={formData.startDate}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div>
                  <label className="text-brand-subtle block mb-1">End Date (Optional)</label>
                  <input
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    placeholder="Ongoing if empty"
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>
              </div>

              {/* Agreed Price & Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Agreed Price (₹ Per Session) *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-subtle">₹</span>
                    <input
                      type="number"
                      required
                      min="0"
                      value={formData.agreedPrice}
                      onChange={(e) => setFormData({ ...formData, agreedPrice: Number(e.target.value) })}
                      className="w-full pl-8 pr-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                    />
                  </div>
                  <span className="text-[10px] text-brand-subtle mt-0.5 block">
                    Pool is auto-calculated at ₹4/min. You can override if agreed otherwise.
                  </span>
                </div>

                <div>
                  <label className="text-brand-subtle block mb-1">Discount (Optional)</label>
                  <div className="flex gap-2">
                    <select
                      value={formData.discountType}
                      onChange={(e) => setFormData({ ...formData, discountType: e.target.value as any })}
                      className="px-2 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none"
                    >
                      <option value="none">No Discount</option>
                      <option value="percentage">% Off</option>
                      <option value="fixed">Fixed ₹ Off</option>
                    </select>
                    {formData.discountType !== 'none' && (
                      <input
                        type="number"
                        min="0"
                        value={formData.discountValue}
                        onChange={(e) => setFormData({ ...formData, discountValue: Number(e.target.value) })}
                        placeholder="Value"
                        className="w-20 px-2 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="text-brand-subtle block mb-1">Admin Notes / Preferences (Optional)</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="e.g. VIP regular, prefers controller 2, pays monthly"
                  className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold resize-none"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-brand-border/60">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-brand-border text-brand-subtle hover:text-brand-cream hover:bg-brand-surface transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-xl bg-brand-gold text-brand-bg font-bold uppercase tracking-wider hover:brightness-110 active:scale-95 transition-all shadow-md shadow-brand-gold/20 flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Save & Generate Slots</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. EDIT SCHEDULE MODAL (Requirement 4: Option for occurrence vs all future) */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-brand-bg border border-brand-gold/40 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-brand-border/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-gold/20 text-brand-gold flex items-center justify-center">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-mono text-brand-cream uppercase tracking-wide">
                    Edit Recurring Schedule
                  </h3>
                  <span className="text-[11px] font-mono text-brand-subtle">
                    {editingSchedule.customerName} ({editingSchedule.id})
                  </span>
                </div>
              </div>
              <button
                onClick={() => setEditingSchedule(null)}
                className="text-brand-subtle hover:text-brand-cream p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form className="space-y-4 text-xs font-mono">
              {/* Timing */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Start Time *</label>
                  <input
                    type="time"
                    required
                    value={formData.startTime}
                    onChange={(e) => handleFormTimeChange(e.target.value, formData.endTime, formData.resourceId)}
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div>
                  <label className="text-brand-subtle block mb-1">End Time *</label>
                  <input
                    type="time"
                    required
                    value={formData.endTime}
                    onChange={(e) => handleFormTimeChange(formData.startTime, e.target.value, formData.resourceId)}
                    className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                  />
                </div>
              </div>

              {/* Station Resource */}
              <div>
                <label className="text-brand-subtle block mb-1">Equipment Station *</label>
                <select
                  value={formData.resourceId}
                  onChange={(e) => {
                    const nextRes = e.target.value;
                    handleFormTimeChange(formData.startTime, formData.endTime, nextRes);
                  }}
                  className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                >
                  {resources.map((res) => (
                    <option key={res.id} value={res.id}>
                      {res.name} ({res.category.toUpperCase()} - ₹{res.ratePerHour}/hr)
                    </option>
                  ))}
                </select>
              </div>

              {/* Agreed Price */}
              <div>
                <label className="text-brand-subtle block mb-1">Agreed Price (₹ Per Session)</label>
                <input
                  type="number"
                  min="0"
                  value={formData.agreedPrice}
                  onChange={(e) => setFormData({ ...formData, agreedPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="text-brand-subtle block mb-1">Admin Notes</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-brand-surface border border-brand-border rounded-xl text-brand-cream focus:outline-none focus:border-brand-gold resize-none"
                />
              </div>

              {/* Action Buttons: Apply to Future vs Cancel */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-brand-border/60">
                <span className="text-[11px] text-brand-subtle text-center sm:text-left">
                  Updates will synchronize all upcoming uncompleted bookings in the 14-day window.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingSchedule(null)}
                    className="px-4 py-2 rounded-xl border border-brand-border text-brand-subtle hover:text-brand-cream"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleUpdateSchedule(e, true)}
                    className="px-5 py-2 rounded-xl bg-brand-gold text-brand-bg font-bold uppercase tracking-wider hover:brightness-110 active:scale-95 transition-all"
                  >
                    Update All Future
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 8. HISTORY & STATS DRAWER / MODAL (Requirement 5) */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-brand-bg border border-brand-gold/40 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-brand-border/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-gold/20 text-brand-gold flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-mono text-brand-cream uppercase tracking-wide">
                    Customer Attendance & Bookings History
                  </h3>
                  <span className="text-[11px] font-mono text-brand-subtle">
                    {historyTarget.customerName} ({historyTarget.phone})
                  </span>
                </div>
              </div>
              <button
                onClick={() => setHistoryTarget(null)}
                className="text-brand-subtle hover:text-brand-cream p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Attendance Metrics */}
            {(() => {
              const bookings = historyTarget.linkedBookings || [];
              const totalCount = bookings.length;
              const arrivedCount = bookings.filter((b) => b.attendanceStatus === 'arrived').length;
              const skippedCount = bookings.filter(
                (b) => b.status === 'cancelled' || b.attendanceStatus === 'not_coming' || b.attendanceStatus === 'skipped'
              ).length;
              const completedOrPastCount = bookings.filter(
                (b) => b.date <= todayKolkata && b.status !== 'cancelled'
              ).length;
              const attendanceRate =
                totalCount > 0 ? Math.round((arrivedCount / (arrivedCount + skippedCount || 1)) * 100) : 100;

              return (
                <div className="grid grid-cols-4 gap-2 text-xs font-mono">
                  <div className="bg-brand-surface/40 border border-brand-border rounded-xl p-2.5 text-center">
                    <span className="text-[10px] text-brand-subtle uppercase block">Total Generated</span>
                    <span className="text-lg font-bold text-brand-cream mt-0.5">{totalCount}</span>
                  </div>
                  <div className="bg-brand-surface/40 border border-brand-border rounded-xl p-2.5 text-center">
                    <span className="text-[10px] text-emerald-400 uppercase block">Arrived</span>
                    <span className="text-lg font-bold text-emerald-400 mt-0.5">{arrivedCount}</span>
                  </div>
                  <div className="bg-brand-surface/40 border border-brand-border rounded-xl p-2.5 text-center">
                    <span className="text-[10px] text-rose-400 uppercase block">Skipped/Freed</span>
                    <span className="text-lg font-bold text-rose-400 mt-0.5">{skippedCount}</span>
                  </div>
                  <div className="bg-brand-surface/40 border border-brand-border rounded-xl p-2.5 text-center">
                    <span className="text-[10px] text-brand-gold uppercase block">Attendance Rate</span>
                    <span className="text-lg font-bold text-brand-gold mt-0.5">{attendanceRate}%</span>
                  </div>
                </div>
              );
            })()}

            {/* Linked Bookings List */}
            <div className="space-y-2">
              <span className="text-xs font-mono text-brand-subtle uppercase tracking-wider block">
                Linked Occurrence Bookings (Next 14 Days & History):
              </span>

              {(!historyTarget.linkedBookings || historyTarget.linkedBookings.length === 0) ? (
                <div className="text-center py-8 text-xs font-mono text-brand-subtle bg-brand-surface/20 rounded-xl">
                  No linked bookings generated yet.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {historyTarget.linkedBookings.map((b) => {
                    const isToday = b.date === todayKolkata;
                    return (
                      <div
                        key={b.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-mono ${
                          isToday
                            ? 'bg-brand-gold/10 border-brand-gold/40'
                            : b.status === 'cancelled'
                            ? 'bg-rose-950/20 border-rose-500/30 opacity-70'
                            : 'bg-brand-surface/40 border-brand-border/60'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-brand-cream">{b.date}</span>
                            {isToday && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-brand-gold text-brand-bg">
                                TODAY
                              </span>
                            )}
                            <span className="text-brand-subtle">{b.startTime}{b.endTime ? ` - ${b.endTime}` : ''}</span>
                          </div>
                          <div className="text-[11px] text-brand-subtle flex items-center gap-2">
                            <span>ID: {b.id}</span>
                            <span>•</span>
                            <span>₹{b.totalAmount ?? b.totalPrice ?? 0}</span>
                            <span>•</span>
                            <span className="capitalize">{b.paymentStatus || 'pending'}</span>
                          </div>
                        </div>

                        {/* Status / Attendance Pill + Quick Cancel Occurrence button */}
                        <div className="flex items-center gap-2">
                          {b.attendanceStatus === 'arrived' ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold text-[10px] border border-emerald-500/30">
                              Arrived
                            </span>
                          ) : b.status === 'cancelled' ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-medium text-[10px] border border-rose-500/30">
                              Cancelled / Freed
                            </span>
                          ) : (
                            <>
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/30">
                                Reserved
                              </span>
                              <button
                                type="button"
                                onClick={() => handleOccurrenceAction(historyTarget, b.date, 'cancelled')}
                                disabled={refreshing}
                                className="px-2 py-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[10px] font-bold transition-colors disabled:opacity-50"
                                title="Cancel this occurrence and free the slot without regenerating it"
                              >
                                Cancel Date
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-brand-border/60 flex justify-end">
              <button
                onClick={() => setHistoryTarget(null)}
                className="px-4 py-2 rounded-xl bg-brand-surface border border-brand-border text-brand-cream text-xs font-mono"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. DELETE CONFIRMATION MODAL */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
          <div className="bg-brand-bg border border-rose-500/50 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-bold font-mono text-sm uppercase tracking-wide">
                Delete Recurring Schedule?
              </h3>
            </div>
            <p className="text-xs font-mono text-brand-subtle">
              Are you sure you want to permanently delete this recurring customer schedule?
              <br /><br />
              <strong className="text-rose-300">Warning:</strong> All upcoming uncompleted bookings for this schedule will be cancelled and immediately released for other guests.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 rounded-xl border border-brand-border text-brand-subtle hover:text-brand-cream text-xs font-mono"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteSchedule(deleteConfirmId)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs font-mono uppercase tracking-wider transition-all"
              >
                Delete & Release Slots
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
