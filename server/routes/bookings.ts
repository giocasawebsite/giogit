import { Router, Request, Response } from 'express';
import { dbService } from '../db';
import { pushNotificationService } from '../services/pushNotification';
import {
  getNowInKolkata,
  getOperatingHours,
  timeToMinutes,
  minutesToTime,
  doIntervalsOverlap,
  generateBookingId,
} from '../utils/timezone';
import { TimeSlot, Booking, CreateBookingRequest, ExtendBookingRequest } from '../types';
import { calculateBookingPrice, evaluateHappyHours } from '../utils/pricing';
import {
  bookingCreationLimiter,
  publicLookupLimiter,
  validateAdminSession,
  createRateLimiter,
} from '../middleware/security';

const router = Router();

const cancelBookingLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many cancellation attempts. Please try again later.',
}).middleware;

// GET /api/booking/happy-hours - Retrieve public Happy Hours promotion settings
router.get('/happy-hours', async (_req: Request, res: Response) => {
  try {
    const settings = await dbService.getHappyHoursSettings();
    return res.json({ success: true, data: settings });
  } catch (err: any) {
    console.error('Error fetching Happy Hours settings:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve Happy Hours settings.' });
  }
});

// GET /api/booking/resources - Retrieve all gaming resources with live status
router.get('/resources', async (req: Request, res: Response) => {
  try {
    const resources = await dbService.getResources();
    return res.json({ success: true, data: resources });
  } catch (err: any) {
    console.error('Error fetching resources:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve gaming resources.' });
  }
});

// GET /api/booking/games - Retrieve all available or public games from the library
router.get('/games', async (req: Request, res: Response) => {
  try {
    const category = req.query.category as string;
    const isAvailableQuery = req.query.isAvailable;
    const isAvailable = isAvailableQuery !== undefined ? isAvailableQuery === 'true' : undefined;
    const games = await dbService.getGames({ category, isAvailable });
    return res.json({ success: true, data: games });
  } catch (err: any) {
    console.error('Error fetching public games:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve games library.' });
  }
});

// GET /api/booking/availability - Query slot availability for a resource, date and duration
router.get('/availability', async (req: Request, res: Response) => {
  try {
    const resourceId = req.query.resourceId as string;
    const date = req.query.date as string; // YYYY-MM-DD
    const durationMinutes = parseInt(req.query.durationMinutes as string || '60', 10);

    if (!resourceId || !date) {
      return res.status(400).json({ success: false, error: 'resourceId and date are required.' });
    }

    const resource = await dbService.getResourceById(resourceId);
    if (!resource) {
      return res.status(404).json({ success: false, error: 'Gaming resource not found.' });
    }

    const now = getNowInKolkata();
    // Prevent past date check
    if (date < now.dateStr) {
      return res.status(400).json({ success: false, error: 'Cannot check availability for past dates.' });
    }

    const opHours = getOperatingHours(date);
    const existingBookings = await dbService.getBookings({ resourceId, date });
    const activeBookings = existingBookings.filter((b) => ['confirmed', 'active', 'pending'].includes(b.status));

    // Generate slots in 30-minute intervals from openMinutes up to closeMinutes - durationMinutes
    const slotStep = 30; // 30-min slot resolution
    const slots: TimeSlot[] = [];

    const isToday = date === now.dateStr;
    const currentMins = now.totalMinutes;

    for (let slotStart = opHours.openMinutes; slotStart + durationMinutes <= opHours.closeMinutes; slotStart += slotStep) {
      const slotEnd = slotStart + durationMinutes;
      const startTimeStr = minutesToTime(slotStart);
      const endTimeStr = minutesToTime(slotEnd);

      // Skip slots that have fully passed — a slot that starts at the current
      // minute is still bookable (player can sit down immediately).
      if (isToday && slotStart < currentMins) {
        slots.push({
          startTime: startTimeStr,
          endTime: endTimeStr,
          status: 'unavailable',
          reason: 'Slot time has passed',
        });
        continue;
      }

      // Check if resource is under maintenance
      if (resource.isMaintenance) {
        slots.push({
          startTime: startTimeStr,
          endTime: endTimeStr,
          status: 'unavailable',
          reason: resource.maintenanceReason || 'Station under maintenance',
        });
        continue;
      }

      // Check for overlapping bookings
      let isBooked = false;
      let isPlayingNow = false;
      let matchedBooking: Booking | null = null;

      for (const b of activeBookings) {
        const bStart = timeToMinutes(b.startTime);
        const bEnd = timeToMinutes(b.endTime);
        // If a booking ends at an irregular custom time (e.g. 14:45), block any customer slot
        // that overlaps up to the next customer 30-minute boundary (e.g. 15:00) so that 2:15, 2:30, 2:45
        // slots are blocked, leaving 3:00 PM as the next available customer slot.
        const effectiveEnd = Math.max(bEnd, Math.ceil(bEnd / 30) * 30);

        if (doIntervalsOverlap(slotStart, slotEnd, bStart, effectiveEnd)) {
          isBooked = true;
          matchedBooking = b;
          if (isToday && currentMins >= bStart && currentMins < bEnd) {
            isPlayingNow = true;
          }
          break;
        }
      }

      if (isBooked) {
        slots.push({
          startTime: startTimeStr,
          endTime: endTimeStr,
          status: isPlayingNow ? 'playing' : 'booked',
          bookingId: matchedBooking ? matchedBooking.id : undefined,
          reason: isPlayingNow ? 'Currently in play' : 'Reserved by another guest',
        });
      } else {
        slots.push({
          startTime: startTimeStr,
          endTime: endTimeStr,
          status: 'available',
        });
      }
    }

    return res.json({
      success: true,
      data: {
        resourceId,
        date,
        durationMinutes,
        operatingHours: {
          open: opHours.openTime,
          close: opHours.closeTime,
        },
        slots,
      },
    });
  } catch (err: any) {
    console.error('Error fetching availability:', err);
    return res.status(500).json({ success: false, error: 'Internal error checking slot availability.' });
  }
});

