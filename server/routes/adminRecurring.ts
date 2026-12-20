import { Router, Request, Response } from 'express';
import { dbService } from '../db';
import { requireAdminAuth } from './admin';
import { RecurringScheduleStatus, DayOfWeek, RecurringFrequencyType } from '../types';
import { isValidPhoneNumber } from '../utils/phone';
import { timeToMinutes } from '../utils/timezone';
import { recurringBookingService } from '../services/recurringBookingService';

const router = Router();

// Require admin authentication for all routes in this router
router.use(requireAdminAuth);

/**
 * GET /api/admin/recurring-schedules
 * Fetch all recurring schedules with optional status filter ('active' | 'paused' | 'ended')
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const status = req.query.status as RecurringScheduleStatus | undefined;
    const schedules = await dbService.getRecurringSchedules(status);
    return res.json({
      success: true,
      data: schedules,
    });
  } catch (err: any) {
    console.error('Error fetching recurring schedules:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch recurring schedules.' });
  }
});

/**
 * POST /api/admin/recurring-schedules/generate
 * Manually trigger recurring booking generation
 */
router.post('/generate', async (req: Request, res: Response) => {
  try {
    const daysAhead = req.body.daysAhead ? Math.min(30, Math.max(1, Number(req.body.daysAhead))) : 14;
    const result = await recurringBookingService.triggerGeneration(daysAhead);
    return res.json({
      success: true,
      message: `Generated ${result.generatedCount} recurring bookings with ${result.conflictsCount} conflicts.`,
      data: result,
    });
  } catch (err: any) {
    console.error('Error triggering recurring generation:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate recurring bookings.' });
  }
});

/**
 * GET /api/admin/recurring-schedules/:id
 * Get single recurring schedule by ID with linked bookings
 */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await dbService.getRecurringScheduleById(id);
    if (!schedule) {
      return res.status(404).json({ success: false, error: 'Recurring schedule not found.' });
    }
    const bookings = await dbService.getRecurringScheduleLinkedBookings(id);
    return res.json({
      success: true,
      data: {
        ...schedule,
        linkedBookings: bookings,
      },
    });
  } catch (err: any) {
    console.error('Error fetching recurring schedule:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch recurring schedule.' });
  }
});

/**
 * POST /api/admin/recurring-schedules
 * Create a new regular customer recurring schedule
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    const {
      customerName,
      phone,
      resourceId,
      resourceName,
      startTime,
      endTime,
      frequency,
      selectedDays,
      startDate,
      endDate,
      agreedPrice,
      discountType,
      discountValue,
      discountAmount,
      notes,
    } = req.body;

    if (!customerName || !customerName.trim()) {
      return res.status(400).json({ success: false, error: 'Customer name is required.' });
    }

    if (!phone || !isValidPhoneNumber(phone)) {
      return res.status(400).json({ success: false, error: 'A valid customer phone number is required.' });
    }

    if (!resourceId) {
      return res.status(400).json({ success: false, error: 'Please select an equipment resource/unit.' });
    }

    if (!startTime || !endTime) {
      return res.status(400).json({ success: false, error: 'Start time and end time are required.' });
    }

    const startMins = timeToMinutes(startTime);
    const endMins = timeToMinutes(endTime);
    if (endMins <= startMins) {
      return res.status(400).json({ success: false, error: 'End time must be after start time.' });
    }
    const durationMinutes = endMins - startMins;

    const freq: RecurringFrequencyType = frequency === 'selected_days' || frequency === 'custom_weekly' ? frequency : 'daily';
    const days: DayOfWeek[] = Array.isArray(selectedDays) && selectedDays.length > 0
      ? selectedDays
      : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    if (!startDate) {
      return res.status(400).json({ success: false, error: 'Start date is required.' });
    }

    if (agreedPrice === undefined || isNaN(Number(agreedPrice)) || Number(agreedPrice) < 0) {
      return res.status(400).json({ success: false, error: 'A valid agreed price (>= 0) is required.' });
    }

    const created = await dbService.createRecurringSchedule({
      customerName: customerName.trim(),
      phone: phone.trim(),
      resourceId,
      resourceName,
      startTime,
      endTime,
      durationMinutes,
      frequency: freq,
      selectedDays: days,
      startDate,
      endDate: endDate || undefined,
      agreedPrice: Number(agreedPrice),
      discountType: discountType || 'none',
      discountValue: discountValue ? Number(discountValue) : 0,
      discountAmount: discountAmount ? Number(discountAmount) : 0,
      notes: notes ? notes.trim() : undefined,
      status: 'active',
    });

    return res.status(201).json({
      success: true,
      message: `Regular customer schedule created for ${created.customerName}. Upcoming bookings generated.`,
      data: created,
    });
  } catch (err: any) {
    console.error('Error creating recurring schedule:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Failed to create recurring schedule.' });
  }
});

/**
 * PUT /api/admin/recurring-schedules/:id
 * Update an existing recurring schedule (timing, resource, frequency, price, notes)
 */
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updates = req.body || {};

    if (updates.startTime && updates.endTime) {
      const startMins = timeToMinutes(updates.startTime);
      const endMins = timeToMinutes(updates.endTime);
      if (endMins <= startMins) {
        return res.status(400).json({ success: false, error: 'End time must be after start time.' });
      }
      updates.durationMinutes = endMins - startMins;
    }

    if (updates.phone && !isValidPhoneNumber(updates.phone)) {
      return res.status(400).json({ success: false, error: 'Invalid phone number format.' });
    }

    const applyToFuture = req.body.applyToFutureBookings !== false;
    const updated = await dbService.updateRecurringSchedule(id, updates, applyToFuture);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Recurring schedule not found.' });
    }

    return res.json({
      success: true,
      message: 'Recurring schedule updated successfully.',
      data: updated,
    });
  } catch (err: any) {
    console.error('Error updating recurring schedule:', err);
    return res.status(500).json({ success: false, error: 'Failed to update recurring schedule.' });
  }
});

