import React, { useState, useEffect, useMemo } from 'react';
import { 
  Gamepad2, 
  Plus, 
  Trash2, 
  Edit3, 
  Wrench, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  Users, 
  Sparkles, 
  Search, 
  X, 
  Save, 
  Layers, 
  Tv, 
  Trophy, 
  RefreshCw,
  Sliders,
  DollarSign,
  Tag,
  ShieldCheck,
  Flame,
  Upload,
  Calendar,
  Eye,
  Play,
  Square,
  User,
  Phone,
  Check
} from 'lucide-react';
import { GamingResource, GameItem, EquipmentSummary, Booking, TimeSlot } from '../../types';
import { equipmentApi } from '../../services/equipmentApi';
import { bookingApi } from '../../services/bookingApi';
import { imageUploadService, compressImage } from '../../services/imageUploadService';
import { calculateBookingPrice } from '../../utils/pricing';
import { getBookingDateStyle } from '../../utils/bookingDateCategory';
import { AdminDiscountSection } from './AdminDiscountSection';

interface AdminEquipmentManagerProps {
  passcode: string;
  onRefreshData?: () => void;
  equipmentId?: string;
  inspectionDate?: string;
}

export const AdminEquipmentManager: React.FC<AdminEquipmentManagerProps> = ({
  passcode,
  onRefreshData,
  equipmentId,
  inspectionDate,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'machines' | 'games'>('machines');
  
  // Data states
  const [summary, setSummary] = useState<EquipmentSummary[]>([]);
  const [resources, setResources] = useState<GamingResource[]>([]);
  const [games, setGames] = useState<GameItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters & Search
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals
  const [showMachineModal, setShowMachineModal] = useState<boolean>(false);
  const [editingMachine, setEditingMachine] = useState<GamingResource | null>(null);
  const [machineForm, setManualMachineForm] = useState({
    name: '',
    category: 'ps5',
    ratePerHour: 150,
    minPlayers: 1,
    maxPlayers: 4,
    machineIdentifier: '',
    specs: '',
    image: '/assets/real/ps5_setup.png',
  });

  const [showGameModal, setShowGameModal] = useState<boolean>(false);
  const [editingGame, setEditingGame] = useState<GameItem | null>(null);
  const [gameForm, setGameForm] = useState({
    title: '',
    category: 'ps5',
    genre: 'Sports',
    description: '',
    image: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=800&q=80',
    minPlayers: 1,
    maxPlayers: 2,
    isAvailable: true,
  });

  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    type: 'equipment' | 'game';
    id: string;
    name: string;
    category?: string;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const [maintenanceTarget, setMaintenanceTarget] = useState<GamingResource | null>(null);
  const [maintenanceReasonInput, setMaintenanceReasonInput] = useState<string>('');

  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [machineUploading, setMachineUploading] = useState<boolean>(false);
  const [gameUploading, setGameUploading] = useState<boolean>(false);

  // Availability Inspector Drawer state (Requirement 5)
  const [selectedStationForAvailability, setSelectedStationForAvailability] = useState<GamingResource | null>(null);
  const [inspectorDate, setInspectorDate] = useState<string>(() => {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  });
  const [inspectorSlots, setInspectorSlots] = useState<TimeSlot[]>([]);
  const [inspectorBookings, setInspectorBookings] = useState<Booking[]>([]);
  const [inspectorOperatingHours, setInspectorOperatingHours] = useState<{ open: string; close: string }>({ open: '11:00', close: '23:00' });
  const [inspectorLoading, setInspectorLoading] = useState<boolean>(false);
  const [inspectorError, setInspectorError] = useState<string | null>(null);
  const [inspectorActionLoading, setInspectorActionLoading] = useState<boolean>(false);

  // Manual Booking Modal inside Equipment Inspector
  const [showManualModal, setShowManualModal] = useState<boolean>(false);
  const [returnToInspectorStation, setReturnToInspectorStation] = useState<{
    station: GamingResource;
    date: string;
  } | null>(null);
  const [manualForm, setManualForm] = useState({
    customerName: '',
    phone: '',
    resourceId: '',
    date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    startTime: '14:00',
    endTime: '15:00',
    durationMinutes: 60,
    numberOfPeople: 1,
    paymentStatus: 'unpaid' as 'paid' | 'unpaid' | 'pending',
    notes: 'Manual booking via Equipment Inspector',
  });
  const [manualDiscountType, setManualDiscountType] = useState<'percentage' | 'fixed' | 'none'>('none');
  const [manualDiscountValue, setManualDiscountValue] = useState<number>(0);
  const [manualDiscountReason, setManualDiscountReason] = useState<string>('');
  const [manualPaymentMethod, setManualPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'other'>('cash');
  const [manualSubmitting, setManualSubmitting] = useState<boolean>(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const timeToMins = (time: string) => {
    if (!time) return 0;
    const [h, m] = time.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const getManualDurationAndPrice = (resId: string, startTime: string, endTime: string, people: number = 1) => {
    const res = resources.find((r) => r.id === resId);
    if (!startTime || !endTime) return { duration: 0, price: 0, formattedDuration: '0m', valid: false };
    const startM = timeToMins(startTime);
    const endM = timeToMins(endTime);
    const duration = endM > startM ? endM - startM : (endM < startM ? (24 * 60 - startM) + endM : 0);
    if (duration <= 0) return { duration: 0, price: 0, formattedDuration: '0m', valid: false };
    const price = res ? calculateBookingPrice(res.category, duration, people, res.ratePerHour) : 0;
    const hours = Math.floor(duration / 60);
    const mins = duration % 60;
    const formattedDuration = hours > 0 ? `${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;
    return { duration, price, formattedDuration, valid: true };
  };

  // Restore inspected station context on mount or URL change
  const lastAppliedEquipmentIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (equipmentId && resources.length > 0) {
      const targetId = equipmentId.trim().toLowerCase();
      // Only trigger auto-open if the prop is different from the last applied ID
      if (lastAppliedEquipmentIdRef.current !== targetId) {
        lastAppliedEquipmentIdRef.current = targetId;
        const matched = resources.find((r) => r.id.toLowerCase() === targetId);
        if (matched) {
          setSelectedStationForAvailability(matched);
          const targetDate = inspectionDate || inspectorDate;
          setInspectorDate(targetDate);
          loadStationAvailability(matched.id, targetDate);
        }
      }
    } else if (!equipmentId) {
      lastAppliedEquipmentIdRef.current = null;
    }
  }, [equipmentId, inspectionDate]);

  // Keep inspected station live data synced when resources are refreshed
  useEffect(() => {
    if (selectedStationForAvailability && resources.length > 0) {
      const refreshed = resources.find((r) => r.id === selectedStationForAvailability.id);
      if (refreshed && refreshed !== selectedStationForAvailability) {
        setSelectedStationForAvailability(refreshed);
      }
    }
  }, [resources]);

  // Time format helper (12-hour AM/PM)
  const formatTime12 = (time24?: string): string => {
    if (!time24) return '';
    const [hStr, mStr] = time24.split(':');
    const h = parseInt(hStr, 10);
    const m = mStr || '00';
    if (isNaN(h)) return time24;
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${m} ${ampm}`;
  };

  const formatTimestampTime = (iso?: string): string => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  // Fetch live availability & bookings for selected station and date
  const loadStationAvailability = async (resourceId: string, date: string) => {
    setInspectorLoading(true);
    setInspectorError(null);
    try {
      const todayKolkata = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      let availSlots: TimeSlot[] = [];
      let opHours = { open: '11:00', close: '23:00' };

      if (date >= todayKolkata) {
        try {
          const availRes = await bookingApi.getAvailability(resourceId, date, 30);
          availSlots = availRes.slots || [];
          if (availRes.operatingHours) opHours = availRes.operatingHours;
        } catch (e: any) {
          console.warn('Could not fetch slot availability:', e);
        }
      }

      const bookingsRes = await bookingApi.getAdminBookings(passcode, { resourceId, date });
      setInspectorSlots(availSlots);
      setInspectorOperatingHours(opHours);
      setInspectorBookings(bookingsRes || []);
    } catch (err: any) {
      setInspectorError(err.message || 'Failed to load station schedule from server.');
    } finally {
      setInspectorLoading(false);
    }
  };

  const handleOpenAvailabilityInspector = (station: GamingResource) => {
    lastAppliedEquipmentIdRef.current = station.id.toLowerCase();
    setSelectedStationForAvailability(station);
    loadStationAvailability(station.id, inspectorDate);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        null,
        '',
        `#/admin?adminTab=equipment&equipmentId=${encodeURIComponent(station.id)}&date=${encodeURIComponent(inspectorDate)}`
      );
    }
  };

  const handleCloseAvailabilityInspector = () => {
    lastAppliedEquipmentIdRef.current = null;
    setSelectedStationForAvailability(null);
    setShowManualModal(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '#/admin?adminTab=equipment');
    }
  };

  const handleInspectorDateChange = (newDate: string) => {
    setInspectorDate(newDate);
    if (selectedStationForAvailability) {
      loadStationAvailability(selectedStationForAvailability.id, newDate);
      if (typeof window !== 'undefined') {
        window.history.replaceState(
          null,
          '',
          `#/admin?adminTab=equipment&equipmentId=${encodeURIComponent(selectedStationForAvailability.id)}&date=${encodeURIComponent(newDate)}`
        );
      }
    }
  };

  const handleOpenManualBooking = () => {
    if (!selectedStationForAvailability) return;
    const targetStation = selectedStationForAvailability;
    const targetDate = inspectorDate;

    // 1. Stash context so we immediately return to this exact inspection view on save/cancel
    setReturnToInspectorStation({
      station: targetStation,
      date: targetDate,
    });

    // 2. Preselect resource ID, date, and capacity for this same equipment
    setManualForm({
      customerName: '',
      phone: '',
      resourceId: targetStation.id,
      date: targetDate,
      startTime: '14:00',
      endTime: '15:00',
      durationMinutes: 60,
      numberOfPeople: Math.max(1, targetStation.playersCapacity?.min || 1),
      paymentStatus: 'unpaid',
      notes: 'Manual booking via Equipment Inspector',
    });
    setManualDiscountType('none');
    setManualDiscountValue(0);
    setManualDiscountReason('');
    setManualPaymentMethod('cash');
    setManualError(null);

    // 3. Immediately close the equipment inspector drawer so it is NOT left open behind the booking form
    setSelectedStationForAvailability(null);

    // 4. Navigate directly to manual booking form
    setShowManualModal(true);
  };

  const handleOpenManualBookingForSlot = (slotStartTime: string, slotEndTime?: string) => {
    if (!selectedStationForAvailability) return;
    const targetStation = selectedStationForAvailability;
    const targetDate = inspectorDate;

    // 1. Stash context so we immediately return to this exact inspection view on save/cancel
    setReturnToInspectorStation({
      station: targetStation,
      date: targetDate,
    });

    // Determine duration and calculated end time
    let duration = 60;
    let calculatedEnd = '15:00';
    if (slotEndTime) {
      const startM = timeToMins(slotStartTime);
      const endM = timeToMins(slotEndTime);
      duration = endM > startM ? endM - startM : 60;
      calculatedEnd = slotEndTime;
    } else {
      const startM = timeToMins(slotStartTime);
      const endM = (startM + 60) % 1440;
      const h = String(Math.floor(endM / 60)).padStart(2, '0');
      const m = String(endM % 60).padStart(2, '0');
      calculatedEnd = `${h}:${m}`;
    }

    setManualForm({
      customerName: '',
      phone: '',
      resourceId: targetStation.id,
      date: targetDate,
      startTime: slotStartTime,
      endTime: calculatedEnd,
      durationMinutes: duration,
      numberOfPeople: Math.max(1, targetStation.playersCapacity?.min || 1),
      paymentStatus: 'unpaid',
      notes: `Manual booking via Equipment Inspector (${slotStartTime} slot)`,
    });
    setManualDiscountType('none');
    setManualDiscountValue(0);
    setManualDiscountReason('');
    setManualPaymentMethod('cash');
    setManualError(null);

    // 2. Immediately close the equipment inspector drawer so it is NOT left open behind the booking form
    setSelectedStationForAvailability(null);

    // 3. Navigate directly to manual booking form
    setShowManualModal(true);
  };

  const handleCancelManualBooking = () => {
    setShowManualModal(false);
    setManualError(null);
    if (returnToInspectorStation) {
      const { station, date } = returnToInspectorStation;
      setSelectedStationForAvailability(station);
      setInspectorDate(date);
      loadStationAvailability(station.id, date);
      if (typeof window !== 'undefined') {
        window.history.replaceState(
          null,
          '',
          `#/admin?adminTab=equipment&equipmentId=${encodeURIComponent(station.id)}&date=${encodeURIComponent(date)}`
        );
      }
      setReturnToInspectorStation(null);
    }
  };

  const handleSubmitManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.customerName || !manualForm.phone || !manualForm.resourceId) {
      setManualError('Please fill in customer name, phone, and resource.');
      return;
    }

    const { duration, price, valid } = getManualDurationAndPrice(
      manualForm.resourceId,
      manualForm.startTime,
      manualForm.endTime,
      manualForm.numberOfPeople
    );

    if (!valid || duration <= 0) {
      setManualError('End time must be after start time.');
      return;
    }

    // Calculate final price with discount
    let discountAmount = 0;
    if (manualDiscountType === 'percentage') {
      discountAmount = Math.round((price * Math.min(100, Math.max(0, manualDiscountValue))) / 100);
    } else if (manualDiscountType === 'fixed') {
      discountAmount = Math.min(price, Math.max(0, Math.round(manualDiscountValue)));
    }
    const finalPrice = Math.max(0, price - discountAmount);

    setManualSubmitting(true);
    setManualError(null);
    try {
      await bookingApi.createManualBooking(passcode, {
        ...manualForm,
        durationMinutes: duration,
        originalPrice: price,
        totalAmount: finalPrice,
        discountType: manualDiscountType,
        discountValue: manualDiscountValue,
        discountAmount,
        discountReason: manualDiscountReason || undefined,
        paymentMethod: manualPaymentMethod,
      });
      setShowManualModal(false);

      // Return directly to the equipment inspection page for the same equipment
      if (returnToInspectorStation) {
        const { station, date } = returnToInspectorStation;
        setSelectedStationForAvailability(station);
        setInspectorDate(date);
        await loadStationAvailability(station.id, date);
        if (typeof window !== 'undefined') {
          window.history.replaceState(
            null,
            '',
            `#/admin?adminTab=equipment&equipmentId=${encodeURIComponent(station.id)}&date=${encodeURIComponent(date)}`
          );
        }
        setSuccessMsg(`Booking created successfully for ${manualForm.customerName} on ${station.name}!`);
        setReturnToInspectorStation(null);
      } else {
        setSuccessMsg(`Booking created successfully for ${manualForm.customerName}!`);
      }

      if (onRefreshData) onRefreshData();
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setManualError(err.message || 'Slot conflict or booking error.');
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleInspectorStartPlay = async (bookingId: string) => {
    if (inspectorActionLoading) return;
    setInspectorActionLoading(true);
    try {
      await bookingApi.startSession(passcode, bookingId);
      if (selectedStationForAvailability) {
        await loadStationAvailability(selectedStationForAvailability.id, inspectorDate);
      }
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      alert(err.message || 'Failed to start session');
    } finally {
      setInspectorActionLoading(false);
    }
  };

  const handleInspectorEndPlay = async (bookingId: string) => {
    if (inspectorActionLoading) return;
    setInspectorActionLoading(true);
    try {
      await bookingApi.endSession(passcode, bookingId);
      if (selectedStationForAvailability) {
        await loadStationAvailability(selectedStationForAvailability.id, inspectorDate);
      }
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      alert(err.message || 'Failed to end session');
    } finally {
      setInspectorActionLoading(false);
    }
  };

  const handleMachineImageUpload = async (file: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Image file size must be less than 10MB.');
      return;
    }
    setMachineUploading(true);
    try {
      const base64 = await compressImage(file, 1600, 1200, 0.85);
      const res = await imageUploadService.uploadImage({
        passcode,
        imageBase64: base64,
        filename: file.name,
        folder: 'equipment',
      });
      setManualMachineForm((prev) => ({ ...prev, image: res.secureUrl || res.url }));
    } catch (err: any) {
      alert(err.message || 'Image upload failed');
    } finally {
      setMachineUploading(false);
    }
  };

  const handleGameImageUpload = async (file: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Image file size must be less than 10MB.');
      return;
    }
    setGameUploading(true);
    try {
      const base64 = await compressImage(file, 1200, 1600, 0.85);
      const res = await imageUploadService.uploadImage({
        passcode,
        imageBase64: base64,
        filename: file.name,
        folder: 'equipment',
      });
      setGameForm((prev) => ({ ...prev, image: res.secureUrl || res.url }));
    } catch (err: any) {
      alert(err.message || 'Game cover upload failed');
    } finally {
      setGameUploading(false);
    }
  };

  // Load data
  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [eqData, gamesData] = await Promise.all([
        equipmentApi.getEquipmentSummary(passcode),
        equipmentApi.getAdminGames(passcode),
      ]);
      setSummary(eqData.summary || []);
      setResources(eqData.resources || []);
      setGames(gamesData || []);
    } catch (err: any) {
      console.error('Failed to load equipment data:', err);
      setError(err?.message || 'Failed to load equipment and games.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (passcode) {
      loadData();
    }
  }, [passcode]);

  // Toast auto-clear
  useEffect(() => {
    if (successMsg) {
      const timer = setTimeout(() => setSuccessMsg(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [successMsg]);

  // Aggregated Overall Metrics
  const totalMachinesCount = resources.filter(r => r.active).length;
  const availableMachinesCount = summary.reduce((acc, curr) => acc + curr.availableMachines, 0);
  const bookedMachinesCount = summary.reduce((acc, curr) => acc + curr.bookedMachines, 0);
  const maintenanceMachinesCount = resources.filter(r => r.active && r.isMaintenance).length;

  // Filtered Machines
  const filteredResources = useMemo(() => {
    return resources.filter(r => {
      if (!r.active) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = r.name.toLowerCase().includes(q);
        const matchId = (r.machineIdentifier || r.id).toLowerCase().includes(q);
        const matchCategory = r.category.toLowerCase().includes(q);
        return matchName || matchId || matchCategory;
      }
      return true;
    });
  }, [resources, categoryFilter, searchQuery]);

  // Filtered Games
  const filteredGames = useMemo(() => {
    return games.filter(g => {
      if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = g.title.toLowerCase().includes(q);
        const matchGenre = (g.genre || '').toLowerCase().includes(q);
        const matchDesc = g.description.toLowerCase().includes(q);
        return matchTitle || matchGenre || matchDesc;
      }
      return true;
    });
  }, [games, categoryFilter, searchQuery]);

  // Unique categories across resources and games
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    resources.forEach(r => { if (r.active) set.add(r.category); });
    games.forEach(g => set.add(g.category));
    return Array.from(set);
  }, [resources, games]);

  // ==========================================
  // HANDLERS: QUANTITY ADJUSTMENT
  // ==========================================
  const handleAdjustQuantity = async (category: string, delta: number) => {
    setActionLoadingId(`qty-${category}-${delta}`);
    setError(null);
    try {
      const res = await equipmentApi.adjustQuantity(passcode, category, delta);
      if (!res.success) {
        setError(res.error || 'Failed to adjust quantity.');
        return;
      }
      setSuccessMsg(delta > 0 ? `Added 1 machine to ${category.toUpperCase()}` : `Removed 1 machine from ${category.toUpperCase()}`);
      await loadData();
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      setError(err?.message || 'Failed to adjust quantity.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ==========================================
  // HANDLERS: MAINTENANCE TOGGLE
  // ==========================================
  const handleOpenMaintenance = (resource: GamingResource) => {
    setMaintenanceTarget(resource);
    setMaintenanceReasonInput(resource.maintenanceReason || '');
  };

  const handleConfirmMaintenance = async () => {
    if (!maintenanceTarget) return;
    const nextState = !maintenanceTarget.isMaintenance;
    setActionLoadingId(maintenanceTarget.id);
    setError(null);

    try {
      await equipmentApi.toggleMaintenance(
        passcode,
        maintenanceTarget.id,
        nextState,
        nextState ? (maintenanceReasonInput.trim() || 'Scheduled servicing') : ''
      );
      setSuccessMsg(`Station "${maintenanceTarget.name}" is now ${nextState ? 'UNDER MAINTENANCE' : 'ACTIVE & BOOKABLE'}.`);
      setMaintenanceTarget(null);
      await loadData();
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update maintenance status.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ==========================================
  // HANDLERS: ADD/EDIT MACHINE
  // ==========================================
  const handleOpenAddMachine = (prefillCategory?: string) => {
    setEditingMachine(null);
    const cat = prefillCategory || (categoryFilter !== 'all' ? categoryFilter : 'ps5');
    const existing = resources.filter(r => r.category === cat);
    const nextNum = existing.length + 1;
    setManualMachineForm({
      name: `${cat.toUpperCase()} Station ${nextNum}`,
      category: cat,
      ratePerHour: existing[0]?.ratePerHour || 150,
      minPlayers: existing[0]?.playersCapacity?.min || 1,
      maxPlayers: existing[0]?.playersCapacity?.max || 4,
      machineIdentifier: `${cat.toUpperCase()}-${String(nextNum).padStart(2, '0')}`,
      specs: existing[0]?.specs?.join(', ') || 'High Performance Setup',
      image: existing[0]?.image || '/assets/real/ps5_setup.png',
    });
    setShowMachineModal(true);
  };

  const handleOpenEditMachine = (resource: GamingResource) => {
    setEditingMachine(resource);
    setManualMachineForm({
      name: resource.name,
      category: resource.category,
      ratePerHour: resource.ratePerHour,
      minPlayers: resource.playersCapacity.min,
      maxPlayers: resource.playersCapacity.max,
      machineIdentifier: resource.machineIdentifier || resource.id.toUpperCase(),
      specs: (resource.specs || []).join(', '),
      image: resource.image || '/assets/real/ps5_setup.png',
    });
    setShowMachineModal(true);
  };

  const handleSaveMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setActionLoadingId('saving-machine');

    try {
      const payload: Partial<GamingResource> = {
        name: machineForm.name.trim(),
        category: machineForm.category.trim().toLowerCase() as any,
        ratePerHour: Number(machineForm.ratePerHour) || 150,
        playersCapacity: {
          min: Math.max(1, Number(machineForm.minPlayers) || 1),
          max: Math.max(Number(machineForm.minPlayers) || 1, Number(machineForm.maxPlayers) || 4),
        },
        machineIdentifier: machineForm.machineIdentifier.trim() || undefined,
        specs: machineForm.specs.split(',').map(s => s.trim()).filter(Boolean),
        image: machineForm.image.trim() || '/assets/real/ps5_setup.png',
      };

      if (editingMachine) {
        await equipmentApi.updateEquipment(passcode, editingMachine.id, payload);
        setSuccessMsg(`Station "${payload.name}" updated successfully.`);
      } else {
        await equipmentApi.createEquipment(passcode, payload);
        setSuccessMsg(`New station "${payload.name}" created and added to live booking.`);
      }

      setShowMachineModal(false);
      await loadData();
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save machine.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ==========================================
  // HANDLERS: ADD/EDIT GAME
  // ==========================================
  const handleOpenAddGame = () => {
    setEditingGame(null);
    setGameForm({
      title: '',
      category: categoryFilter !== 'all' ? categoryFilter : 'ps5',
      genre: 'Sports',
      description: '',
      image: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=800&q=80',
      minPlayers: 1,
      maxPlayers: 2,
      isAvailable: true,
    });
    setShowGameModal(true);
  };

  const handleOpenEditGame = (game: GameItem) => {
    setEditingGame(game);
    setGameForm({
      title: game.title,
      category: game.category,
      genre: game.genre || 'Action',
      description: game.description,
      image: game.image,
      minPlayers: game.minPlayers || 1,
      maxPlayers: game.maxPlayers || 2,
      isAvailable: game.isAvailable,
    });
    setShowGameModal(true);
  };

  const handleSaveGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameForm.title.trim()) {
      setError('Game title is required.');
      return;
    }

    setError(null);
    setActionLoadingId('saving-game');

    try {
      const payload: Partial<GameItem> = {
        title: gameForm.title.trim(),
        category: gameForm.category.trim().toLowerCase(),
        genre: gameForm.genre.trim(),
        description: gameForm.description.trim(),
        image: gameForm.image.trim(),
        minPlayers: Number(gameForm.minPlayers) || 1,
        maxPlayers: Number(gameForm.maxPlayers) || 2,
        isAvailable: gameForm.isAvailable,
      };

      if (editingGame) {
        await equipmentApi.updateGame(passcode, editingGame.id, payload);
        setSuccessMsg(`Game "${payload.title}" updated.`);
      } else {
        await equipmentApi.createGame(passcode, payload);
        setSuccessMsg(`Game "${payload.title}" added to library.`);
      }

      setShowGameModal(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save game.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleToggleGameAvailability = async (game: GameItem) => {
    setActionLoadingId(game.id);
    try {
      await equipmentApi.updateGame(passcode, game.id, { isAvailable: !game.isAvailable });
      setSuccessMsg(`Game "${game.title}" marked as ${!game.isAvailable ? 'AVAILABLE' : 'DISABLED'}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update game availability.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ==========================================
  // HANDLERS: DELETE CONFIRMATION
  // ==========================================
  const handleOpenDelete = (type: 'equipment' | 'game', id: string, name: string, category?: string) => {
    setDeleteConfirmTarget({ type, id, name, category });
    setDeleteError(null);
  };

  const handleExecuteDelete = async () => {
    if (!deleteConfirmTarget) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      if (deleteConfirmTarget.type === 'equipment') {
        const res = await equipmentApi.deleteEquipment(passcode, deleteConfirmTarget.id);
        if (!res.success) {
          setDeleteError(res.error || 'Failed to delete equipment.');
          setIsDeleting(false);
          return;
        }
        setSuccessMsg(`Equipment "${deleteConfirmTarget.name}" deleted successfully.`);
      } else {
        await equipmentApi.deleteGame(passcode, deleteConfirmTarget.id);
        setSuccessMsg(`Game "${deleteConfirmTarget.name}" removed from library.`);
      }

      setDeleteConfirmTarget(null);
      await loadData();
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      setDeleteError(err?.message || 'Deletion failed.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Notifications / Alerts */}
      {error && (
        <div className="p-4 rounded-2xl bg-brand-pink/15 border border-brand-pink/50 text-white flex items-start gap-3 animate-fade-in shadow-md">
          <AlertTriangle className="w-5 h-5 text-brand-pink shrink-0 mt-0.5" />
          <div className="flex-1 text-sm">{error}</div>
          <button onClick={() => setError(null)} className="text-brand-subtle hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-between animate-fade-in shadow-md">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header Card */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-brand-surfaceElevated via-brand-surface to-[#0D0D12] border border-brand-border/70 shadow-2xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-[10px] uppercase font-mono tracking-[0.25em] text-brand-blue font-bold px-2.5 py-0.5 rounded-full bg-brand-blue/10 border border-brand-blue/30">
                Arena Infrastructure
              </span>
              <span className="text-xs text-brand-subtle">• MongoDB Live Sync</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight">
              Gaming Equipment & Games Manager
            </h2>
            <p className="text-xs sm:text-sm text-brand-subtle font-light mt-1">
              Manage physical machines, machine counts, maintenance flags, and game titles with live booking safety.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start md:self-center">
            <button
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="p-2.5 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white hover:border-brand-blue/40 transition-all flex items-center gap-1.5 text-xs font-mono"
              title="Refresh equipment and games"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-brand-blue' : ''}`} />
              <span className="hidden sm:inline">Sync Live</span>
            </button>

            {activeSubTab === 'machines' ? (
              <button
                onClick={() => handleOpenAddMachine()}
                className="py-2.5 px-4 rounded-xl bg-brand-blue hover:bg-blue-600 text-white font-semibold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-md active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add Equipment</span>
              </button>
            ) : (
              <button
                onClick={handleOpenAddGame}
                className="py-2.5 px-4 rounded-xl bg-brand-pink hover:bg-brand-pinkHover text-white font-semibold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-luxury-pink active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add Game</span>
              </button>
            )}
          </div>
        </div>

        {/* Global Live Station Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-brand-border/40">
          <div className="p-3.5 rounded-2xl bg-brand-surface/60 border border-brand-border/50">
            <div className="text-[10px] uppercase font-mono tracking-wider text-brand-subtle">Total Machines</div>
            <div className="text-2xl font-bold font-mono text-white mt-0.5">{totalMachinesCount}</div>
            <div className="text-[10px] text-brand-subtle mt-0.5">Across all categories</div>
          </div>

          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
            <div className="text-[10px] uppercase font-mono tracking-wider text-emerald-400">Available Now</div>
            <div className="text-2xl font-bold font-mono text-emerald-400 mt-0.5">{availableMachinesCount}</div>
            <div className="text-[10px] text-emerald-300/80 mt-0.5">Ready for booking</div>
          </div>

          <div className="p-3.5 rounded-2xl bg-brand-blue/10 border border-brand-blue/30">
            <div className="text-[10px] uppercase font-mono tracking-wider text-brand-blue">Active Sessions</div>
            <div className="text-2xl font-bold font-mono text-brand-blue mt-0.5">{bookedMachinesCount}</div>
            <div className="text-[10px] text-brand-blue/80 mt-0.5">Currently in play</div>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30">
            <div className="text-[10px] uppercase font-mono tracking-wider text-amber-400">Maintenance</div>
            <div className="text-2xl font-bold font-mono text-amber-400 mt-0.5">{maintenanceMachinesCount}</div>
            <div className="text-[10px] text-amber-300/80 mt-0.5">Locked from booking</div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs & Filtering Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-1">
        <div className="flex items-center gap-2 p-1 rounded-2xl bg-brand-surface/80 border border-brand-border/60 self-start">
          <button
            onClick={() => setActiveSubTab('machines')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all ${
              activeSubTab === 'machines'
                ? 'bg-brand-blue text-white shadow-md'
                : 'text-brand-subtle hover:text-white'
            }`}
          >
            <Gamepad2 className="w-4 h-4" />
            <span>Equipment & Machines ({totalMachinesCount})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('games')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all ${
              activeSubTab === 'games'
                ? 'bg-brand-pink text-white shadow-luxury-pink'
                : 'text-brand-subtle hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Games Library ({games.length})</span>
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="flex items-center gap-2 flex-1 sm:max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-brand-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeSubTab === 'machines' ? 'Search station or ID (e.g. PS5-01)...' : 'Search games (e.g. Tekken)...'}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-brand-surface border border-brand-border text-white text-xs placeholder:text-brand-subtle/60 focus:outline-none focus:border-brand-blue/60"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-subtle hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="py-2 px-3 rounded-xl bg-brand-surface border border-brand-border text-xs text-white focus:outline-none focus:border-brand-blue/60 uppercase font-mono"
          >
            <option value="all">All Arenas</option>
            {availableCategories.map(cat => (
              <option key={cat} value={cat}>{cat.toUpperCase()}</option>
            ))}
          </select>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: MACHINES & STATIONS */}
      {/* ========================================================================= */}
      {activeSubTab === 'machines' && (
        <div className="space-y-6">
          {/* Category Quantity Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {summary
              .filter(s => categoryFilter === 'all' || s.category === categoryFilter)
              .map(catSummary => {
                const isOperating = catSummary.availableMachines > 0;
                const representativeStation = resources.find(r => r.category === catSummary.category && r.active) || resources.find(r => r.category === catSummary.category);

                return (
                  <div
                    key={catSummary.category}
                    onClick={() => {
                      if (catSummary.totalMachines === 1 && representativeStation) {
                        handleOpenAvailabilityInspector(representativeStation);
                      } else {
                        setCategoryFilter(catSummary.category);
                      }
                    }}
                    className="p-5 rounded-2xl bg-brand-surface border border-brand-border/70 hover:border-brand-blue/60 transition-all flex flex-col justify-between space-y-4 shadow-lg group cursor-pointer hover:shadow-brand-blue/10 relative"
                    title="Click to view live availability & slot schedule"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-brand-blue px-2 py-0.5 rounded-full bg-brand-blue/10 border border-brand-blue/30">
                            {catSummary.category}
                          </span>
                          <h3 className="text-base font-bold text-white mt-1 group-hover:text-brand-blue transition-colors flex items-center gap-1.5">
                            <span>{catSummary.name}</span>
                            <Eye className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-brand-blue" />
                          </h3>
                        </div>
                        <span className="text-xs font-mono font-bold text-brand-gold bg-brand-surfaceElevated px-2 py-1 rounded-lg border border-brand-border">
                          ₹{catSummary.ratePerHour}/hr
                        </span>
                      </div>

                      {/* Quantity Breakdown Grid */}
                      <div className="grid grid-cols-4 gap-1.5 mt-4 text-center">
                        <div className="p-2 rounded-xl bg-brand-surfaceElevated border border-brand-border/40">
                          <span className="text-[9px] text-brand-subtle uppercase block font-mono">Total</span>
                          <span className="text-base font-bold font-mono text-white">{catSummary.totalMachines}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                          <span className="text-[9px] text-emerald-400 uppercase block font-mono">Ready</span>
                          <span className="text-base font-bold font-mono text-emerald-400">{catSummary.availableMachines}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-brand-blue/10 border border-brand-blue/30">
                          <span className="text-[9px] text-brand-blue uppercase block font-mono">Booked</span>
                          <span className="text-base font-bold font-mono text-brand-blue">{catSummary.bookedMachines}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30">
                          <span className="text-[9px] text-amber-400 uppercase block font-mono">Maint.</span>
                          <span className="text-base font-bold font-mono text-amber-400">{catSummary.maintenanceMachines}</span>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-[10px] text-brand-blue/80 font-mono">
                        <span className="flex items-center gap-1 group-hover:text-brand-blue transition-colors">
                          <Calendar className="w-3 h-3" />
                          View live 30m slots & schedule →
                        </span>
                      </div>
                    </div>

                    {/* Machine Quantity Control Bar */}
                    <div className="flex items-center justify-between pt-3 border-t border-brand-border/50" onClick={(e) => e.stopPropagation()}>
                      <div className="text-[11px] text-brand-subtle flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        <span>{catSummary.minPlayers}-{catSummary.maxPlayers} players</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* Decrease quantity button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAdjustQuantity(catSummary.category, -1);
                          }}
                          disabled={actionLoadingId === `qty-${catSummary.category}--1` || catSummary.totalMachines <= 1}
                          className="w-8 h-8 rounded-lg bg-brand-surfaceElevated border border-brand-border/70 hover:border-brand-pink/60 text-brand-subtle hover:text-brand-pink flex items-center justify-center font-bold text-sm disabled:opacity-30 disabled:pointer-events-none active:scale-95 transition-all"
                          title="Decrease available machines (safe check)"
                        >
                          -
                        </button>

                        <span className="font-mono text-xs font-bold text-white px-2">
                          {catSummary.totalMachines} Units
                        </span>

                        {/* Increase quantity button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAdjustQuantity(catSummary.category, 1);
                          }}
                          disabled={actionLoadingId === `qty-${catSummary.category}-1`}
                          className="w-8 h-8 rounded-lg bg-brand-blue/20 border border-brand-blue/50 hover:bg-brand-blue text-brand-blue hover:text-white flex items-center justify-center font-bold text-sm active:scale-95 transition-all"
                          title="Add new machine unit"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Individual Machines Detailed List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm uppercase font-mono tracking-wider text-brand-subtle font-semibold">
                Individual Station Units ({filteredResources.length})
              </h3>
              <span className="text-xs text-brand-subtle/80">
                Click wrench to toggle maintenance • Click edit to rename or adjust price
              </span>
            </div>

            <div className="bg-brand-surface rounded-2xl border border-brand-border/80 overflow-hidden divide-y divide-brand-border/40 shadow-xl">
              {filteredResources.length === 0 ? (
                <div className="p-8 text-center text-brand-subtle text-xs">
                  No machine stations match the current filter or search query.
                </div>
              ) : (
                filteredResources.map((res) => {
                  const isMaintenance = res.isMaintenance;
                  const isBusy = actionLoadingId === res.id;

                  return (
                    <div
                      key={res.id}
                      onClick={() => handleOpenAvailabilityInspector(res)}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-brand-surfaceElevated/60 transition-colors cursor-pointer group"
                      title="Click to view live availability, 30-min slot grid, and day's bookings"
                    >
                      <div className="flex items-center gap-3.5">
                        {/* Machine Identifier Badge */}
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-mono font-bold text-xs shrink-0 border ${
                          isMaintenance
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                            : 'bg-brand-surfaceElevated border-brand-blue/40 text-brand-blue group-hover:border-brand-blue'
                        }`}>
                          {res.machineIdentifier || res.id.slice(0, 6).toUpperCase()}
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-white group-hover:text-brand-blue transition-colors flex items-center gap-1.5">
                              {res.name}
                            </span>
                            <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-brand-surfaceElevated border border-brand-border text-brand-subtle">
                              {res.category}
                            </span>
                            <span className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded-full border ${
                              (res.floorLocation === '1st Floor' || res.category === 'pool')
                                ? 'bg-brand-orange/15 border-brand-orange/40 text-brand-orange font-bold'
                                : 'bg-brand-blue/15 border-brand-blue/40 text-brand-blue font-bold'
                            }`}>
                              {res.floorLocation || (res.category === 'pool' ? '1st Floor' : 'Basement')}
                            </span>
                            {isMaintenance && (
                              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse">
                                Under Maintenance
                              </span>
                            )}
                          </div>
                          
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brand-subtle mt-0.5">
                            <span>₹{res.ratePerHour}/hr</span>
                            <span>•</span>
                            <span>{res.playersCapacity.min}-{res.playersCapacity.max} Players</span>
                            <span>•</span>
                            <span>ID: <code className="text-white/80 font-mono text-[11px]">{res.id}</code></span>
                            {res.maintenanceReason && isMaintenance && (
                              <>
                                <span>•</span>
                                <span className="text-amber-300 font-italic-accent">Reason: {res.maintenanceReason}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Action buttons for station */}
                      <div className="flex items-center gap-2 self-end sm:self-center" onClick={(e) => e.stopPropagation()}>
                        {/* Slots & Schedule Inspector */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenAvailabilityInspector(res);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-brand-blue/15 border border-brand-blue/40 text-brand-blue hover:bg-brand-blue hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm"
                          title="View live 30-min slot grid and bookings for this station"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Slots & Schedule</span>
                        </button>

                        {/* Maintenance Toggle */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenMaintenance(res);
                          }}
                          disabled={isBusy}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all ${
                            isMaintenance
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/25'
                              : 'bg-amber-500/15 border-amber-500/50 text-amber-400 hover:bg-amber-500/25'
                          }`}
                          title={isMaintenance ? 'Clear maintenance & reactivate station' : 'Mark machine under maintenance'}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>{isMaintenance ? 'Reactivate' : 'Maintenance'}</span>
                        </button>

                        {/* Edit Machine */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEditMachine(res);
                          }}
                          className="p-2 rounded-xl bg-brand-surfaceElevated border border-brand-border hover:border-brand-blue/60 text-brand-subtle hover:text-white transition-all"
                          title="Edit station details"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        {/* Delete Machine */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenDelete('equipment', res.id, res.name, res.category);
                          }}
                          className="p-2 rounded-xl bg-brand-surfaceElevated border border-brand-border hover:border-brand-pink/60 text-brand-subtle hover:text-brand-pink transition-all"
                          title="Delete machine station (safe check)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: GAME LIBRARY */}
      {/* ========================================================================= */}
      {activeSubTab === 'games' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm uppercase font-mono tracking-wider text-brand-subtle font-semibold">
              Installed Games & Titles ({filteredGames.length})
            </h3>
            <span className="text-xs text-brand-subtle/80">
              Control game visibility, player capacities, and genre tags for players
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredGames.length === 0 ? (
              <div className="col-span-full p-12 text-center text-brand-subtle text-xs bg-brand-surface rounded-2xl border border-brand-border/60">
                No games found matching your filter. Click "+ Add Game" to add one!
              </div>
            ) : (
              filteredGames.map((game) => (
                <div
                  key={game.id}
                  className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition-all shadow-md group ${
                    game.isAvailable
                      ? 'bg-brand-surface border-brand-border/70 hover:border-brand-pink/50'
                      : 'bg-brand-surface/40 border-brand-border/40 opacity-70'
                  }`}
                >
                  <div className="relative aspect-[16/9] bg-brand-dark overflow-hidden">
                    <img
                      src={game.image}
                      alt={game.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 brightness-90"
                    />
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-brand-dark/90 backdrop-blur-md border border-brand-border text-[9px] font-mono font-bold uppercase text-white">
                        {game.category}
                      </span>
                      {game.genre && (
                        <span className="px-2 py-0.5 rounded-full bg-brand-pink/80 backdrop-blur-md text-[9px] font-mono font-bold uppercase text-white">
                          {game.genre}
                        </span>
                      )}
                    </div>

                    <div className="absolute top-2.5 right-2.5">
                      <button
                        onClick={() => handleToggleGameAvailability(game)}
                        className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase border transition-all ${
                          game.isAvailable
                            ? 'bg-emerald-500/90 text-white border-emerald-400'
                            : 'bg-amber-500/90 text-white border-amber-400'
                        }`}
                        title="Click to toggle availability"
                      >
                        {game.isAvailable ? 'Available' : 'Disabled'}
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <h4 className="font-bold text-sm text-white group-hover:text-brand-pink transition-colors">
                        {game.title}
                      </h4>
                      <p className="text-[11px] text-brand-subtle font-light line-clamp-2 mt-1">
                        {game.description || 'No description provided.'}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-brand-border/40 flex items-center justify-between text-xs text-brand-subtle">
                      <span className="flex items-center gap-1 font-mono text-[11px]">
                        <Users className="w-3.5 h-3.5 text-brand-pink" />
                        {game.minPlayers || 1}-{game.maxPlayers || 2}P
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpenEditGame(game)}
                          className="p-1.5 rounded-lg bg-brand-surfaceElevated border border-brand-border hover:border-brand-pink/60 text-brand-subtle hover:text-white"
                          title="Edit game"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenDelete('game', game.id, game.title, game.category)}
                          className="p-1.5 rounded-lg bg-brand-surfaceElevated border border-brand-border hover:border-brand-pink/60 text-brand-subtle hover:text-brand-pink"
                          title="Delete game"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT MACHINE STATION */}
      {/* ========================================================================= */}
      {showMachineModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-3xl bg-[#0D0D12] border border-brand-border/80 shadow-2xl overflow-hidden p-5 sm:p-6 space-y-5 animate-scale-up max-h-[92vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-brand-border/40">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-5 h-5 text-brand-blue" />
                <h3 className="font-serif text-lg font-bold text-white">
                  {editingMachine ? `Edit Station: ${editingMachine.name}` : 'Add New Machine Station'}
                </h3>
              </div>
              <button
                onClick={() => setShowMachineModal(false)}
                className="p-1.5 rounded-full hover:bg-brand-surface text-brand-subtle hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMachine} className="space-y-4 text-xs">
              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Station Name</label>
                <input
                  type="text"
                  required
                  value={machineForm.name}
                  onChange={(e) => setManualMachineForm({ ...machineForm, name: e.target.value })}
                  placeholder="e.g. PS5 Pro Station 4 (4K 120Hz)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Category Code</label>
                  <input
                    type="text"
                    required
                    value={machineForm.category}
                    onChange={(e) => setManualMachineForm({ ...machineForm, category: e.target.value.toLowerCase() })}
                    placeholder="ps5, pool, racing, xbox, pc..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue uppercase font-mono"
                  />
                </div>

                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Machine Tag / ID</label>
                  <input
                    type="text"
                    value={machineForm.machineIdentifier}
                    onChange={(e) => setManualMachineForm({ ...machineForm, machineIdentifier: e.target.value.toUpperCase() })}
                    placeholder="PS5-04, RIG-02, etc."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue uppercase font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Rate (₹/hr)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={machineForm.ratePerHour}
                    onChange={(e) => setManualMachineForm({ ...machineForm, ratePerHour: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue font-mono"
                  />
                </div>

                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Min Players</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={machineForm.minPlayers}
                    onChange={(e) => setManualMachineForm({ ...machineForm, minPlayers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue font-mono"
                  />
                </div>

                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Max Players</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={machineForm.maxPlayers}
                    onChange={(e) => setManualMachineForm({ ...machineForm, maxPlayers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Specs / Highlights (comma-separated)</label>
                <input
                  type="text"
                  value={machineForm.specs}
                  onChange={(e) => setManualMachineForm({ ...machineForm, specs: e.target.value })}
                  placeholder="e.g. 55-inch 4K 120Hz, 2 DualSense Controllers, EA FC 25"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue"
                />
              </div>

              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Display Image (Cloudinary or Path)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={machineForm.image}
                    onChange={(e) => setManualMachineForm({ ...machineForm, image: e.target.value })}
                    placeholder="/assets/real/ps5_setup.png"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-blue font-mono"
                  />
                  <label className="px-3 py-2.5 rounded-xl bg-brand-blue/20 hover:bg-brand-blue/30 text-brand-blue border border-brand-blue/40 text-xs font-mono flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{machineUploading ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={machineUploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleMachineImageUpload(file);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-brand-border/40">
                <button
                  type="button"
                  onClick={() => setShowMachineModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId === 'saving-machine'}
                  className="px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-blue-600 text-white font-semibold uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>{editingMachine ? 'Save Changes' : 'Create Station'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT GAME */}
      {/* ========================================================================= */}
      {showGameModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-3xl bg-[#0D0D12] border border-brand-border/80 shadow-2xl overflow-hidden p-5 sm:p-6 space-y-5 animate-scale-up max-h-[92vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-brand-border/40">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-brand-pink" />
                <h3 className="font-serif text-lg font-bold text-white">
                  {editingGame ? `Edit Game: ${editingGame.title}` : 'Add New Game to Library'}
                </h3>
              </div>
              <button
                onClick={() => setShowGameModal(false)}
                className="p-1.5 rounded-full hover:bg-brand-surface text-brand-subtle hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGame} className="space-y-4 text-xs">
              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Game Title</label>
                <input
                  type="text"
                  required
                  value={gameForm.title}
                  onChange={(e) => setGameForm({ ...gameForm, title: e.target.value })}
                  placeholder="e.g. EA Sports FC 25, Tekken 8, GTA V"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Arena Category</label>
                  <input
                    type="text"
                    required
                    value={gameForm.category}
                    onChange={(e) => setGameForm({ ...gameForm, category: e.target.value.toLowerCase() })}
                    placeholder="ps5, racing, pool, foosball, boardgames, pc, xbox"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink uppercase font-mono"
                  />
                </div>

                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Genre</label>
                  <input
                    type="text"
                    value={gameForm.genre}
                    onChange={(e) => setGameForm({ ...gameForm, genre: e.target.value })}
                    placeholder="Sports, Fighting, Racing, Co-op..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Min Players</label>
                  <input
                    type="number"
                    min="1"
                    value={gameForm.minPlayers}
                    onChange={(e) => setGameForm({ ...gameForm, minPlayers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink font-mono"
                  />
                </div>

                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Max Players</label>
                  <input
                    type="number"
                    min="1"
                    value={gameForm.maxPlayers}
                    onChange={(e) => setGameForm({ ...gameForm, maxPlayers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Description</label>
                <textarea
                  rows={2}
                  value={gameForm.description}
                  onChange={(e) => setGameForm({ ...gameForm, description: e.target.value })}
                  placeholder="Short exciting summary for players and guests..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink"
                />
              </div>

              <div>
                <label className="block text-brand-subtle font-mono uppercase mb-1">Artwork / Cover (Cloudinary or URL)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={gameForm.image}
                    onChange={(e) => setGameForm({ ...gameForm, image: e.target.value })}
                    placeholder="https://..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-brand-pink font-mono"
                  />
                  <label className="px-3 py-2.5 rounded-xl bg-brand-pink/20 hover:bg-brand-pink/30 text-brand-pink border border-brand-pink/40 text-xs font-mono flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{gameUploading ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={gameUploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleGameImageUpload(file);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="gameAvailable"
                  checked={gameForm.isAvailable}
                  onChange={(e) => setGameForm({ ...gameForm, isAvailable: e.target.checked })}
                  className="rounded border-brand-border text-brand-pink focus:ring-brand-pink"
                />
                <label htmlFor="gameAvailable" className="text-white text-xs cursor-pointer">
                  Mark as Available in library
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-brand-border/40">
                <button
                  type="button"
                  onClick={() => setShowGameModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId === 'saving-game'}
                  className="px-5 py-2.5 rounded-xl bg-brand-pink hover:bg-brand-pinkHover text-white font-semibold uppercase tracking-wider flex items-center gap-1.5 shadow-luxury-pink"
                >
                  <Save className="w-4 h-4" />
                  <span>{editingGame ? 'Save Game' : 'Add to Library'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: TOGGLE MAINTENANCE REASON */}
      {/* ========================================================================= */}
      {maintenanceTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-[#0D0D12] border border-amber-500/40 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto my-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-white text-base">
                  {maintenanceTarget.isMaintenance ? 'Reactivate Station?' : 'Place Station in Maintenance?'}
                </h4>
                <p className="text-xs text-brand-subtle">{maintenanceTarget.name}</p>
              </div>
            </div>

            {!maintenanceTarget.isMaintenance ? (
              <div className="space-y-3 text-xs">
                <p className="text-brand-subtle">
                  While under maintenance, customers will not be able to book this station online.
                </p>
                <div>
                  <label className="block text-brand-subtle font-mono uppercase mb-1">Reason / Note (optional)</label>
                  <input
                    type="text"
                    value={maintenanceReasonInput}
                    onChange={(e) => setMaintenanceReasonInput(e.target.value)}
                    placeholder="e.g. Controller servicing, display calibration"
                    className="w-full px-3.5 py-2 rounded-xl bg-brand-surface border border-brand-border text-white text-xs focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-brand-subtle">
                This station will immediately become available again for online bookings.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-brand-border/40">
              <button
                onClick={() => setMaintenanceTarget(null)}
                className="px-4 py-2 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmMaintenance}
                className={`px-5 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider ${
                  maintenanceTarget.isMaintenance
                    ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                    : 'bg-amber-500 text-black hover:bg-amber-400'
                }`}
              >
                {maintenanceTarget.isMaintenance ? 'Reactivate Now' : 'Lock for Maintenance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DELETE CONFIRMATION & ACTIVE BOOKING WARNING */}
      {/* ========================================================================= */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-[#0D0D12] border border-brand-pink/50 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto my-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-pink/20 text-brand-pink flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-white text-base">
                  Delete {deleteConfirmTarget.type === 'equipment' ? 'Equipment' : 'Game'}?
                </h4>
                <p className="text-xs text-brand-subtle">{deleteConfirmTarget.name}</p>
              </div>
            </div>

            {deleteError ? (
              <div className="p-3.5 rounded-xl bg-brand-pink/20 border border-brand-pink/60 text-white text-xs leading-relaxed">
                <span className="font-bold block mb-1">Cannot Delete Station:</span>
                {deleteError}
              </div>
            ) : (
              <p className="text-xs text-brand-subtle leading-relaxed">
                {deleteConfirmTarget.type === 'equipment'
                  ? 'Are you sure you want to delete this machine? The system will verify there are zero active or upcoming customer bookings before removing.'
                  : 'Are you sure you want to remove this title from the GioCasa games library?'}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-brand-border/40">
              <button
                onClick={() => setDeleteConfirmTarget(null)}
                className="px-4 py-2 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white text-xs"
              >
                {deleteError ? 'Close' : 'Cancel'}
              </button>
              {!deleteError && (
                <button
                  onClick={handleExecuteDelete}
                  disabled={isDeleting}
                  className="px-5 py-2 rounded-xl bg-brand-pink hover:bg-brand-pinkHover text-white text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 shadow-luxury-pink"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeleting ? 'Verifying...' : 'Confirm Delete'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DRAWER / MODAL: COMPLETE EQUIPMENT AVAILABILITY & SCHEDULE INSPECTOR */}
      {/* ========================================================================= */}
      {selectedStationForAvailability && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end animate-fade-in"
          onClick={() => setSelectedStationForAvailability(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#0D0D12] border-l border-brand-border/80 shadow-2xl h-full flex flex-col overflow-hidden animate-slide-in-right"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="p-5 sm:p-6 bg-gradient-to-b from-brand-surfaceElevated to-brand-surface border-b border-brand-border/70 space-y-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-brand-blue/20 text-brand-blue border border-brand-blue/40">
                      {selectedStationForAvailability.machineIdentifier || selectedStationForAvailability.id.toUpperCase()}
                    </span>
                    <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-brand-surface border border-brand-border text-brand-subtle">
                      {selectedStationForAvailability.category}
                    </span>
                    <span className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded-full border ${
                      (selectedStationForAvailability.floorLocation === '1st Floor' || selectedStationForAvailability.category === 'pool')
                        ? 'bg-brand-orange/15 border-brand-orange/40 text-brand-orange font-bold'
                        : 'bg-brand-blue/15 border-brand-blue/40 text-brand-blue font-bold'
                    }`}>
                      {selectedStationForAvailability.floorLocation || (selectedStationForAvailability.category === 'pool' ? '1st Floor' : 'Basement')}
                    </span>
                    {selectedStationForAvailability.isMaintenance ? (
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse">
                        Maintenance
                      </span>
                    ) : (
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                        Active & Bookable
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg sm:text-xl font-serif font-bold text-white tracking-tight">
                    {selectedStationForAvailability.name}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenManualBooking}
                    className="px-3.5 py-1.5 rounded-xl bg-brand-gold/15 border border-brand-gold/50 text-brand-gold hover:bg-brand-gold hover:text-brand-dark font-mono text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title={`Create manual booking for ${selectedStationForAvailability.name}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Manual Book</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => loadStationAvailability(selectedStationForAvailability.id, inspectorDate)}
                    disabled={inspectorLoading}
                    className="p-2 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white hover:border-brand-blue/50 transition-all cursor-pointer"
                    title="Refresh schedule & bookings without closing"
                  >
                    <RefreshCw className={`w-4 h-4 ${inspectorLoading ? 'animate-spin text-brand-blue' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseAvailabilityInspector}
                    className="p-2 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-white transition-all cursor-pointer"
                    title="Close schedule inspector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Station Info Row */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brand-subtle pt-1 font-mono">
                <span>Rate: <strong className="text-brand-gold">₹{selectedStationForAvailability.ratePerHour}/hr</strong></span>
                <span>•</span>
                <span>Capacity: <strong className="text-white">{selectedStationForAvailability.playersCapacity.min}-{selectedStationForAvailability.playersCapacity.max} Players</strong></span>
                <span>•</span>
                <span>Resource ID: <code className="text-white/80">{selectedStationForAvailability.id}</code></span>
                <span>•</span>
                <span>Total Units: <strong className="text-white">{summary.find(s => s.category === selectedStationForAvailability.category)?.totalMachines || 1}</strong></span>
              </div>

              {/* Fast Unit Switcher */}
              <div className="flex items-center gap-2 pt-1 overflow-x-auto pb-1 text-xs scrollbar-none">
                <span className="text-[10px] font-mono uppercase text-brand-subtle shrink-0">Switch Unit:</span>
                {resources.filter(r => r.active).map(r => (
                  <button
                    key={r.id}
                    onClick={() => handleOpenAvailabilityInspector(r)}
                    className={`px-2.5 py-1 rounded-lg font-mono text-[11px] whitespace-nowrap border transition-all cursor-pointer ${
                      r.id === selectedStationForAvailability.id
                        ? 'bg-brand-blue text-white border-brand-blue shadow-sm font-bold'
                        : 'bg-brand-surface border-brand-border text-brand-subtle hover:text-white'
                    }`}
                  >
                    {r.machineIdentifier || r.id}
                  </button>
                ))}
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Date Selection Bar & Remaining Free Slots */}
              <div className="p-4 rounded-2xl bg-brand-surface border border-brand-border/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <label className="text-[10px] font-mono uppercase tracking-wider text-brand-subtle block mb-1">
                      Availability Date (Asia/Kolkata)
                    </label>
                    <input
                      type="date"
                      value={inspectorDate}
                      onChange={(e) => handleInspectorDateChange(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-brand-surfaceElevated border border-brand-border text-white text-xs font-mono focus:outline-none focus:border-brand-blue"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 self-start sm:self-end">
                    <button
                      type="button"
                      onClick={() => handleInspectorDateChange(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))}
                      className="px-2.5 py-1.5 rounded-xl bg-brand-surfaceElevated border border-brand-border hover:border-brand-blue/50 text-[11px] font-mono text-brand-subtle hover:text-white transition-all cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        handleInspectorDateChange(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-brand-surfaceElevated border border-brand-border hover:border-brand-blue/50 text-[11px] font-mono text-brand-subtle hover:text-white transition-all cursor-pointer"
                    >
                      Tomorrow
                    </button>
                  </div>
                </div>

                {/* Slot Summary Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-brand-border/40 text-center font-mono">
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                    <span className="text-[9px] text-emerald-400 uppercase block">Remaining Free</span>
                    <span className="text-base font-bold text-emerald-400">
                      {inspectorSlots.filter(s => s.status === 'available').length}
                    </span>
                  </div>

                  <div className="p-2 rounded-xl bg-brand-blue/10 border border-brand-blue/30">
                    <span className="text-[9px] text-brand-blue uppercase block">Booked Slots</span>
                    <span className="text-base font-bold text-brand-blue">
                      {inspectorSlots.filter(s => s.status === 'booked').length}
                    </span>
                  </div>

                  <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/30">
                    <span className="text-[9px] text-purple-400 uppercase block">In Play Now</span>
                    <span className="text-base font-bold text-purple-400">
                      {inspectorSlots.filter(s => s.status === 'playing').length}
                    </span>
                  </div>

                  <div className="p-2 rounded-xl bg-brand-surfaceElevated border border-brand-border/50">
                    <span className="text-[9px] text-brand-subtle uppercase block">Operating Hours</span>
                    <span className="text-xs font-bold text-white mt-0.5 block">
                      {formatTime12(inspectorOperatingHours.open)} - {formatTime12(inspectorOperatingHours.close)}
                    </span>
                  </div>
                </div>
              </div>

              {/* SECTION: 30-MINUTE AVAILABILITY SLOT GRID */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-brand-subtle flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-brand-blue" />
                    <span>30-Minute Availability Slot Grid ({inspectorSlots.length} intervals)</span>
                  </h4>
                  {inspectorLoading && (
                    <span className="text-[10px] font-mono text-brand-blue animate-pulse">Syncing...</span>
                  )}
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-brand-subtle">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                    Available
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-brand-blue inline-block"></span>
                    Booked
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block animate-pulse"></span>
                    Currently Playing
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-stone-600 inline-block"></span>
                    Unavailable / Passed / Maint.
                  </span>
                </div>

                {inspectorSlots.length === 0 ? (
                  <div className="p-6 text-center text-xs text-brand-subtle bg-brand-surface/40 rounded-2xl border border-brand-border/40">
                    {inspectorDate < new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
                      ? 'Slot availability is not generated for past dates. View recorded bookings below.'
                      : 'No slot schedule found for this date.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-56 overflow-y-auto p-1 border border-brand-border/40 rounded-2xl bg-brand-surface/30">
                    {inspectorSlots.map((slot, idx) => {
                      let statusStyle = 'bg-stone-800/40 border-stone-700/50 text-stone-400';
                      let statusLabel = 'Unavailable';
                      let icon = null;
                      const isSlotAvailable = slot.status === 'available';

                      if (isSlotAvailable) {
                        statusStyle = 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-400 cursor-pointer hover:scale-[1.02] shadow-sm hover:shadow-emerald-950/40 ring-0 hover:ring-1 hover:ring-emerald-400/50 group';
                        statusLabel = 'Available';
                        icon = <Check className="w-3 h-3 text-emerald-400" />;
                      } else if (slot.status === 'playing') {
                        statusStyle = 'bg-purple-500/20 border-purple-500/50 text-purple-200 animate-pulse font-bold';
                        statusLabel = 'In Play';
                        icon = <Play className="w-3 h-3 text-purple-300 fill-current" />;
                      } else if (slot.status === 'booked') {
                        statusStyle = 'bg-brand-blue/15 border-brand-blue/40 text-brand-blue';
                        statusLabel = 'Booked';
                        icon = <Clock className="w-3 h-3 text-brand-blue" />;
                      } else if (selectedStationForAvailability.isMaintenance) {
                        statusStyle = 'bg-amber-500/10 border-amber-500/30 text-amber-300';
                        statusLabel = 'Maintenance';
                        icon = <Wrench className="w-3 h-3 text-amber-400" />;
                      }

                      return (
                        <div
                          key={`${slot.startTime}-${idx}`}
                          onClick={() => {
                            if (isSlotAvailable) {
                              handleOpenManualBookingForSlot(slot.startTime, slot.endTime);
                            }
                          }}
                          className={`p-2.5 rounded-xl border text-xs flex flex-col justify-between transition-all ${statusStyle}`}
                          title={isSlotAvailable ? `Click to quickly book ${slot.startTime} slot on this equipment` : (slot.reason || statusLabel)}
                        >
                          <div className="flex items-center justify-between font-mono font-bold text-[11px]">
                            <span>{slot.startTime}</span>
                            <span className="text-[10px] opacity-75">→ {slot.endTime}</span>
                          </div>
                          {isSlotAvailable ? (
                            <div className="flex items-center justify-between mt-1.5 text-[10px] font-mono font-semibold">
                              <span className="flex items-center gap-1 text-emerald-300">
                                {icon}
                                <span>Free</span>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-200 font-bold group-hover:bg-emerald-400 group-hover:text-black transition-all">
                                + Book
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 mt-1.5 text-[10px] uppercase font-mono font-semibold">
                              {icon}
                              <span className="truncate">{statusLabel}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION: ALL UPCOMING & DAY'S BOOKINGS FOR THIS SPECIFIC EQUIPMENT */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-brand-subtle flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-brand-pink" />
                    <span>Bookings for this Station on {inspectorDate} ({inspectorBookings.length})</span>
                  </h4>
                  <span className="text-[10px] font-mono text-brand-subtle">Real-time MongoDB Data</span>
                </div>

                {inspectorBookings.length === 0 ? (
                  <div className="p-6 text-center text-xs text-brand-subtle bg-brand-surface/40 rounded-2xl border border-brand-border/40">
                    No bookings scheduled for this station on {inspectorDate}. All slots are completely free.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {inspectorBookings.map((b) => {
                      const dateStyle = getBookingDateStyle(b.date);
                      const isPlaying = b.status === 'active';
                      const isCompleted = b.status === 'completed';
                      const isConfirmed = b.status === 'confirmed';
                      const isCancelled = b.status === 'cancelled';

                      return (
                        <div
                          key={b.id}
                          className={`p-4 rounded-2xl border transition-all ${
                            isPlaying
                              ? 'bg-purple-950/20 border-purple-500/50 shadow-md ring-1 ring-purple-500/30'
                              : isCompleted
                              ? 'bg-brand-surface/40 border-brand-border/50 opacity-90'
                              : isCancelled
                              ? 'bg-stone-900/40 border-stone-800 text-stone-500'
                              : `${dateStyle.cardBorderClass} ${dateStyle.cardBgClass}`
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-brand-border/40">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-white text-sm">{b.customerName}</span>
                                <span
                                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border font-bold flex items-center gap-1 ${dateStyle.badgeClass}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${dateStyle.dotColorClass}`} />
                                  <span>{dateStyle.label}</span>
                                </span>
                                <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border font-bold ${
                                  isPlaying
                                    ? 'bg-purple-500/20 border-purple-500/50 text-purple-300 animate-pulse'
                                    : isCompleted
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                    : isCancelled
                                    ? 'bg-red-500/15 border-red-500/40 text-red-400'
                                    : 'bg-brand-blue/15 border-brand-blue/40 text-brand-blue'
                                }`}>
                                  {isPlaying ? '● Playing Now' : b.status}
                                </span>
                                <span className="text-[10px] font-mono text-brand-subtle bg-brand-surfaceElevated px-1.5 py-0.5 rounded border border-brand-border">
                                  #{b.id}
                                </span>
                              </div>

                              {/* Customer contact for staff reference */}
                              <div className="flex items-center gap-3 text-xs text-brand-subtle mt-1 font-mono flex-wrap">
                                <a
                                  href={`tel:${b.phone}`}
                                  className="flex items-center gap-1 hover:text-white transition-colors"
                                  title="Staff reference: Click to call"
                                >
                                  <Phone className="w-3 h-3 text-brand-pink" />
                                  <span>{b.phone}</span>
                                </a>
                                {b.email && (
                                  <span className="text-brand-subtle/70">
                                    • {b.email}
                                  </span>
                                )}
                                {b.guestCode && (
                                  <span className="text-brand-gold font-bold">
                                    • Code: {b.guestCode}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-left sm:text-right">
                              <div className="font-bold font-mono text-white text-sm">
                                ₹{b.totalAmount || (b as any).totalPrice || 0}
                              </div>
                              {b.discountAmount && b.discountAmount > 0 && (
                                <div className="text-[10px] font-mono text-emerald-400 font-semibold">
                                  -₹{b.discountAmount} ({b.discountType === 'percentage' ? `${b.discountValue}%` : `₹${b.discountValue}`})
                                  {b.discountReason ? ` • ${b.discountReason}` : ''}
                                </div>
                              )}
                              <span className={`text-[9px] uppercase font-mono font-bold px-1.5 py-0.5 rounded ${
                                b.paymentStatus === 'paid'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              }`}>
                                {b.paymentStatus}
                              </span>
                            </div>
                          </div>

                          <div className="pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 text-brand-cream font-mono">
                                <Clock className="w-3.5 h-3.5 text-brand-gold" />
                                <span className="font-bold">{formatTime12(b.startTime)} – {formatTime12(b.endTime)}</span>
                                <span className="text-brand-subtle">({b.durationMinutes} mins • {b.numberOfPeople} Players)</span>
                              </div>

                              {/* Actual session timestamps */}
                              {(b.actualStartTime || b.sessionStartedAt) && (
                                <div className="text-[11px] font-mono text-emerald-300 flex items-center gap-1">
                                  <span>Started: {b.actualStartTime || formatTimestampTime(b.sessionStartedAt)}</span>
                                  {(b.actualEndTime || b.sessionEndedAt) && (
                                    <span>• Ended: {b.actualEndTime || formatTimestampTime(b.sessionEndedAt)} ({b.actualPlayDurationMinutes || b.durationMinutes}m)</span>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Start Play / End Play actions */}
                            <div className="flex items-center gap-2 self-start sm:self-center">
                              {(isConfirmed || b.status === 'pending') && (
                                <button
                                  type="button"
                                  disabled={inspectorActionLoading}
                                  onClick={() => handleInspectorStartPlay(b.id)}
                                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
                                  title="Mark play session started in MongoDB"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  <span>Start Play</span>
                                </button>
                              )}

                              {isPlaying && (
                                <button
                                  type="button"
                                  disabled={inspectorActionLoading}
                                  onClick={() => handleInspectorEndPlay(b.id)}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
                                  title="Complete play session and calculate duration"
                                >
                                  <Square className="w-3.5 h-3.5 fill-current" />
                                  <span>End Play</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Staff Security Notice */}
              <div className="p-3.5 rounded-xl bg-brand-surfaceElevated border border-brand-border/40 text-[11px] text-brand-subtle font-mono flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-blue shrink-0" />
                <span>
                  Staff Reference: Customer contact details are restricted to authorized GioCasa personnel for booking verification and active session tracking.
                </span>
              </div>
            </div>

            {/* Drawer Bottom Action Bar */}
            <div className="p-4 px-6 border-t border-brand-border/70 bg-brand-surfaceElevated flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center gap-2 text-brand-subtle font-mono text-[11px]">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-gold" />
                <span>
                  Inspection Target: <code className="text-white font-bold">{selectedStationForAvailability.name}</code>
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleOpenManualBooking}
                  className="px-4 py-2 rounded-xl bg-brand-gold/15 border border-brand-gold/50 text-brand-gold hover:bg-brand-gold hover:text-brand-dark font-mono text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Manual Book This Station</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseAvailabilityInspector}
                  className="px-4 py-2 rounded-xl bg-brand-surface border border-brand-border text-brand-subtle hover:text-brand-cream font-mono text-xs transition-all cursor-pointer"
                >
                  Close Inspector
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL BOOKING MODAL (SCOPED TO INSPECTED EQUIPMENT) */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-brand-surface border border-brand-border rounded-3xl p-5 sm:p-8 max-w-lg w-full space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-brand-border">
              <div>
                <h3 className="font-serif text-xl font-bold text-brand-cream">
                  Manual Booking
                </h3>
                <p className="text-xs font-mono text-brand-gold mt-0.5">
                  Scoped to: {returnToInspectorStation?.station.name || resources.find(r => r.id === manualForm.resourceId)?.name || 'Equipment Station'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCancelManualBooking}
                className="text-brand-subtle hover:text-brand-cream p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {manualError && (
              <div className="p-3 rounded-xl bg-red-950 border border-red-700 text-xs text-red-200">
                {manualError}
              </div>
            )}

            <form onSubmit={handleSubmitManualBooking} className="space-y-3.5 text-xs">
              <div>
                <label className="text-brand-subtle block mb-1">Customer Full Name *</label>
                <input
                  type="text"
                  required
                  value={manualForm.customerName}
                  onChange={(e) => setManualForm({ ...manualForm, customerName: e.target.value })}
                  placeholder="e.g. John Doe"
                  className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3.5 py-2.5 text-brand-cream"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={manualForm.phone}
                    onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                    placeholder="10-digit mobile"
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3.5 py-2.5 text-brand-cream font-mono"
                  />
                </div>
                <div>
                  <label className="text-brand-subtle block mb-1">Resource Station *</label>
                  <select
                    value={manualForm.resourceId}
                    onChange={(e) => setManualForm({ ...manualForm, resourceId: e.target.value })}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3.5 py-2.5 text-brand-cream font-medium"
                  >
                    {resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.category.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Timing Selectors: Start Time, End Time & Live Calculation */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Booking Date *</label>
                  <input
                    type="date"
                    required
                    value={manualForm.date}
                    onChange={(e) => setManualForm({ ...manualForm, date: e.target.value })}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream font-mono"
                  />
                </div>
                <div>
                  <label className="text-brand-subtle block mb-1">Start Time (24h) *</label>
                  <input
                    type="time"
                    required
                    value={manualForm.startTime}
                    onChange={(e) => {
                      const newStart = e.target.value;
                      setManualForm((prev) => {
                        const startM = timeToMins(newStart);
                        const endM = timeToMins(prev.endTime);
                        const dur = endM > startM ? endM - startM : (endM < startM ? (24 * 60 - startM) + endM : 0);
                        return { ...prev, startTime: newStart, durationMinutes: dur > 0 ? dur : prev.durationMinutes };
                      });
                    }}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream font-mono"
                  />
                </div>
                <div>
                  <label className="text-brand-subtle block mb-1">End Time (24h) *</label>
                  <input
                    type="time"
                    required
                    value={manualForm.endTime}
                    onChange={(e) => {
                      const newEnd = e.target.value;
                      setManualForm((prev) => {
                        const startM = timeToMins(prev.startTime);
                        const endM = timeToMins(newEnd);
                        const dur = endM > startM ? endM - startM : (endM < startM ? (24 * 60 - startM) + endM : 0);
                        return { ...prev, endTime: newEnd, durationMinutes: dur > 0 ? dur : prev.durationMinutes };
                      });
                    }}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream font-mono"
                  />
                </div>
              </div>

              {/* Live Duration & Base Price Card */}
              {(() => {
                const preview = getManualDurationAndPrice(
                  manualForm.resourceId,
                  manualForm.startTime,
                  manualForm.endTime,
                  manualForm.numberOfPeople
                );
                const selectedRes = resources.find((r) => r.id === manualForm.resourceId);
                const isPool = selectedRes?.category === 'pool';

                return (
                  <div className="space-y-3">
                    <div className="p-3 rounded-2xl bg-brand-surfaceElevated/70 border border-brand-border flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-mono text-brand-subtle">
                          Calculated Duration
                        </div>
                        <div className="text-sm font-bold font-mono text-brand-cream flex items-center gap-1.5 mt-0.5">
                          <Clock className="w-3.5 h-3.5 text-brand-gold" />
                          <span>{preview.valid ? preview.formattedDuration : 'Invalid Time Range'}</span>
                          {preview.valid && (
                            <span className="text-[11px] font-normal text-brand-subtle">
                              ({preview.duration} mins)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-[11px] font-mono text-brand-subtle">
                          {isPool ? 'Pool Rate (₹4 / min)' : 'Base Rate'}
                        </div>
                        <div className="text-base font-bold font-mono text-brand-gold mt-0.5">
                          ₹{preview.price}
                        </div>
                      </div>
                    </div>

                    {/* Admin Discount Component */}
                    <AdminDiscountSection
                      originalPrice={preview.price}
                      discountType={manualDiscountType}
                      discountValue={manualDiscountValue}
                      discountReason={manualDiscountReason}
                      onChange={({ discountType, discountValue, discountReason }) => {
                        setManualDiscountType(discountType);
                        setManualDiscountValue(discountValue);
                        setManualDiscountReason(discountReason);
                      }}
                    />
                  </div>
                );
              })()}

              {/* Payment Details */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-brand-subtle block mb-1">Payment Status</label>
                  <select
                    value={manualForm.paymentStatus}
                    onChange={(e) => setManualForm({ ...manualForm, paymentStatus: e.target.value as any })}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream font-medium"
                  >
                    <option value="unpaid">Unpaid</option>
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>
                <div>
                  <label className="text-brand-subtle block mb-1">Payment Method</label>
                  <select
                    value={manualPaymentMethod}
                    onChange={(e) => setManualPaymentMethod(e.target.value as any)}
                    className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream font-medium"
                  >
                    <option value="cash">Cash at Counter</option>
                    <option value="upi">UPI / QR Code</option>
                    <option value="card">Card / POS</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              {/* Admin Notes */}
              <div>
                <label className="text-brand-subtle block mb-1">Admin Notes (Optional)</label>
                <input
                  type="text"
                  value={manualForm.notes}
                  onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                  placeholder="Special instructions or staff notes"
                  className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-brand-cream text-xs"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCancelManualBooking}
                  className="px-4 py-2.5 rounded-xl border border-brand-border text-brand-subtle hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manualSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-brand-gold text-brand-dark font-bold uppercase tracking-wider hover:bg-brand-gold/90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {manualSubmitting ? 'Creating...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