// POST /api/bookings - Create booking with strict conflict detection & rate limiting
router.post('/', bookingCreationLimiter, async (req: Request, res: Response) => {
  try {
    const body: CreateBookingRequest = req.body;

    // Validate fields
    if (!body.customerName || body.customerName.trim().length < 2) {
      return res.status(400).json({ success: false, error: 'Valid customer name is required (min 2 characters).' });
    }

    const cleanPhone = (body.phone || '').replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return res.status(400).json({ success: false, error: 'Valid 10-digit mobile number is required.' });
    }

    if (!body.resourceId || !body.date || !body.startTime) {
      return res.status(400).json({ success: false, error: 'resourceId, date, and startTime are required.' });
    }

    const resource = await dbService.getResourceById(body.resourceId);
    if (!resource) {
      return res.status(404).json({ success: false, error: 'Selected gaming resource does not exist.' });
    }

    const durationMinutes = body.durationMinutes || 60;
    const maxAllowedDuration = resource.maxDurationMinutes ? Math.max(resource.maxDurationMinutes, 360) : 360;
    if (durationMinutes < 30 || durationMinutes > maxAllowedDuration) {
      return res.status(400).json({
        success: false,
        error: `Booking duration must be between 30 and ${maxAllowedDuration} minutes (up to ${maxAllowedDuration / 60} hours).`,
      });
    }

    if (resource.isMaintenance) {
      return res.status(400).json({
        success: false,
        error: `This station is currently under maintenance (${resource.maintenanceReason || 'Equipment servicing'}).`,
      });
    }

    const numberOfPeople = body.numberOfPeople || 1;
    if (numberOfPeople < resource.playersCapacity.min || numberOfPeople > resource.playersCapacity.max) {
      return res.status(400).json({
        success: false,
        error: `Player count for ${resource.name} must be between ${resource.playersCapacity.min} and ${resource.playersCapacity.max}.`,
      });
    }

    const now = getNowInKolkata();
    if (body.date < now.dateStr) {
      return res.status(400).json({ success: false, error: 'Cannot book slots on a past date.' });
    }

    const startMins = timeToMinutes(body.startTime);
    const endMins = startMins + durationMinutes;
    const opHours = getOperatingHours(body.date);

    if (startMins < opHours.openMinutes || endMins > opHours.closeMinutes) {
      return res.status(400).json({
        success: false,
        error: `Selected time is outside operating hours (${opHours.openTime} – ${opHours.closeTime === '24:00' ? 'Midnight' : opHours.closeTime}).`,
      });
    }

    if (body.date === now.dateStr && startMins < now.totalMinutes) {
      return res.status(400).json({ success: false, error: 'Cannot book a time slot that has already passed.' });
    }

    const endTime = minutesToTime(endMins);

    // Calculate server-verified total amount (with Happy Hours evaluation)
    const happyHoursSettings = await dbService.getHappyHoursSettings();
    let totalAmount = 0;
    let originalPrice = 0;
    let discountAmount = 0;
    let discountReason: string | undefined = undefined;
    let discountType: 'percentage' | 'fixed' | 'none' = 'none';

    if (resource.category === 'pool') {
      const hhEval = evaluateHappyHours(
        'pool',
        durationMinutes,
        body.date,
        body.startTime,
        endTime,
        happyHoursSettings
      );
      totalAmount = hhEval.finalPrice;
      originalPrice = hhEval.regularPrice;
      if (hhEval.discountApplied) {
        discountAmount = hhEval.discountAmount;
        discountType = 'fixed';
        discountReason = hhEval.reason || 'Happy Hours Promotional Offer';
      }
    } else {
      totalAmount = calculateBookingPrice(
        resource.category,
        durationMinutes,
        numberOfPeople,
        resource.ratePerHour
      );
      originalPrice = totalAmount;
    }

    const bookingId = generateBookingId();
    const guestCode = await dbService.generateUniqueGuestCode();
    const floorLocation = resource.floorLocation || (resource.category === 'pool' ? '1st Floor' : 'Basement');
    const nowIso = new Date().toISOString();

    const newBooking: Booking = {
      id: bookingId,
      customerName: body.customerName.trim(),
      phone: cleanPhone.slice(-10),
      email: body.email ? body.email.trim() : undefined,
      resourceId: resource.id,
      resourceName: resource.name,
      category: resource.category,
      location: floorLocation,
      guestCode,
      checkInStatus: 'pending',
      date: body.date,
      startTime: body.startTime,
      endTime,
      durationMinutes,
      numberOfPeople,
      totalAmount,
      originalAmount: originalPrice,
      originalPrice,
      discountAmount: discountAmount > 0 ? discountAmount : undefined,
      discountType: discountAmount > 0 ? discountType : undefined,
      discountReason,
      status: 'confirmed',
      paymentStatus: (body.paymentStatus && ['paid', 'pending', 'unpaid'].includes(body.paymentStatus)) ? body.paymentStatus : 'unpaid',
      notes: body.notes ? body.notes.trim() : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      source: 'web',
      auditLogs: [
        {
          action: 'created',
          timestamp: nowIso,
          performedBy: 'system',
          details: `Booking created with Guest Code ${guestCode}`,
        },
      ],
    };

    // Execute atomic conflict check & insert
    const result = await dbService.createBooking(newBooking);

    if (!result.success) {
      return res.status(409).json({ success: false, error: result.error });
    }

    // Database insert confirmed! Dispatch real-time admin push notification asynchronously
    if (result.booking) {
      pushNotificationService.notifyNewBooking(result.booking).catch((err) => {
        console.error('Failed to dispatch booking push alert:', err?.message || err);
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Booking successfully confirmed!',
      data: result.booking,
    });
  } catch (err: any) {
    console.error('Error creating booking:', err);
    return res.status(500).json({ success: false, error: 'Failed to create booking. Please try again.' });
  }
});

