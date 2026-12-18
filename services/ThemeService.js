const crypto = require('crypto');
const SettingsService = require('./SettingsService');

const MONTH_NAMES_SHORT = [
    'jan', 'feb', 'mrt', 'apr', 'mei', 'jun',
    'jul', 'aug', 'sep', 'okt', 'nov', 'dec'
];

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Registry of available visual themes.
 * Adding a new theme only requires adding an entry here along with its CSS/JS assets in /public.
 */
const THEME_REGISTRY = [
    {
        id: 'christmas',
        name: 'Kerstmis',
        description: 'Feestelijke kerstsfeer met vallende sneeuwvlokjes, sneeuwrandjes op kaarten en balken, kerstlichtjes en subtiele winterdetails op alle pagina\'s.',
        icon: 'bi-snow2',
        emoji: '🎄',
        previewColors: ['#c62828', '#1b5e20', '#d4af37', '#e8f4fc'],
        css: '/css/themes/christmas.css',
        js: '/js/themes/christmas.js',
        version: '1.3.2',
        bodyClass: 'theme-christmas',
        defaultSchedule: {
            startMonth: 12,
            startDay: 1,
            endMonth: 1,
            endDay: 6,
            repeatYearly: true,
            note: 'Kerstperiode'
        }
    }
];

function clampInt(value, min, max, fallback) {
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(Math.max(parsed, min), max);
}

function isValidIsoDate(str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
    const [year, month, day] = str.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
    );
}

