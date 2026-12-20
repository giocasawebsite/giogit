import { PageRoute, RouteParams } from '../types';

export interface ParsedRoute {
  page: PageRoute;
  params: RouteParams;
}

export function parseCurrentRoute(customUrl?: string): ParsedRoute {
  // Check hash first (#/tournaments/...) then fallback to pathname (/tournaments/...)
  let raw = customUrl;
  if (!raw && typeof window !== 'undefined') {
    raw = window.location.hash ? window.location.hash.replace(/^#/, '') : window.location.pathname;
  }
  if (!raw || raw === '/') raw = '/home';
  if (raw.startsWith('#')) raw = raw.slice(1);

  // Extract query string if any
  let queryString = '';
  const qIdx = raw.indexOf('?');
  if (qIdx !== -1) {
    queryString = raw.slice(qIdx + 1);
    raw = raw.slice(0, qIdx);
  } else if (!customUrl && typeof window !== 'undefined' && window.location.search) {
    queryString = window.location.search.replace(/^\?/, '');
  }

  const queryParams = new URLSearchParams(queryString);
  const token = queryParams.get('token') || undefined;
  const resourceId = queryParams.get('resourceId') || undefined;
  const equipmentId = queryParams.get('equipmentId') || queryParams.get('stationId') || resourceId || undefined;
  const stationId = queryParams.get('stationId') || equipmentId || undefined;
  const date = queryParams.get('date') || undefined;
  const bookingId = queryParams.get('bookingId') || undefined;
  const ref = queryParams.get('ref') || undefined;
  const type = queryParams.get('type') || undefined;
  const scheduleId = queryParams.get('scheduleId') || undefined;
  const queryAdminTab = (queryParams.get('adminTab') || queryParams.get('tab') || undefined) as any;

  // Normalize path segments: remove leading/trailing slashes
  const segments = raw.split('/').filter(Boolean);

  if (segments.length === 0 || segments[0] === 'home') {
    return { page: 'home', params: {} };
  }

  // 1. TOURNAMENTS PUBLIC ROUTES
  if (segments[0] === 'tournaments') {
    if (segments.length === 1) {
      return { page: 'tournaments', params: {} };
    }

    const slug = segments[1];

    if (segments.length === 2) {
      return { page: 'tournament-detail', params: { slug } };
    }

    if (segments[2] === 'register') {
      return { page: 'tournament-register', params: { slug } };
    }

    if (segments[2] === 'results') {
      return { page: 'tournament-results', params: { slug } };
    }

    if (segments[2] === 'confirmation') {
      const registrationId = segments[3];
      return { page: 'tournament-confirmation', params: { slug, registrationId, token } };
    }

    return { page: 'tournament-detail', params: { slug } };
  }

  // 2. HALL OF FAME
  if (segments[0] === 'hall-of-fame') {
    return { page: 'hall-of-fame', params: {} };
  }

  // 2.5 GAMING WALL
  if (segments[0] === 'games' || segments[0] === 'gaming-wall') {
    return { page: 'games', params: {} };
  }

  // 3. ADMIN ROUTES
  if (segments[0] === 'admin') {
    if (segments.length === 1) {
      return { page: 'admin', params: { adminTab: queryAdminTab || 'overview', bookingId, ref, type, equipmentId, stationId, resourceId, date } };
    }

    const sub = segments[1];

    if (sub === 'overview' || sub === 'stations') {
      return { page: 'admin', params: { adminTab: 'stations', bookingId, ref, type, equipmentId, stationId, resourceId, date } };
    }

    if (sub === 'verify') {
      return { page: 'admin', params: { adminTab: 'verify' } };
    }

    if (sub === 'tournaments') {
      if (segments.length === 2) {
        return { page: 'admin', params: { adminTab: 'tournaments', ref } };
      }
      if (segments[2] === 'new') {
        return { page: 'admin', params: { adminTab: 'tournament-new' } };
      }

      const id = segments[2];
      if (segments[3] === 'edit') {
        return { page: 'admin', params: { adminTab: 'tournament-edit', adminTournamentId: id } };
      }
      if (segments[3] === 'registrations') {
        return { page: 'admin', params: { adminTab: 'tournament-registrations', adminTournamentId: id, ref } };
      }
      if (segments[3] === 'results') {
        return { page: 'admin', params: { adminTab: 'tournament-results', adminTournamentId: id } };
      }

      return { page: 'admin', params: { adminTab: 'tournaments', adminTournamentId: id, ref } };
    }

    if (sub === 'players') {
      if (segments.length === 2) {
        return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'directory' } };
      }
      if (segments[2] === 'segments') {
        return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'segments' } };
      }
      if (segments[2] === 'loyalty') {
        return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'loyalty' } };
      }
      if (segments[2] === 'referrals') {
        return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'referrals' } };
      }
      if (segments[2] === 'reminders') {
        return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'reminders' } };
      }
      const playerId = segments[2];
      return { page: 'admin', params: { adminTab: 'players', adminSubTab: 'profile', adminPlayerId: playerId } };
    }

    if (sub === 'hall-of-fame') {
      return { page: 'admin', params: { adminTab: 'hall-of-fame' } };
    }

    if (sub === 'games' || sub === 'gaming-wall') {
      return { page: 'admin', params: { adminTab: 'games' } };
    }

    if (sub === 'contact' || sub === 'settings' || sub === 'contact-settings') {
      return { page: 'admin', params: { adminTab: 'contact' } };
    }

    if (sub === 'equipment') {
      const segId = segments[2];
      return { page: 'admin', params: { adminTab: 'equipment', equipmentId: segId || equipmentId, stationId: segId || stationId, resourceId: segId || resourceId, date } };
    }

    if (sub === 'reservations') {
      return { page: 'admin', params: { adminTab: 'reservations', ref, type } };
    }

    if (sub === 'media' || sub === 'gallery') {
      return { page: 'admin', params: { adminTab: 'media' } };
    }

    if (sub === 'menu-images' || sub === 'menu' || sub === 'menu-dishes') {
      return { page: 'admin', params: { adminTab: 'menu-images' } };
    }

    if (sub === 'hero' || sub === 'hero-carousel') {
      return { page: 'admin', params: { adminTab: 'hero' } };
    }

    if (sub === 'recurring' || sub === 'regular-customers') {
      return { page: 'admin', params: { adminTab: 'recurring', scheduleId } };
    }

    if (sub === 'happy-hours' || sub === 'happyhour' || sub === 'discounts') {
      return { page: 'admin', params: { adminTab: 'happy-hours' } };
    }

    return { page: 'admin', params: { adminTab: queryAdminTab || 'overview', bookingId, ref, type, equipmentId, stationId, resourceId, date, scheduleId } };
  }

  // 4. EXISTING CORE PAGES
  const corePages: PageRoute[] = ['experience', 'menu', 'gaming', 'games', 'events', 'about', 'contact', 'book'];
  if (corePages.includes(segments[0] as PageRoute)) {
    return { page: segments[0] as PageRoute, params: { resourceId } };
  }

  return { page: 'home', params: {} };
}

