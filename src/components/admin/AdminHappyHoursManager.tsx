import React, { useState, useEffect } from 'react';
import {
  Timer,
  CheckCircle2,
  AlertCircle,
  Save,
  RotateCcw,
  Sparkles,
  Calendar,
  Clock,
  Layers,
  Percent,
  Check,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { bookingApi } from '../../services/bookingApi';
import {
  HappyHoursSettings,
  DEFAULT_HAPPY_HOURS_SETTINGS,
  HappyHoursPricingTier,
} from '../../utils/pricing';

interface AdminHappyHoursManagerProps {
  passcode: string;
}

const WEEKDAYS = [
  { id: 1, name: 'Monday', short: 'Mon' },
  { id: 2, name: 'Tuesday', short: 'Tue' },
  { id: 3, name: 'Wednesday', short: 'Wed' },
  { id: 4, name: 'Thursday', short: 'Thu' },
  { id: 5, name: 'Friday', short: 'Fri' },
  { id: 6, name: 'Saturday', short: 'Sat' },
  { id: 0, name: 'Sunday', short: 'Sun' },
];

export const AdminHappyHoursManager: React.FC<AdminHappyHoursManagerProps> = ({ passcode }) => {
  const [settings, setSettings] = useState<HappyHoursSettings>(DEFAULT_HAPPY_HOURS_SETTINGS);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Load from MongoDB Atlas on mount
  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await bookingApi.getAdminHappyHoursSettings(passcode);
      if (data) {
        setSettings({
          ...DEFAULT_HAPPY_HOURS_SETTINGS,
          ...data,
          pricingTiers: data.pricingTiers && data.pricingTiers.length > 0
            ? data.pricingTiers
            : DEFAULT_HAPPY_HOURS_SETTINGS.pricingTiers,
        });
      }
    } catch (err: any) {
      console.error('Failed to load Happy Hours settings:', err);
      setError(err.message || 'Failed to connect to operations server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [passcode]);

  const handleToggleDay = (dayId: number) => {
    setSettings((prev) => {
      const exists = prev.eligibleDays.includes(dayId);
      const nextDays = exists
        ? prev.eligibleDays.filter((d) => d !== dayId)
        : [...prev.eligibleDays, dayId].sort();
      return { ...prev, eligibleDays: nextDays };
    });
  };

  const handleTierPriceChange = (durationMinutes: number, newPriceStr: string) => {
    const num = Math.max(0, parseInt(newPriceStr, 10) || 0);
    setSettings((prev) => {
      const updatedTiers = prev.pricingTiers.map((t) => {
        if (t.durationMinutes === durationMinutes) {
          return { ...t, happyHoursPrice: num };
        }
        return t;
      });
      return { ...prev, pricingTiers: updatedTiers };
    });
  };

  const handleResetToOfficialDefaults = () => {
    if (window.confirm('Reset Happy Hours to official GioCasa offer: Mon-Fri, 11 AM – 3 PM, ₹99/₹179/₹249/₹329?')) {
      setSettings(DEFAULT_HAPPY_HOURS_SETTINGS);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (settings.eligibleDays.length === 0) {
      setError('Please select at least one eligible weekday for Happy Hours.');
      return;
    }
    if (!settings.startTime || !settings.endTime) {
      setError('Start time and End time are required.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const saved = await bookingApi.updateAdminHappyHoursSettings(passcode, settings);
      setSettings(saved);
      setSuccessMsg('Happy Hours promotion settings saved permanently to MongoDB!');
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err: any) {
      setError(err.message || 'Failed to update Happy Hours settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center bg-brand-surface rounded-2xl border border-brand-border/60 space-y-3">
        <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
        <p className="text-xs font-mono text-brand-subtle uppercase tracking-wider">
          Loading Happy Hours Configuration from MongoDB Atlas...
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Header & Status Card */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-brand-surface to-brand-surface border border-emerald-500/30 shadow-luxury-gold/5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5" />
              Official Promotion
            </span>
            <span className="text-xs text-brand-subtle font-mono">8-Ball Pool Tables Only</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <span>Happy Hours Pricing & Rules</span>
          </h2>
          <p className="text-xs text-brand-subtle max-w-xl">
            Configure the exclusive Happy Hours rates for both Italian Slate Pool Tables (Table 1 & Table 2).
            Pricing applies automatically to customer and manual bookings when booked within eligible days and hours.
          </p>
        </div>

        {/* Master Active Toggle */}
        <div className="flex items-center gap-3 bg-brand-dark/60 p-3 rounded-xl border border-brand-border/60 shrink-0">
          <span className="text-xs font-mono font-bold text-brand-cream">
            {settings.enabled ? (
              <span className="text-emerald-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Active in Booking Engine
              </span>
            ) : (
              <span className="text-red-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-400" />
                Disabled (Standard Rates)
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setSettings((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${
              settings.enabled ? 'bg-emerald-500' : 'bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                settings.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="p-4 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Schedule & Time Window */}
        <div className="space-y-6">
          {/* 1. Eligible Weekdays */}
          <div className="p-5 rounded-2xl bg-brand-surface border border-brand-border/80 space-y-4">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <span>Eligible Weekdays</span>
            </div>
            <p className="text-[11px] text-brand-subtle">
              Select the days of the week when Happy Hours applies (Default: Monday to Friday).
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
              {WEEKDAYS.map((day) => {
                const isSelected = settings.eligibleDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    onClick={() => handleToggleDay(day.id)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between border transition-all ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-sm'
                        : 'bg-brand-surfaceElevated border-brand-border text-brand-subtle hover:text-white'
                    }`}
                  >
                    <span>{day.name}</span>
                    {isSelected ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="w-3.5 h-3.5 rounded-full border border-brand-border/60 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Timing Window */}
          <div className="p-5 rounded-2xl bg-brand-surface border border-brand-border/80 space-y-4">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <Clock className="w-4 h-4 text-emerald-400" />
              <span>Promotion Time Window</span>
            </div>
            <p className="text-[11px] text-brand-subtle">
              Timezone: <span className="font-mono text-brand-cream">Asia/Kolkata (IST)</span>.
              Bookings must be within this window to qualify for the full promotional price.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-mono text-brand-subtle block mb-1">Start Time</label>
                <input
                  type="time"
                  value={settings.startTime}
                  onChange={(e) => setSettings({ ...settings, startTime: e.target.value })}
                  className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-emerald-400"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-brand-subtle block mb-1">End Time</label>
                <input
                  type="time"
                  value={settings.endTime}
                  onChange={(e) => setSettings({ ...settings, endTime: e.target.value })}
                  className="w-full bg-brand-surfaceElevated border border-brand-border rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-emerald-400"
                  required
                />
              </div>
            </div>
            <div className="text-[11px] bg-brand-dark/50 p-2.5 rounded-xl border border-brand-border/50 text-brand-muted space-y-1">
              <div>• 11:00 AM – 3:00 PM = 4 hours of Happy Hours daily.</div>
              <div>• Boundary bookings are pro-rated without incorrectly granting full promotional rate.</div>
            </div>
          </div>
        </div>

        {/* Right Column: Pricing Tiers & Duration Table */}
        <div className="lg:col-span-2 space-y-6">
          <div className="p-5 rounded-2xl bg-brand-surface border border-brand-border/80 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Layers className="w-4 h-4 text-emerald-400" />
                <span>8-Ball Pool Promotional Rates</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                Regular Rate: ₹4/min
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-brand-border/60">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-brand-surfaceElevated border-b border-brand-border/60 text-brand-subtle font-mono uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Duration</th>
                    <th className="py-3 px-4">Standard Price</th>
                    <th className="py-3 px-4 text-emerald-300 font-bold">Happy Hours Price</th>
                    <th className="py-3 px-4 text-brand-gold">Customer Savings</th>
                    <th className="py-3 px-4">Discount %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border/40 font-mono">
                  {settings.pricingTiers.map((tier) => {
                    const savings = Math.max(0, tier.regularPrice - tier.happyHoursPrice);
                    const pct = Math.round((savings / tier.regularPrice) * 100);

                    return (
                      <tr key={tier.durationMinutes} className="hover:bg-brand-surfaceElevated/40 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-white">
                          <span>{tier.durationMinutes} minutes</span>
                          <span className="text-[10px] text-brand-subtle block font-normal">
                            ({tier.durationMinutes / 60} {tier.durationMinutes === 60 ? 'hour' : 'hours'})
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-brand-muted line-through">
                          ₹{tier.regularPrice}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="text-emerald-400 font-bold">₹</span>
                            <input
                              type="number"
                              min={1}
                              max={tier.regularPrice}
                              value={tier.happyHoursPrice}
                              onChange={(e) => handleTierPriceChange(tier.durationMinutes, e.target.value)}
                              className="w-20 bg-brand-dark border border-emerald-500/50 rounded-lg px-2 py-1 text-emerald-300 font-bold focus:outline-none focus:border-emerald-300"
                            />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-brand-gold font-bold">
                          Save ₹{savings}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-gold/15 text-brand-gold font-bold border border-brand-gold/30">
                            {pct}% OFF
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Scope Guarantee Callout */}
            <div className="p-4 rounded-xl bg-brand-surfaceElevated border border-brand-border/60 text-xs text-brand-subtle space-y-2">
              <div className="font-bold text-brand-cream flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Strict Pricing Isolation Rules</span>
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-brand-muted">
                <li><strong className="text-white">Pool Only:</strong> PS5 Pro and Racing Simulator are strictly excluded from pool Happy Hours rates.</li>
                <li><strong className="text-white">Outside Hours:</strong> Normal ₹4/min rate (₹120/30m, ₹240/60m) applies automatically before 11:00 AM and after 3:00 PM.</li>
                <li><strong className="text-white">Loyalty Safety:</strong> Loyalty points are awarded strictly on the discounted amount paid, never on inflated regular prices.</li>
                <li><strong className="text-white">Audit Trail:</strong> Any discounted booking stores the discount reason and savings permanently in the database.</li>
              </ul>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleResetToOfficialDefaults}
              className="px-4 py-2.5 rounded-xl border border-brand-border text-brand-subtle hover:text-white hover:bg-brand-surfaceElevated text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Official Promo</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-brand-dark font-bold text-xs uppercase tracking-wider transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Saving to MongoDB...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save Happy Hours to Database</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
