import React, { useState } from 'react';
import { Tag, Percent, IndianRupee, Sparkles, Check, Gift } from 'lucide-react';

export interface AdminDiscountSectionProps {
  originalPrice: number;
  discountType: 'percentage' | 'fixed' | 'none';
  discountValue: number;
  discountReason?: string;
  onChange: (updates: {
    discountType: 'percentage' | 'fixed' | 'none';
    discountValue: number;
    discountAmount: number;
    discountReason: string;
    finalPrice: number;
  }) => void;
  className?: string;
}

const REASON_PRESETS = [
  'Regular Customer',
  'Loyalty Reward',
  'Special Offer',
  'Staff Approval',
  'Custom Reason',
];

const PERCENTAGE_PRESETS = [10, 20, 50, 100];
const FIXED_PRESETS = [50, 100, 200];

export const AdminDiscountSection: React.FC<AdminDiscountSectionProps> = ({
  originalPrice,
  discountType,
  discountValue,
  discountReason = '',
  onChange,
  className = '',
}) => {
  const [selectedReasonPreset, setSelectedReasonPreset] = useState<string>(() => {
    if (!discountReason) return '';
    return REASON_PRESETS.includes(discountReason) ? discountReason : 'Custom Reason';
  });
  const [customReasonText, setCustomReasonText] = useState<string>(() => {
    if (!discountReason) return '';
    return REASON_PRESETS.slice(0, 4).includes(discountReason) ? '' : discountReason;
  });

  // Calculate discount amount
  let discountAmount = 0;
  if (discountType === 'percentage') {
    const pct = Math.min(100, Math.max(0, discountValue));
    discountAmount = Math.round((originalPrice * pct) / 100);
  } else if (discountType === 'fixed') {
    discountAmount = Math.min(originalPrice, Math.max(0, Math.round(discountValue)));
  }

  const finalPrice = Math.max(0, originalPrice - discountAmount);

  const handleTypeSelect = (type: 'percentage' | 'fixed' | 'none') => {
    let nextVal = discountValue;
    if (type === 'none') {
      nextVal = 0;
    } else if (type === 'percentage' && (nextVal <= 0 || nextVal > 100)) {
      nextVal = 10;
    } else if (type === 'fixed' && nextVal <= 0) {
      nextVal = Math.min(originalPrice, 50);
    }

    let nextDiscountAmount = 0;
    if (type === 'percentage') {
      nextDiscountAmount = Math.round((originalPrice * Math.min(100, Math.max(0, nextVal))) / 100);
    } else if (type === 'fixed') {
      nextDiscountAmount = Math.min(originalPrice, Math.max(0, Math.round(nextVal)));
    }

    const nextFinal = Math.max(0, originalPrice - nextDiscountAmount);
    onChange({
      discountType: type,
      discountValue: nextVal,
      discountAmount: nextDiscountAmount,
      discountReason: selectedReasonPreset === 'Custom Reason' ? customReasonText : selectedReasonPreset,
      finalPrice: nextFinal,
    });
  };

  const handleValueChange = (val: number) => {
    const sanitizedVal = Math.max(0, val);
    let nextDiscountAmount = 0;
    if (discountType === 'percentage') {
      nextDiscountAmount = Math.round((originalPrice * Math.min(100, sanitizedVal)) / 100);
    } else if (discountType === 'fixed') {
      nextDiscountAmount = Math.min(originalPrice, Math.round(sanitizedVal));
    }
    const nextFinal = Math.max(0, originalPrice - nextDiscountAmount);

    onChange({
      discountType,
      discountValue: sanitizedVal,
      discountAmount: nextDiscountAmount,
      discountReason: selectedReasonPreset === 'Custom Reason' ? customReasonText : selectedReasonPreset,
      finalPrice: nextFinal,
    });
  };

  const handleReasonPresetClick = (preset: string) => {
    setSelectedReasonPreset(preset);
    const resolvedReason = preset === 'Custom Reason' ? customReasonText : preset;
    onChange({
      discountType,
      discountValue,
      discountAmount,
      discountReason: resolvedReason,
      finalPrice,
    });
  };

  const handleCustomReasonChange = (text: string) => {
    setCustomReasonText(text);
    onChange({
      discountType,
      discountValue,
      discountAmount,
      discountReason: text,
      finalPrice,
    });
  };

  return (
    <div className={`p-3.5 rounded-2xl bg-brand-surfaceElevated/60 border border-brand-border/80 space-y-3 ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-brand-gold" />
          <span className="font-semibold text-brand-cream text-xs uppercase tracking-wide">
            Admin Custom Discount
          </span>
        </div>
        {discountAmount > 0 && (
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 font-bold">
            -₹{discountAmount} OFF
          </span>
        )}
      </div>

      {/* Discount Type Toggle Buttons */}
      <div className="grid grid-cols-3 gap-1.5 p-1 bg-brand-surface/70 rounded-xl border border-brand-border/60">
        <button
          type="button"
          onClick={() => handleTypeSelect('none')}
          className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            discountType === 'none'
              ? 'bg-stone-700 text-white shadow-sm'
              : 'text-brand-subtle hover:text-brand-cream'
          }`}
        >
          No Discount
        </button>
        <button
          type="button"
          onClick={() => handleTypeSelect('percentage')}
          className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
            discountType === 'percentage'
              ? 'bg-brand-terracotta text-white shadow-sm font-bold'
              : 'text-brand-subtle hover:text-brand-cream'
          }`}
        >
          <Percent className="w-3 h-3" />
          <span>Percentage (%)</span>
        </button>
        <button
          type="button"
          onClick={() => handleTypeSelect('fixed')}
          className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
            discountType === 'fixed'
              ? 'bg-brand-terracotta text-white shadow-sm font-bold'
              : 'text-brand-subtle hover:text-brand-cream'
          }`}
        >
          <IndianRupee className="w-3 h-3" />
          <span>Fixed (₹)</span>
        </button>
      </div>

      {/* Percentage Controls */}
      {discountType === 'percentage' && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-brand-subtle font-mono mr-1">Presets:</span>
            {PERCENTAGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleValueChange(preset)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                  discountValue === preset
                    ? 'bg-brand-gold text-brand-dark shadow-sm'
                    : 'bg-brand-surface border border-brand-border/60 text-brand-cream hover:border-brand-gold/60'
                }`}
              >
                {preset === 100 ? '100% (Free)' : `${preset}%`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-brand-subtle">Custom %:</span>
            <input
              type="number"
              min="0"
              max="100"
              value={discountValue || ''}
              onChange={(e) => handleValueChange(Number(e.target.value))}
              placeholder="e.g. 15"
              className="w-24 bg-brand-surface border border-brand-border rounded-xl px-2.5 py-1.5 text-brand-cream font-mono font-bold text-xs"
            />
            <span className="text-xs text-brand-subtle font-mono">%</span>
          </div>
        </div>
      )}

      {/* Fixed Amount Controls */}
      {discountType === 'fixed' && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-brand-subtle font-mono mr-1">Presets:</span>
            {FIXED_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleValueChange(preset)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                  discountValue === preset
                    ? 'bg-brand-gold text-brand-dark shadow-sm'
                    : 'bg-brand-surface border border-brand-border/60 text-brand-cream hover:border-brand-gold/60'
                }`}
              >
                ₹{preset}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-brand-subtle">Custom ₹:</span>
            <span className="text-xs text-brand-gold font-mono">₹</span>
            <input
              type="number"
              min="0"
              value={discountValue || ''}
              onChange={(e) => handleValueChange(Number(e.target.value))}
              placeholder="e.g. 75"
              className="w-28 bg-brand-surface border border-brand-border rounded-xl px-2.5 py-1.5 text-brand-cream font-mono font-bold text-xs"
            />
          </div>
        </div>
      )}

      {/* Discount Reason Presets & Custom Input */}
      {discountType !== 'none' && (
        <div className="space-y-2 pt-1 border-t border-brand-border/40">
          <div className="flex items-center justify-between">
            <label className="text-[11px] text-brand-subtle">Discount Reason (Optional)</label>
            <span className="text-[10px] text-brand-subtle/70">Audit Log Recorded</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {REASON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleReasonPresetClick(preset)}
                className={`px-2 py-1 rounded-lg text-[11px] transition-all cursor-pointer ${
                  selectedReasonPreset === preset
                    ? 'bg-brand-blue/30 border border-brand-blue/70 text-brand-blue font-bold'
                    : 'bg-brand-surface/70 border border-brand-border/50 text-brand-subtle hover:text-brand-cream'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {selectedReasonPreset === 'Custom Reason' && (
            <input
              type="text"
              value={customReasonText}
              onChange={(e) => handleCustomReasonChange(e.target.value)}
              placeholder="Type custom discount reason..."
              className="w-full bg-brand-surface border border-brand-border rounded-xl px-3 py-1.5 text-xs text-brand-cream placeholder:text-brand-subtle/60"
            />
          )}
        </div>
      )}

      {/* Price Breakdown Preview */}
      <div className="p-2.5 rounded-xl bg-brand-surface/80 border border-brand-border/60 text-xs font-mono space-y-1">
        <div className="flex items-center justify-between text-brand-subtle">
          <span>Original Rate:</span>
          <span>₹{originalPrice}</span>
        </div>
        {discountAmount > 0 && (
          <div className="flex items-center justify-between text-emerald-400 font-semibold">
            <span>
              Discount ({discountType === 'percentage' ? `${discountValue}%` : `₹${discountValue}`} off):
            </span>
            <span>-₹{discountAmount}</span>
          </div>
        )}
        <div className="flex items-center justify-between text-brand-cream font-bold pt-1 border-t border-brand-border/40 text-sm">
          <span className="flex items-center gap-1 text-xs uppercase tracking-wide">
            Final Payable:
          </span>
          <span className="text-brand-gold text-base">₹{finalPrice}</span>
        </div>
        {finalPrice === 0 && discountAmount > 0 && (
          <div className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1 justify-end pt-0.5">
            <Sparkles className="w-3 h-3" />
            <span>100% Complimentary Booking</span>
          </div>
        )}
      </div>
    </div>
  );
};