export function buildRoutePath(page: PageRoute, params?: RouteParams): string {
  switch (page) {
    case 'home':
      return '/';
    case 'games':
      return '/games';
    case 'book': {
      const q = params?.resourceId ? `?resourceId=${encodeURIComponent(params.resourceId)}` : '';
      return `/book${q}`;
    }
    case 'tournaments':
      return '/tournaments';
    case 'tournament-detail':
      return `/tournaments/${params?.slug || ''}`;
    case 'tournament-register':
      return `/tournaments/${params?.slug || ''}/register`;
    case 'tournament-confirmation': {
      const q = params?.token ? `?token=${encodeURIComponent(params.token)}` : '';
      return `/tournaments/${params?.slug || ''}/confirmation/${params?.registrationId || ''}${q}`;
    }
    case 'tournament-results':
      return `/tournaments/${params?.slug || ''}/results`;
    case 'hall-of-fame':
      return '/hall-of-fame';
    case 'admin': {
      const q = new URLSearchParams();
      if (params?.bookingId) q.set('bookingId', params.bookingId);
      if (params?.ref) q.set('ref', params.ref);
      if (params?.type) q.set('type', params.type);
      if (params?.stationId) q.set('stationId', params.stationId);
      if (params?.equipmentId) q.set('equipmentId', params.equipmentId);
      if (params?.resourceId) q.set('resourceId', params.resourceId);
      if (params?.date) q.set('date', params.date);
      if (params?.scheduleId) q.set('scheduleId', params.scheduleId);
      const qStr = q.toString() ? `?${q.toString()}` : '';

      if (params?.adminTab === 'players') {
        if (params.adminSubTab === 'profile' && params.adminPlayerId) {
          return `/admin/players/${params.adminPlayerId}${qStr}`;
        }
        if (params.adminSubTab === 'segments') {
          return `/admin/players/segments${qStr}`;
        }
        if (params.adminSubTab === 'loyalty') {
          return `/admin/players/loyalty${qStr}`;
        }
        if (params.adminSubTab === 'referrals') {
          return `/admin/players/referrals${qStr}`;
        }
        if (params.adminSubTab === 'reminders') {
          return `/admin/players/reminders${qStr}`;
        }
        return `/admin/players${qStr}`;
      }
      if (params?.adminTab === 'tournament-new') return `/admin/tournaments/new${qStr}`;
      if (params?.adminTab === 'tournament-edit' && params.adminTournamentId) {
        return `/admin/tournaments/${params.adminTournamentId}/edit${qStr}`;
      }
      if (params?.adminTab === 'tournament-registrations' && params.adminTournamentId) {
        return `/admin/tournaments/${params.adminTournamentId}/registrations${qStr}`;
      }
      if (params?.adminTab === 'tournament-results' && params.adminTournamentId) {
        return `/admin/tournaments/${params.adminTournamentId}/results${qStr}`;
      }
      if (params?.adminTab === 'tournaments') return `/admin/tournaments${qStr}`;
      if (params?.adminTab === 'games') return `/admin/games${qStr}`;
      if (params?.adminTab === 'hall-of-fame') return `/admin/hall-of-fame${qStr}`;
      if (params?.adminTab === 'contact') return `/admin/contact${qStr}`;
      if (params?.adminTab === 'equipment') {
        const seg = params?.equipmentId ? `/${encodeURIComponent(params.equipmentId)}` : '';
        return `/admin/equipment${seg}${qStr}`;
      }
      if (params?.adminTab === 'reservations') return `/admin/reservations${qStr}`;
      if (params?.adminTab === 'verify') return `/admin/verify${qStr}`;
      if (params?.adminTab === 'media') return `/admin/media${qStr}`;
      if (params?.adminTab === 'menu-images') return `/admin/menu-images${qStr}`;
      if (params?.adminTab === 'hero') return `/admin/hero${qStr}`;
      if (params?.adminTab === 'recurring' || params?.adminTab === 'regular-customers') return `/admin/recurring${qStr}`;
      if (params?.adminTab === 'happy-hours') return `/admin/happy-hours${qStr}`;
      if (params?.adminTab === 'stations') return `/admin/stations${qStr}`;
      return `/admin${qStr}`;
    }
    default:
      return `/${page}`;
  }
}