// GET /api/bookings/lookup - Look up bookings by Booking ID or Phone number with rate limiting & privacy masking
router.get('/lookup', publicLookupLimiter, async (req: Request, res: Response) => {
  try {
    const query = (req.query.q as string || '').trim();
    if (!query) {
      return res.status(400).json({ success: false, error: 'Please provide a Booking ID or Phone Number.' });
    }

    const bookings = await dbService.findBookingsByPhoneOrId(query);
    if (bookings.length === 0) {
      return res.status(404).json({ success: false, error: 'No booking found matching your details.' });
    }

    // Mask phone number for public privacy
    const sanitized = bookings.map((b) => ({
      ...b,
      phone: b.phone.slice(0, 2) + '******' + b.phone.slice(-2),
      email: b.email ? b.email.replace(/(.{2})(.*)(@.*)/, '$1***$3') : undefined,
    }));

    return res.json({ success: true, data: sanitized });
  } catch (err: any) {
    console.error('Error looking up booking:', err);
    return res.status(500).json({ success: false, error: 'Lookup failed.' });
  }
});

// GET /api/bookings/:id - Get specific booking by ID (masks private customer PII for public requests)
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const booking = await dbService.getBookingById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, error: 'Booking not found.' });
    }

    // Check if requester has admin credentials
    const authHeader = req.headers['authorization'];
    const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const adminToken = (bearerToken || req.headers['x-admin-token'] || req.headers['x-admin-passcode']) as string;
    const isAdmin = adminToken ? (validateAdminSession(adminToken) || await dbService.verifyAdminPasscode(adminToken)) : false;

    if (!isAdmin) {
      // Mask PII for public access
      return res.json({
        success: true,
        data: {
          ...booking,
          phone: booking.phone.slice(0, 2) + '******' + booking.phone.slice(-2),
          email: booking.email ? booking.email.replace(/(.{2})(.*)(@.*)/, '$1***$3') : undefined,
        },
      });
    }

    return res.json({ success: true, data: booking });
  } catch (err: any) {
    console.error('Error fetching booking:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve booking.' });
  }
});