function formatDateYmd(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

class ThemeService {
    constructor() {
        this.themes = THEME_REGISTRY;
        this.themeMap = new Map(THEME_REGISTRY.map(theme => [theme.id, theme]));
    }

    getAvailableThemes() {
        return this.themes.map(t => ({ ...t }));
    }

    getThemeById(id) {
        if (!id || typeof id !== 'string') return null;
        return this.themeMap.get(id.trim()) || null;
    }

    isValidMode(mode) {
        if (mode === 'auto' || mode === 'off') return true;
        return Boolean(this.getThemeById(mode));
    }

    normalizeSchedules(rawSchedules) {
        let list = rawSchedules;
        if (typeof rawSchedules === 'string') {
            try {
                list = JSON.parse(rawSchedules);
            } catch (err) {
                return [];
            }
        }
        if (!Array.isArray(list)) return [];

        const normalized = [];
        for (const item of list) {
            if (!item || typeof item !== 'object') continue;
            const theme = this.getThemeById(item.themeId);
            if (!theme) continue;

            const repeatYearly = item.repeatYearly !== false && item.repeatYearly !== 'false';
            const enabled = item.enabled !== false && item.enabled !== 'false';
            const note = typeof item.note === 'string' ? item.note.trim().slice(0, 80) : '';
            const id = (typeof item.id === 'string' && item.id.trim())
                ? item.id.trim().slice(0, 64)
                : `sched_${crypto.randomBytes(6).toString('hex')}`;

            if (repeatYearly) {
                const startMonth = clampInt(item.startMonth, 1, 12, theme.defaultSchedule?.startMonth || 12);
                const endMonth = clampInt(item.endMonth, 1, 12, theme.defaultSchedule?.endMonth || 1);
                const startDay = clampInt(item.startDay, 1, DAYS_IN_MONTH[startMonth - 1], theme.defaultSchedule?.startDay || 1);
                const endDay = clampInt(item.endDay, 1, DAYS_IN_MONTH[endMonth - 1], theme.defaultSchedule?.endDay || 6);

                normalized.push({
                    id,
                    themeId: theme.id,
                    enabled,
                    repeatYearly: true,
                    startMonth,
                    startDay,
                    endMonth,
                    endDay,
                    startDate: null,
                    endDate: null,
                    note
                });
            } else {
                const startDate = isValidIsoDate(item.startDate) ? item.startDate : null;
                const endDate = isValidIsoDate(item.endDate) ? item.endDate : null;
                if (!startDate || !endDate) continue;

                const [orderedStart, orderedEnd] = startDate <= endDate
                    ? [startDate, endDate]
                    : [endDate, startDate];

                const [, sm, sd] = orderedStart.split('-').map(Number);
                const [, em, ed] = orderedEnd.split('-').map(Number);

                normalized.push({
                    id,
                    themeId: theme.id,
                    enabled,
                    repeatYearly: false,
                    startMonth: sm,
                    startDay: sd,
                    endMonth: em,
                    endDay: ed,
                    startDate: orderedStart,
                    endDate: orderedEnd,
                    note
                });
            }
        }

        return normalized;
    }

    getSchedules() {
        const raw = SettingsService.get('theme_schedules');
        return this.normalizeSchedules(raw);
    }

    isScheduleActiveOnDate(schedule, date = new Date()) {
        if (!schedule || !schedule.enabled) return false;
        if (!this.getThemeById(schedule.themeId)) return false;

        if (schedule.repeatYearly) {
            const currentCode = (date.getMonth() + 1) * 100 + date.getDate();
            const startCode = schedule.startMonth * 100 + schedule.startDay;
            const endCode = schedule.endMonth * 100 + schedule.endDay;

            if (startCode <= endCode) {
                return currentCode >= startCode && currentCode <= endCode;
            }
            // Year-wrapping period (e.g., Dec 1 -> Jan 6)
            return currentCode >= startCode || currentCode <= endCode;
        }

        if (!schedule.startDate || !schedule.endDate) return false;
        const todayStr = formatDateYmd(date);
        return todayStr >= schedule.startDate && todayStr <= schedule.endDate;
    }

    formatSchedulePeriod(schedule) {
        if (!schedule) return '';
        if (schedule.repeatYearly) {
            const startM = MONTH_NAMES_SHORT[(schedule.startMonth || 1) - 1] || '';
            const endM = MONTH_NAMES_SHORT[(schedule.endMonth || 1) - 1] || '';
            return `${schedule.startDay} ${startM} t.e.m. ${schedule.endDay} ${endM}`;
        }
        if (schedule.startDate && schedule.endDate) {
            const fmt = (iso) => {
                const [y, m, d] = iso.split('-').map(Number);
                return `${d} ${MONTH_NAMES_SHORT[m - 1] || ''} ${y}`;
            };
            return `${fmt(schedule.startDate)} t.e.m. ${fmt(schedule.endDate)}`;
        }
        return '';
    }

    getActiveThemeInfo(req = null, date = new Date()) {
        // Allow logged-in admins to preview a theme safely via ?previewTheme=<id|off>
        if (req && req.query && typeof req.query.previewTheme === 'string' && req.user && req.user.role === 'admin') {
            const previewId = req.query.previewTheme.trim();
            if (previewId === 'off' || previewId === 'none') {
                return { theme: null, source: 'preview_off', schedule: null };
            }
            const previewTheme = this.getThemeById(previewId);
            if (previewTheme) {
                return { theme: previewTheme, source: 'preview', schedule: null };
            }
        }

        const mode = SettingsService.get('theme_mode') || 'auto';

        if (mode === 'off') {
            return { theme: null, source: 'off', schedule: null };
        }

        if (mode !== 'auto') {
            const manualTheme = this.getThemeById(mode);
            if (manualTheme) {
                return { theme: manualTheme, source: 'manual', schedule: null };
            }
        }

        // Auto mode: evaluate active schedules
        const schedules = this.getSchedules();
        for (const schedule of schedules) {
            if (this.isScheduleActiveOnDate(schedule, date)) {
                const scheduledTheme = this.getThemeById(schedule.themeId);
                if (scheduledTheme) {
                    return {
                        theme: scheduledTheme,
                        source: 'schedule',
                        schedule: {
                            ...schedule,
                            formattedPeriod: this.formatSchedulePeriod(schedule)
                        }
                    };
                }
            }
        }

        return { theme: null, source: 'none', schedule: null };
    }

    getActiveTheme(req = null, date = new Date()) {
        return this.getActiveThemeInfo(req, date).theme;
    }
}

module.exports = new ThemeService();
