import React, { useState, useEffect } from 'react';
import {
  AdminInAppNotification,
  adminNotificationService,
} from '../../services/adminNotificationService';
import {
  Gamepad2,
  Utensils,
  PartyPopper,
  Trophy,
  X,
  ExternalLink,
  Check,
  Clock,
  Sparkles,
} from 'lucide-react';

interface AdminNotificationBannerProps {
  onOpenRecord: (notification: AdminInAppNotification) => void;
}

export const AdminNotificationBanner: React.FC<AdminNotificationBannerProps> = ({
  onOpenRecord,
}) => {
  const [activeBanners, setActiveBanners] = useState<AdminInAppNotification[]>(() =>
    adminNotificationService.getActiveBanners()
  );

  useEffect(() => {
    const unsubscribe = adminNotificationService.subscribe(() => {
      setActiveBanners(adminNotificationService.getActiveBanners());
    });
    return unsubscribe;
  }, []);

  if (activeBanners.length === 0) {
    return null;
  }

  // Display at most 3 banners stacked cleanly to prevent viewport overcrowding
  const visibleBanners = activeBanners.slice(0, 3);

  const getTypeIcon = (type: AdminInAppNotification['type']) => {
    switch (type) {
      case 'booking':
        return <Gamepad2 className="w-4 h-4 text-[#C85A32]" />;
      case 'dining':
        return <Utensils className="w-4 h-4 text-[#8F9E58]" />;
      case 'event':
        return <PartyPopper className="w-4 h-4 text-[#C85A32]" />;
      case 'tournament':
        return <Trophy className="w-4 h-4 text-[#D4AF37]" />;
      default:
        return <Sparkles className="w-4 h-4 text-[#C85A32]" />;
    }
  };

  const getTypeBadgeStyle = (type: AdminInAppNotification['type']) => {
    switch (type) {
      case 'booking':
        return 'bg-[#C85A32]/15 text-[#E07A5F] border-[#C85A32]/30';
      case 'dining':
        return 'bg-[#556B2F]/20 text-[#A4B476] border-[#556B2F]/40';
      case 'event':
        return 'bg-[#8F4F28]/20 text-[#E09068] border-[#8F4F28]/40';
      case 'tournament':
        return 'bg-[#D4AF37]/15 text-[#E6C665] border-[#D4AF37]/40';
      default:
        return 'bg-[#C85A32]/15 text-[#E07A5F] border-[#C85A32]/30';
    }
  };

  const formatRelativeTime = (timestamp: number) => {
    const diffSec = Math.floor((Date.now() - timestamp) / 1000);
    if (diffSec < 10) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    return `${diffMin}m ago`;
  };

  return (
    <aside
      aria-label="Real-time Admin Notifications"
      className="fixed top-3 right-3 sm:top-5 sm:right-5 z-50 flex flex-col gap-2.5 w-[calc(100vw-1.5rem)] sm:w-[410px] max-w-full pointer-events-none select-none transition-all duration-300"
    >
      {visibleBanners.map((notif) => (
        <div
          key={notif.id}
          role="alert"
          aria-live="assertive"
          className="pointer-events-auto group relative bg-[#18100A] text-[#FBF7F0] border border-[#3D291C] hover:border-[#C85A32]/60 rounded-2xl p-4 shadow-[0_12px_40px_rgba(0,0,0,0.85)] transition-all duration-200 animate-in fade-in slide-in-from-top-4"
        >
          {/* Subtle Accent Glow Ring */}
          <div className="absolute inset-0 rounded-2xl border-l-4 border-l-[#C85A32] pointer-events-none opacity-90" />

          {/* Top Row: Type Tag, Status, Received Time, Dismiss Button */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${getTypeBadgeStyle(
                  notif.type
                )}`}
              >
                {getTypeIcon(notif.type)}
                <span className="truncate">{notif.type}</span>
              </span>

              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#2A1D13] text-[#EADCCF] border border-[#443021]">
                {notif.status}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-mono text-[#A8988B] flex items-center gap-1">
                <Clock className="w-2.5 h-2.5" />
                <span>{formatRelativeTime(notif.receivedAt)}</span>
              </span>

              <button
                type="button"
                onClick={() => adminNotificationService.dismissBanner(notif.id)}
                className="p-1 rounded-lg text-[#A8988B] hover:text-[#FBF7F0] hover:bg-[#2A1D13] transition-colors"
                title="Dismiss banner"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Middle Row: Title / Customer Name & Equipment/Table Info */}
          <div className="mb-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="font-serif text-base font-bold text-[#FBF7F0] truncate tracking-tight">
                {notif.recurringScheduleId ? notif.title : notif.customerName}
              </h4>
              {notif.amount !== undefined && notif.amount > 0 && (
                <span className="font-mono text-xs font-bold text-[#A4B476] bg-[#556B2F]/15 px-2 py-0.5 rounded border border-[#556B2F]/30 shrink-0">
                  ₹{notif.amount}
                </span>
              )}
            </div>

            <p
              className={`text-xs text-[#EADCCF] font-medium mt-0.5 ${
                notif.recurringScheduleId || (notif.details && notif.details.includes('\n'))
                  ? 'whitespace-pre-line leading-relaxed'
                  : 'truncate'
              }`}
            >
              {notif.details}
            </p>
          </div>

          {/* Metadata Row: Date & Time Schedule */}
          <div className="flex items-center justify-between text-[11px] font-mono text-[#A8988B] py-1.5 px-2.5 rounded-lg bg-[#22160E] border border-[#3A2619] mb-3">
            <span className="truncate text-[#EADCCF]">
              {notif.date} • {notif.time}
            </span>
            {notif.duration && (
              <span className="text-[#C85A32] font-semibold shrink-0 ml-2">
                {notif.duration}
              </span>
            )}
          </div>

          {/* Bottom Row: Actions (View Details & Mark Read) */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2F1F14]">
            <span className="text-[10px] font-mono text-[#8C7A6D]">
              ID: #{notif.mongoId}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adminNotificationService.markAsRead(notif.id)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-mono text-[#A8988B] hover:text-[#FBF7F0] hover:bg-[#2A1D13] transition-colors flex items-center gap-1"
                title="Mark as read"
              >
                <Check className="w-3 h-3" />
                <span>Mark Read</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  adminNotificationService.markAsRead(notif.id);
                  adminNotificationService.dismissBanner(notif.id);
                  onOpenRecord(notif);
                }}
                className="px-3 py-1 rounded-lg text-[11px] font-mono font-bold bg-[#C85A32] hover:bg-[#D46238] text-[#FBF7F0] transition-colors flex items-center gap-1 shadow-sm"
              >
                <span>View Details</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      ))}
    </aside>
  );
};