// POST /api/bookings/:id/extend - Extend active or upcoming booking
router.post('/:id/extend', async (req: Request, res: Response) => {
  try {
    const { additionalMinutes, paymentStatus, idempotencyKey, notes } = req.body as ExtendBookingRequest;
    if (!additionalMinutes || ![30, 60].includes(additionalMinutes)) {
      return res.status(400).json({ success: false, error: 'Extension must be either 30 or 60 minutes.' });
    }

    const result = await dbService.extendBooking(req.params.id, additionalMinutes, {
      paymentStatus,
      idempotencyKey,
      notes,
    });
    if (!result.success) {
      return res.status(409).json({ success: false, error: result.error });
    }

    return res.json({
      success: true,
      message: `Booking successfully extended by ${additionalMinutes} minutes!`,
      data: result.booking,
    });
  } catch (err: any) {
    console.error('Error extending booking:', err);
    return res.status(500).json({ success: false, error: 'Failed to process extension.' });
  }
});

// POST /api/bookings/:id/cancel - Cancel booking with rate limiting and protection
router.post('/:id/cancel', cancelBookingLimiter, async (req: Request, res: Response) => {
  try {
    const { reason, phone } = req.body || {};
    const booking = await dbService.getBookingById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, error: 'Booking not found.' });
    }

    // Verify authorization: either admin or matching phone
    const authHeader = req.headers['authorization'];
    const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const adminToken = (bearerToken || req.headers['x-admin-token'] || req.headers['x-admin-passcode']) as string;
    const isAdmin = adminToken ? (validateAdminSession(adminToken) || await dbService.verifyAdminPasscode(adminToken)) : false;

    if (!isAdmin && phone) {
      const cleanInput = String(phone).replace(/\D/g, '').slice(-10);
      const cleanBookingPhone = booking.phone.replace(/\D/g, '').slice(-10);
      if (cleanInput !== cleanBookingPhone) {
        return res.status(403).json({ success: false, error: 'Verification failed: Phone number does not match this booking.' });
      }
    }

    const result = await dbService.cancelBooking(req.params.id, reason);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    return res.json({
      success: true,
      message: 'Booking cancelled successfully.',
      data: result.booking,
    });
  } catch (err: any) {
    console.error('Error cancelling booking:', err);
    return res.status(500).json({ success: false, error: 'Failed to cancel booking.' });
  }
});

export default router;
