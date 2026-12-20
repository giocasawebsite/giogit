import React, { useState, useEffect } from 'react';
import {
  AdminInAppNotification,
  adminNotificationService,
} from '../../services/adminNotificationService';
import {
  Bell,
  CheckCheck,
  Trash2,
  X,
  ExternalLink,
  Gamepad2,
  Utensils,
  PartyPopper,
  Trophy,
  Sparkles,
  Calendar,
  Clock,
  Filter,
  RefreshCw,
} from 'lucide-react';

interface AdminNotificationPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRecord: (notification: AdminInAppNotification) => void;
  passcode?: string;
}

export const AdminNotificationPanel: React.FC<AdminNotificationPanelProps> = ({
  isOpen,
  onClose,
  onOpenRecord,
  passcode,
}) => {
  const [notifications, setNotifications] = useState<AdminInAppNotification[]>(() =>
    adminNotificationService.getNotifications()
  );
  const [filterType, setFilterType] = useState<'all' | 'unread'>('all');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = adminNotificationService.subscribe(() => {
      setNotifications(adminNotificationService.getNotifications());
    });
    return unsubscribe;
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await adminNotificationService.fetchLatestNotifications(passcode);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      handleRefresh();
    }
  }, [isOpen, passcode]);

  if (!isOpen) return null;

  const filtered =
    filterType === 'unread'
      ? notifications.filter((n) => !n.isRead)
      : notifications;

  const unreadCount = adminNotificationService.getUnreadCount();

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

  const formatTimestamp = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-notifications-title"
      className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-sm flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#160E08] text-[#FBF7F0] border-l border-[#3D291C] h-full flex flex-col shadow-2xl relative animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[#3D291C] bg-[#1C120B] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#C85A32]/15 border border-[#C85A32]/30 flex items-center justify-center text-[#C85A32]">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="admin-notifications-title"
                className="font-serif text-lg font-bold text-[#FBF7F0] tracking-tight"
              >
                Notification Center
              </h2>
              <p className="text-[11px] font-mono text-[#A8988B]">
                {unreadCount > 0 ? (
                  <span className="text-[#C85A32] font-bold">
                    {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
                  </span>
                ) : (
                  'All alerts up to date'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="p-2 rounded-xl text-[#A8988B] hover:text-[#FBF7F0] hover:bg-[#2A1D13] transition-colors"
              title="Fetch latest notifications from server"
              aria-label="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#C85A32]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[#A8988B] hover:text-[#FBF7F0] hover:bg-[#2A1D13] transition-colors"
              title="Close notification center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar: Filters & Quick Actions */}
        <div className="px-4 py-2.5 border-b border-[#3D291C]/60 bg-[#1A1109] flex items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[#24170F] border border-[#3A2619]">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-medium transition-colors ${
                filterType === 'all'
                  ? 'bg-[#C85A32] text-[#FBF7F0] font-bold'
                  : 'text-[#A8988B] hover:text-[#FBF7F0]'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType('unread')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-medium transition-colors ${
                filterType === 'unread'
                  ? 'bg-[#C85A32] text-[#FBF7F0] font-bold'
                  : 'text-[#A8988B] hover:text-[#FBF7F0]'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => adminNotificationService.markAllAsRead(passcode)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-mono text-[#A8988B] hover:text-[#FBF7F0] hover:bg-[#2A1D13] transition-colors flex items-center gap-1"
                title="Mark all as read"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mark all read</span>
              </button>
            )}

            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Clear all notification history?')) {
                    adminNotificationService.clearAll(passcode);
                  }
                }}
                className="p-1.5 rounded-lg text-[#A8988B] hover:text-red-400 hover:bg-[#2A1D13] transition-colors"
                title="Clear notification list"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {filtered.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#A8988B]">
              <div className="w-12 h-12 rounded-2xl bg-[#22160E] border border-[#3A2619] flex items-center justify-center text-[#C85A32] mb-3">
                <Bell className="w-5 h-5 opacity-60" />
              </div>
              <h3 className="font-serif text-base font-bold text-[#FBF7F0] mb-1">
                No notifications found
              </h3>
              <p className="text-xs text-[#8C7A6D] max-w-xs font-mono">
                {filterType === 'unread'
                  ? 'You have caught up with all incoming bookings and reservations!'
                  : 'Real-time alerts for bookings, dining, events, and tournaments will appear here.'}
              </p>
            </div>
          ) : (
            filtered.map((notif) => (
              <div
                key={notif.id}
                onClick={() => {
                  adminNotificationService.markAsRead(notif.id, passcode);
                  onClose();
                  onOpenRecord(notif);
                }}
                className={`relative p-3.5 rounded-2xl border transition-all cursor-pointer group ${
                  notif.isRead
                    ? 'bg-[#1C130B]/60 border-[#322115] hover:border-[#4D3320]'
                    : 'bg-[#22160E] border-[#4A3221] hover:border-[#C85A32]/60 shadow-lg'
                }`}
              >
                {/* Unread Accent Indicator */}
                {!notif.isRead && (
                  <span
                    className="absolute top-3.5 right-3.5 w-2 h-2 rounded-full bg-[#C85A32] ring-2 ring-[#C85A32]/30"
                    title="Unread"
                  />
                )}

                {/* Top Row: Type Tag & Time */}
                <div className="flex items-center gap-2 mb-1.5 pr-4 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-[#C85A32]">
                    {getTypeIcon(notif.type)}
                    <span>{notif.recurringScheduleId ? 'recurring' : notif.type}</span>
                  </span>

                  <span className="text-[10px] font-mono text-[#8C7A6D]">
                    • {formatTimestamp(notif.receivedAt)}
                  </span>

                  <span className="text-[10px] font-mono text-[#8C7A6D]">
                    • #{notif.recurringScheduleId || notif.mongoId}
                  </span>
                </div>

                {/* Title / Customer Name & Amount */}
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <h4 className="font-serif text-sm font-bold text-[#FBF7F0] group-hover:text-[#C85A32] transition-colors truncate">
                    {notif.recurringScheduleId ? notif.title : notif.customerName}
                  </h4>
                  {notif.amount !== undefined && notif.amount > 0 && (
                    <span className="font-mono text-xs font-bold text-[#A4B476] shrink-0">
                      ₹{notif.amount}
                    </span>
                  )}
                </div>

                {/* Details */}
                <p
                  className={`text-xs text-[#EADCCF] mb-2 ${
                    notif.recurringScheduleId || (notif.details && notif.details.includes('\n'))
                      ? 'whitespace-pre-line leading-relaxed'
                      : 'line-clamp-1'
                  }`}
                >
                  {notif.details}
                </p>

                {/* Bottom Row Schedule info */}
                <div className="flex items-center justify-between text-[11px] font-mono text-[#A8988B] pt-2 border-t border-[#2F1F14]">
                  <span className="flex items-center gap-1 truncate">
                    <Calendar className="w-3 h-3 text-[#A8988B]" />
                    <span>
                      {notif.date} • {notif.time}
                    </span>
                  </span>

                  <span className="text-[10px] font-bold text-[#C85A32] flex items-center gap-1 group-hover:translate-x-0.5 transition-transform shrink-0">
                    <span>View</span>
                    <ExternalLink className="w-3 h-3" />
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