/**
 * PATCH /api/admin/recurring-schedules/:id/status
 * Pause, resume, or end a schedule
 */
router.patch('/:id/status', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['active', 'paused', 'ended', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status. Must be "active", "paused", "ended", or "cancelled".' });
    }

    const updated = await dbService.setRecurringScheduleStatus(id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Recurring schedule not found.' });
    }

    return res.json({
      success: true,
      message: `Schedule ${status === 'active' ? 'resumed' : status === 'paused' ? 'paused' : 'cancelled'} successfully.`,
      data: updated,
    });
  } catch (err: any) {
    console.error('Error updating recurring schedule status:', err);
    return res.status(500).json({ success: false, error: 'Failed to change schedule status.' });
  }
});

/**
 * POST /api/admin/recurring-schedules/:id/occurrences/:date/action
 * Manage an individual occurrence: 'arrived' | 'not_coming' | 'skipped' | 'cancelled' | 'released'
 */
router.post('/:id/occurrences/:date/action', async (req: Request, res: Response) => {
  try {
    const { id, date } = req.params;
    const { action, notes } = req.body;

    if (!['arrived', 'not_coming', 'skipped', 'cancelled', 'released'].includes(action)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid action. Must be "arrived", "not_coming", "skipped", "cancelled", or "released".',
      });
    }

    const result = await dbService.recordRecurringOccurrenceAction(id, date, action, notes);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.message });
    }

    return res.json({
      success: true,
      alreadyCancelled: Boolean(result.alreadyCancelled),
      message: result.message,
      data: {
        booking: result.booking,
        schedule: result.schedule,
      },
    });
  } catch (err: any) {
    console.error('Error processing occurrence action:', err);
    return res.status(500).json({ success: false, error: 'Failed to process occurrence action.' });
  }
});

/**
 * DELETE /api/admin/recurring-schedules/:id
 * Permanently remove recurring schedule and cancel future uncompleted occurrences
 */
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = await dbService.deleteRecurringSchedule(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Recurring schedule not found.' });
    }

    return res.json({
      success: true,
      message: 'Recurring schedule deleted and future uncompleted slots released.',
    });
  } catch (err: any) {
    console.error('Error deleting recurring schedule:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete recurring schedule.' });
  }
});

export default router;
