const { PageContent, Leader, Event, Registration, User, Post, Comment, PostResponse, FeedGroup, UserGroupAccess, SystemState, CustomPage, Game, KampboekjeEntry, sequelize } = require('../models');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const NotificationService = require('../services/NotificationService');
const PeriodService = require('../services/PeriodService');
const PhoneService = require('../services/PhoneService');
const ImageCleanupService = require('../services/ImageCleanupService');
const { sendMail } = require('../config/mailer');

const SettingsService = require('../services/SettingsService');
const ThemeService = require('../services/ThemeService');
const PrivacyNoticeService = require('../services/PrivacyNoticeService');

const DEFAULT_REGISTER_FORM_CONFIG = {
    labels: {
        roleLabel: 'Ik schrijf in als:',
        roleLid: 'Lid',
        roleLeiding: 'Leiding',
        firstName: 'Voornaam',
        firstNamePlaceholder: 'Bijv. Pluk',
        lastName: 'Achternaam',
        lastNamePlaceholder: 'Bijv. Van De Petteflet',
        birthdate: 'Geboortedatum',
        emailLid: 'Email Ouders',
        secondEmailLid: 'Tweede Email Ouders (Optioneel)',
        emailLeiding: 'Email',
        emailPlaceholder: 'email@voorbeeld.be',
        secondEmailPlaceholder: 'tweede-ouder@voorbeeld.be',
        phoneLid: 'Telefoon Ouders',
        secondPhoneLid: 'Tweede Telefoon Ouders (Optioneel)',
        phoneLeiding: 'Telefoon',
        phonePlaceholder: '0470 00 00 00',
        secondPhonePlaceholder: '0470 00 00 00',
        addSecondParentBtn: '+ Tweede ouder / contactpersoon toevoegen (optioneel)',
        secondParentSectionTitle: 'Gegevens Tweede Ouder / Voogd (Optioneel)',
        parentsNames: 'Namen Ouders/Voogd',
        parentsNamesPlaceholder: 'Bijv. Jan Klaassen en Marie Klaassen',
        memberPhone: 'GSM Nummer Lid (Optioneel)',
        memberPhonePlaceholder: '0475 00 00 00',
        photoPermissionLabel: "Mogen er foto's genomen en gepubliceerd worden van het lid?",
        photoYes: 'Ja, tuurlijk!',
        photoNo: 'Liever niet',
        groupLabel: 'Groep',
        groupPlaceholder: 'Kies een groep...',
        paymentLabel: 'Hoe wens je te betalen?',
        paymentOption1: 'Met QR code op de startdag',
        paymentOption2: 'Via overschrijving naar het rekeningnummer dat op de volgende pagina getoond wordt',
        medicalInfoLabel: 'Extra Info (Allergieën, medische info, etc.)',
        medicalInfoPlaceholder: 'Zijn er zaken waar we rekening mee moeten houden?',
        submitButton: 'Nu Inschrijven!'
    },
    customQuestions: []
};
const BUILT_IN_PAGES = [
    { name: 'Home', path: '/home', editPath: '/home?edit=1', slug: 'home' },
    { name: 'Praktisch', path: '/praktisch', editPath: '/praktisch?edit=1', slug: 'practical' },
    { name: 'Afdelingen', path: '/afdelingen', editPath: '/afdelingen?edit=1', slug: 'departments' },
    { name: 'Leiding', path: '/leiding', editPath: '/admin/leaders', slug: 'leaders' },
    { name: 'Kalender', path: '/kalender', editPath: '/admin/events', slug: 'kalender' },
    { name: 'T-Shirts', path: '/t-shirts', editPath: '/t-shirts?edit=1', slug: 'shirts' },
    { name: 'Inschrijven', path: '/inschrijven', editPath: '/inschrijven?edit=1', slug: 'register' },
    { name: 'Contact', path: '/contact', editPath: '/contact?edit=1', slug: 'contact' }
];

const PUBLIC_PAGE_REDIRECTS = {
    home: '/home',
    practical: '/praktisch',
    departments: '/afdelingen',
    shirts: '/t-shirts',
    register: '/inschrijven',
    contact: '/contact'
};

exports.getDashboard = (req, res) => {
    res.render('admin/dashboard', { title: 'Admin Dashboard', user: req.user });
};

exports.getPages = async (req, res) => {
    try {
        const customPages = await CustomPage.findAll({
            include: [{ model: User, as: 'creator', attributes: ['username'] }],
            order: [['createdAt', 'DESC']]
        });

        const settings = SettingsService.getAll();
        const hiddenPages = (settings.hidden_nav_pages || '').split(',').map(p => p.trim()).filter(p => p);

        const builtInPages = BUILT_IN_PAGES.map(page => ({
            ...page,
            isHidden: hiddenPages.includes(page.path)
        }));

        res.render('admin/pages', { 
            title: 'Pagina Beheer', 
            user: req.user,
            builtInPages,
            customPages
        });
    } catch (error) {
        console.error('Error fetching pages:', error);
        res.redirect('/admin?error=Kon pagina\'s niet ophalen');
    }
};

exports.togglePage = async (req, res) => {
    try {
        const { path: pagePath, action } = req.body;
        const settings = SettingsService.getAll();
        let hiddenPages = (settings.hidden_nav_pages || '').split(',').map(p => p.trim()).filter(p => p);

        if (action === 'hide') {
            if (!hiddenPages.includes(pagePath)) {
                hiddenPages.push(pagePath);
            }
        } else {
            hiddenPages = hiddenPages.filter(p => p !== pagePath);
        }

        await SettingsService.set('hidden_nav_pages', hiddenPages.join(', '));
        res.redirect('/admin/pages?success=Pagina zichtbaarheid bijgewerkt');
    } catch (error) {
        console.error('Error toggling page:', error);
        res.redirect('/admin/pages?error=Kon pagina zichtbaarheid niet bijwerken');
    }
};

exports.getSettings = async (req, res) => {
    const schedules = ThemeService.getSchedules().map(s => ({
        ...s,
        formattedPeriod: ThemeService.formatSchedulePeriod(s),
        isActiveToday: ThemeService.isScheduleActiveOnDate(s)
    }));
    res.render('admin/settings', { 
        title: 'Site Instellingen', 
        user: req.user,
        settings: SettingsService.getAll(),
        privacyNotice: PrivacyNoticeService.getInfo(),
        themes: ThemeService.getAvailableThemes(),
        themeSchedules: schedules,
        effectiveThemeInfo: ThemeService.getActiveThemeInfo(null),
        previewThemeInfo: ThemeService.getActiveThemeInfo(req)
    });
};

exports.postSettings = async (req, res) => {
    try {
        const requestedThemeMode = typeof req.body.theme_mode === 'string' ? req.body.theme_mode.trim() : 'auto';
        const themeMode = ThemeService.isValidMode(requestedThemeMode) ? requestedThemeMode : 'auto';
        const normalizedSchedules = ThemeService.normalizeSchedules(req.body.theme_schedules || '[]');

        const settings = {
            disable_contact_form: req.body.disable_contact_form === 'on',
            show_games_to_all: req.body.show_games_to_all === 'on',
            move_menu_to_dashboard: req.body.move_menu_to_dashboard === 'on',
            enable_public_registrations_view: req.body.enable_public_registrations_view === 'on',
            allow_all_forms_access: req.body.allow_all_forms_access === 'on',
            disable_quote_of_the_month: req.body.disable_quote_of_the_month === 'on',
            theme_color_primary: req.body.theme_color_primary,
            theme_color_secondary: req.body.theme_color_secondary,
            theme_color_accent: req.body.theme_color_accent,
            theme_color_neutral: req.body.theme_color_neutral,
            theme_color_bg: req.body.theme_color_bg,
            theme_color_text: req.body.theme_color_text,
            theme_mode: themeMode,
            theme_schedules: JSON.stringify(normalizedSchedules),
            first_login_message: req.body.first_login_message || ''
        };

        await SettingsService.setMany(settings);
        res.redirect('/admin/settings?success=Instellingen succesvol bijgewerkt');
    } catch (error) {
        console.error('Error saving settings:', error);
        res.redirect('/admin/settings?error=Kon instellingen niet opslaan');
    }
};

exports.resetSettings = async (req, res) => {
    try {
        await SettingsService.reset();
        res.redirect('/admin/settings?success=Instellingen hersteld naar standaardwaarden');
    } catch (error) {
        console.error('Error resetting settings:', error);
        res.redirect('/admin/settings?error=Kon instellingen niet herstellen');
    }
};

exports.postPrivacyNotice = async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.redirect('/admin/settings?error=' + encodeURIComponent('Selecteer een PDF-bestand om te uploaden.'));
        }
        PrivacyNoticeService.saveCustomPdf(req.file.buffer);
        res.redirect('/admin/settings?success=' + encodeURIComponent('Privacyverklaring succesvol bijgewerkt!'));
    } catch (error) {
        console.error('Error updating privacy notice:', error);
        res.redirect('/admin/settings?error=' + encodeURIComponent(error.message || 'Kon de privacyverklaring niet bijwerken.'));
    }
};

exports.resetPrivacyNotice = async (req, res) => {
    try {
        const removed = PrivacyNoticeService.resetToDefault();
        if (removed) {
            return res.redirect('/admin/settings?success=' + encodeURIComponent('Standaard privacyverklaring hersteld.'));
        }
        res.redirect('/admin/settings?success=' + encodeURIComponent('De standaard privacyverklaring was al actief.'));
    } catch (error) {
        console.error('Error resetting privacy notice:', error);
        res.redirect('/admin/settings?error=' + encodeURIComponent('Kon de standaard privacyverklaring niet herstellen.'));
    }
};

exports.getEditPage = async (req, res) => {
    const slug = req.params.page;

    if (PUBLIC_PAGE_REDIRECTS[slug] && req.query.classic !== '1') {
        const queryParams = new URLSearchParams();
        queryParams.set('edit', '1');
        if (req.query.success) queryParams.set('success', req.query.success);
        if (req.query.error) queryParams.set('error', req.query.error);
        return res.redirect(`${PUBLIC_PAGE_REDIRECTS[slug]}?${queryParams.toString()}`);
    }

    const contents = await PageContent.findAll({ where: { slug } });
    const contentMap = {};
    contents.forEach(c => contentMap[c.section_key] = c);
    
    let formConfig = null;
    if (slug === 'register') {
        try {
            const state = await SystemState.findOne({ where: { key: 'register_form_config' } });
            if (state && state.value) {
                const saved = JSON.parse(state.value);
                // Merge with defaults to ensure all keys exist
                formConfig = {
                    labels: { ...DEFAULT_REGISTER_FORM_CONFIG.labels, ...(saved.labels || {}) },
                    customQuestions: saved.customQuestions || []
                };
            } else {
                formConfig = JSON.parse(JSON.stringify(DEFAULT_REGISTER_FORM_CONFIG));
            }
        } catch (e) {
            console.error('Error loading register form config:', e);
            formConfig = JSON.parse(JSON.stringify(DEFAULT_REGISTER_FORM_CONFIG));
        }
    }

    res.render('admin/edit_page', { 
        title: `Bewerk ${slug}`, 
        slug, 
        contentMap, 
        user: req.user,
        formConfig,
        success: req.query.success,
        error: req.query.error
    });
};

exports.postEditPage = async (req, res) => {
    const slug = req.params.page;

    const existingRows = await PageContent.findAll({ where: { slug } });
    const oldImagePaths = ImageCleanupService.extractImagePaths(existingRows.map(r => r.content));
    
    // Gather all uploaded files (from upload.any() or upload.single())
    const uploadedFiles = [];
    if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        uploadedFiles.push(...req.files);
    } else if (req.file) {
        uploadedFiles.push(req.file);
    }

    // Set of keys that received an uploaded file
    const fileKeys = new Set(uploadedFiles.map(f => (f.fieldname === 'image' ? (req.body.image_key || 'hero_image') : f.fieldname)));

    // Handle text fields
    for (const key in req.body) {
        if (key === 'image_key' || key === 'formConfigJson' || key === '_csrf') continue;
        const val = req.body[key];
        if (typeof val === 'object' && val !== null) continue;

        let contentVal = typeof val === 'string' ? val : String(val ?? '');
        // If rich text content only contains empty HTML tags, treat it as empty
        if (typeof val === 'string' && !/<(img|iframe|video|audio|svg|canvas)\b/i.test(val) && val.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length === 0) {
            contentVal = '';
        }

        // If field is an image URL fallback (e.g. any key ending with _url)
        if (key.endsWith('_url')) {
            const targetKey = key.replace(/_url$/, '');
            // Skip overwriting target or *_url when a new file was uploaded for targetKey
            if (fileKeys.has(targetKey)) continue;

            if (contentVal) {
                const existingTarget = await PageContent.findOne({ where: { slug, section_key: targetKey }, order: [['id', 'DESC']] });
                if (existingTarget) {
                    existingTarget.content = contentVal;
                    await existingTarget.save();
                } else {
                    await PageContent.create({ slug, section_key: targetKey, content: contentVal });
                }
            }
        }

        const existing = await PageContent.findOne({ where: { slug, section_key: key }, order: [['id', 'DESC']] });
        if (existing) {
            existing.content = contentVal;
            await existing.save();
        } else {
            await PageContent.create({ slug, section_key: key, content: contentVal });
        }
    }

    // Handle Image Uploads
    for (const file of uploadedFiles) {
        const imageKey = (file.fieldname === 'image') ? (req.body.image_key || 'hero_image') : file.fieldname;
        const newImageUrl = `/uploads/${file.filename}`;
        const existingImage = await PageContent.findOne({ where: { slug, section_key: imageKey }, order: [['id', 'DESC']] });
        if (existingImage) {
            existingImage.content = newImageUrl;
            await existingImage.save();
        } else {
            await PageContent.create({ slug, section_key: imageKey, content: newImageUrl });
        }

        const existingUrlRow = await PageContent.findOne({ where: { slug, section_key: `${imageKey}_url` }, order: [['id', 'DESC']] });
        if (existingUrlRow) {
            existingUrlRow.content = newImageUrl;
            await existingUrlRow.save();
        }
    }

    const updatedRows = await PageContent.findAll({ where: { slug } });
    await ImageCleanupService.cleanupRemovedImages(oldImagePaths, updatedRows.map(r => r.content));
    
    if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json')) || req.body._ajax === '1' || req.query.ajax === '1') {
        return res.json({ success: true, message: 'Pagina succesvol bijgewerkt!' });
    }

    if (PUBLIC_PAGE_REDIRECTS[slug] && req.query.classic !== '1') {
        return res.redirect(`${PUBLIC_PAGE_REDIRECTS[slug]}?edit=1&success=${encodeURIComponent('Pagina succesvol bijgewerkt!')}`);
    }

    res.redirect(`/admin/page/${slug}?success=${encodeURIComponent('Pagina succesvol bijgewerkt!')}`);
};

exports.postRegisterFormConfig = async (req, res) => {
    try {
        const { formConfigJson } = req.body;
        if (!formConfigJson) {
            return res.redirect('/admin/page/register?error=' + encodeURIComponent('Geen formulier configuratie ontvangen.'));
        }

        let parsed;
        try {
            parsed = JSON.parse(formConfigJson);
        } catch (e) {
            return res.redirect('/admin/page/register?error=' + encodeURIComponent('Ongeldige JSON configuratie.'));
        }

        // Validate and sanitize
        const config = {
            labels: { ...DEFAULT_REGISTER_FORM_CONFIG.labels, ...(parsed.labels || {}) },
            customQuestions: []
        };

        // Validate custom questions
        if (Array.isArray(parsed.customQuestions)) {
            config.customQuestions = parsed.customQuestions
                .filter(q => q && typeof q.label === 'string' && q.label.trim())
                .map(q => ({
                    id: q.id || ('cq_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5)),
                    label: q.label.trim(),
                    type: ['text', 'textarea', 'radio'].includes(q.type) ? q.type : 'text',
                    required: !!q.required,
                    placeholder: (q.placeholder || '').trim()
                }));
        }

        await SystemState.upsert({
            key: 'register_form_config',
            value: JSON.stringify(config)
        });

        res.redirect('/admin/page/register?success=' + encodeURIComponent('Formulier configuratie opgeslagen!'));
    } catch (error) {
        console.error('Error saving register form config:', error);
        res.redirect('/admin/page/register?error=' + encodeURIComponent('Kon formulier configuratie niet opslaan.'));
    }
};

const getLeaderGroupOrderLiteral = () => sequelize.literal(`CASE LOWER(TRIM("Leader"."group"))
    WHEN 'ribbel' THEN 1
    WHEN 'ribbels' THEN 1
    WHEN 'speelclub' THEN 2
    WHEN 'speelclubbers' THEN 2
    WHEN 'rakwi' THEN 3
    WHEN 'rakwis' THEN 3
    WHEN 'rakwi''s' THEN 3
    WHEN 'tito' THEN 4
    WHEN 'titos' THEN 4
    WHEN 'tito''s' THEN 4
    WHEN 'keti' THEN 5
    WHEN 'ketis' THEN 5
    WHEN 'keti''s' THEN 5
    WHEN 'aspi' THEN 6
    WHEN 'aspis' THEN 6
    WHEN 'aspi''s' THEN 6
    WHEN 'hoofdleiding' THEN 7
    ELSE 8
END`);

exports.getLeaders = async (req, res) => {
    const leaders = await Leader.findAll({
        order: [
            [getLeaderGroupOrderLiteral(), 'ASC'],
            ['is_head_leader', 'DESC'],
            ['name', 'ASC']
        ]
    });
    res.render('admin/leaders', { title: 'Beheer Leiding', leaders, user: req.user });
};

exports.postLeader = async (req, res) => {
    try {
        const { name, group, years_active, study, extra_info, birth_date, phone_number } = req.body;
        const is_head_leader = req.body.is_head_leader === 'on' || req.body.is_head_leader === 'true' || req.body.is_head_leader === true;
        const image = req.file ? `/uploads/${req.file.filename}` : null;
        await Leader.create({
            name,
            group,
            years_active: years_active || 1,
            study,
            extra_info,
            image,
            birth_date: birth_date || null,
            is_head_leader,
            phone_number: phone_number || null
        });
        res.redirect('/admin/leaders?success=' + encodeURIComponent(`Leiding "${name}" succesvol toegevoegd!`));
    } catch (error) {
        console.error('Error creating leader:', error);
        if (req.file) {
            await ImageCleanupService.deleteImagesIfUnused(`/uploads/${req.file.filename}`);
        }
        res.redirect('/admin/leaders?error=Kon leiding niet aanmaken');
    }
};

exports.getEditLeader = async (req, res) => {
    const leader = await Leader.findByPk(req.params.id);
    if (!leader) {
        return res.redirect('/admin/leaders');
    }
    res.render('admin/edit_leader', { title: 'Bewerk Leiding', leader, user: req.user });
};

exports.updateLeader = async (req, res) => {
    try {
        const { name, group, years_active, study, extra_info, birth_date, phone_number } = req.body;
        const is_head_leader = req.body.is_head_leader === 'on' || req.body.is_head_leader === 'true' || req.body.is_head_leader === true;
        const leader = await Leader.findByPk(req.params.id);
        if (!leader) {
            if (req.file) {
                await ImageCleanupService.deleteImagesIfUnused(`/uploads/${req.file.filename}`);
            }
            return res.redirect('/admin/leaders?error=Leiding niet gevonden');
        }
        const oldImage = leader.image;
        let image = leader.image;
        if (req.file) {
            image = `/uploads/${req.file.filename}`;
        }
        await leader.update({
            name,
            group,
            years_active: years_active || 1,
            study,
            extra_info,
            image,
            birth_date: birth_date || null,
            is_head_leader,
            phone_number: phone_number || null
        });
        if (req.file && oldImage && oldImage !== image) {
            await ImageCleanupService.deleteImagesIfUnused(oldImage);
        }
        res.redirect('/admin/leaders?success=' + encodeURIComponent(`Gegevens van "${name || 'leiding'}" bijgewerkt!`));
    } catch (error) {
        console.error('Error updating leader:', error);
        if (req.file) {
            await ImageCleanupService.deleteImagesIfUnused(`/uploads/${req.file.filename}`);
        }
        res.redirect('/admin/leaders?error=Kon leiding niet bijwerken');
    }
};

exports.deleteLeader = async (req, res) => {
    try {
        const leader = await Leader.findByPk(req.params.id);
        if (leader) {
            const oldImage = leader.image;
            await leader.destroy();
            if (oldImage) {
                await ImageCleanupService.deleteImagesIfUnused(oldImage);
            }
        }
        res.redirect('/admin/leaders?success=' + encodeURIComponent('Leiding verwijderd.'));
    } catch (error) {
        console.error('Error deleting leader:', error);
        res.redirect('/admin/leaders?error=Kon leiding niet verwijderen');
    }
};

const getSafeEventRedirect = (req, message, isError = false) => {
    const rawReturnTo = (req.body && req.body.returnTo) || (req.query && req.query.returnTo) || '';
    let baseTarget = '/admin/events';
    if (typeof rawReturnTo === 'string' && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//')) {
        baseTarget = rawReturnTo;
    }
    try {
        const parsed = new URL(baseTarget, 'http://localhost');
        parsed.searchParams.delete('success');
        parsed.searchParams.delete('error');
        if (message) {
            parsed.searchParams.set(isError ? 'error' : 'success', message);
        }
        const search = parsed.search;
        return `${parsed.pathname}${search}${parsed.hash}`;
    } catch (e) {
        if (!message) return '/admin/events';
        return `/admin/events?${isError ? 'error' : 'success'}=${encodeURIComponent(message)}`;
    }
};

const resolveEventVisibility = (body) => {
    if (body && body.visibilityMode) {
        if (body.visibilityMode === 'private') {
            return { isPrivate: true, showOnPublicPage: false };
        }
        if (body.visibilityMode === 'public_home') {
            return { isPrivate: false, showOnPublicPage: true };
        }
        if (body.visibilityMode === 'public') {
            return { isPrivate: false, showOnPublicPage: false };
        }
    }
    const isPrivate = body.isPrivate === 'on' || body.isPrivate === 'true' || body.isPrivate === true;
    const showOnPublicPage = (body.showOnPublicPage === 'on' || body.showOnPublicPage === 'true' || body.showOnPublicPage === true) && !isPrivate;
    return { isPrivate, showOnPublicPage };
};

exports.getEvents = async (req, res) => {
    const allEvents = await Event.findAll({ order: [['date', 'ASC']] });
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 3);
    cutoff.setHours(0, 0, 0, 0);

    const upcomingEvents = [];
    const recentPastEvents = [];
    const archivedEvents = [];

    allEvents.forEach(event => {
        const endOrDate = event.endDate || event.date;
        const referenceDate = new Date(`${endOrDate}T00:00:00`);
        if (event.isArchived || referenceDate < cutoff) {
            archivedEvents.push(event);
        } else if (endOrDate >= todayStr) {
            upcomingEvents.push(event);
        } else {
            recentPastEvents.push(event);
        }
    });

    // Upcoming events sorted soonest first (ASC), recent past events newest first (DESC)
    upcomingEvents.sort((a, b) => a.date.localeCompare(b.date));
    recentPastEvents.sort((a, b) => b.date.localeCompare(a.date));
    archivedEvents.sort((a, b) => b.date.localeCompare(a.date));

    const activeEvents = [...upcomingEvents, ...recentPastEvents];

    res.render('admin/events', {
        title: 'Beheer Kalender',
        activeEvents,
        upcomingEvents,
        recentPastEvents,
        archivedEvents,
        todayStr,
        user: req.user
    });
};

exports.archiveEvent = async (req, res) => {
    try {
        const event = await Event.findByPk(req.params.id);
        if (event) {
            await event.update({ isArchived: true });
        }
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.json({ success: true, isArchived: true });
        }
        res.redirect(getSafeEventRedirect(req, 'Activiteit gearchiveerd.'));
    } catch (error) {
        console.error('Error archiving event:', error);
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.status(500).json({ success: false, error: 'Kon evenement niet archiveren' });
        }
        res.redirect(getSafeEventRedirect(req, 'Kon evenement niet archiveren', true));
    }
};

exports.unarchiveEvent = async (req, res) => {
    try {
        const event = await Event.findByPk(req.params.id);
        if (event) {
            await event.update({ isArchived: false });
        }
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.json({ success: true, isArchived: false });
        }
        res.redirect(getSafeEventRedirect(req, 'Activiteit hersteld uit het archief.'));
    } catch (error) {
        console.error('Error unarchiving event:', error);
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.status(500).json({ success: false, error: 'Kon evenement niet dearchiveren' });
        }
        res.redirect(getSafeEventRedirect(req, 'Kon evenement niet dearchiveren', true));
    }
};

exports.postEvent = async (req, res) => {
    try {
        const { title, date, endDate, startTime, endTime, description } = req.body;
        const { isPrivate, showOnPublicPage } = resolveEventVisibility(req.body);
        // If endDate is empty string, set it to null
        const finalEndDate = endDate && endDate.trim() !== '' ? endDate : null;
        const finalStartTime = startTime && startTime.trim() !== '' ? startTime : null;
        const finalEndTime = endTime && endTime.trim() !== '' ? endTime : null;

        let attachments = req.files ? req.files.map(f => ({
            name: f.originalname,
            path: `/uploads/${f.filename}`
        })) : [];

        if (req.body.existingAttachments) {
            const carriedOver = Array.isArray(req.body.existingAttachments)
                ? req.body.existingAttachments.map(a => JSON.parse(a))
                : [JSON.parse(req.body.existingAttachments)];
            attachments = [...carriedOver, ...attachments];
        }

        await Event.create({ 
            title, 
            date, 
            endDate: finalEndDate, 
            startTime: finalStartTime, 
            endTime: finalEndTime, 
            description, 
            isPrivate,
            showOnPublicPage,
            attachments: JSON.stringify(attachments)
        });
        res.redirect(getSafeEventRedirect(req, 'Activiteit succesvol toegevoegd!'));
    } catch (error) {
        console.error('Error creating event:', error);
        if (req.files && req.files.length > 0) {
            await ImageCleanupService.deleteImagesIfUnused(req.files.map(f => `/uploads/${f.filename}`));
        }
        res.redirect(getSafeEventRedirect(req, 'Kon evenement niet aanmaken', true));
    }
};

exports.updateEvent = async (req, res) => {
    try {
        const { title, date, endDate, startTime, endTime, description, existingAttachments } = req.body;
        const { isPrivate, showOnPublicPage } = resolveEventVisibility(req.body);
        const finalEndDate = endDate && endDate.trim() !== '' ? endDate : null;
        const finalStartTime = startTime && startTime.trim() !== '' ? startTime : null;
        const finalEndTime = endTime && endTime.trim() !== '' ? endTime : null;
        
        const event = await Event.findByPk(req.params.id);
        if (!event) {
            if (req.files && req.files.length > 0) {
                await ImageCleanupService.deleteImagesIfUnused(req.files.map(f => `/uploads/${f.filename}`));
            }
            return res.redirect(getSafeEventRedirect(req, 'Activiteit niet gevonden', true));
        }

        const oldSources = [event.description, event.attachments];
        let attachments = [];
        if (existingAttachments) {
            attachments = Array.isArray(existingAttachments) 
                ? existingAttachments.map(a => JSON.parse(a))
                : [JSON.parse(existingAttachments)];
        }

        if (req.files && req.files.length > 0) {
            const newAttachments = req.files.map(f => ({
                name: f.originalname,
                path: `/uploads/${f.filename}`
            }));
            attachments = [...attachments, ...newAttachments];
        }

        await event.update({ 
            title, 
            date, 
            endDate: finalEndDate, 
            startTime: finalStartTime, 
            endTime: finalEndTime, 
            description, 
            isPrivate,
            showOnPublicPage,
            attachments: JSON.stringify(attachments)
        });

        await ImageCleanupService.cleanupRemovedImages(oldSources, [event.description, event.attachments]);

        res.redirect(getSafeEventRedirect(req, 'Activiteit succesvol bijgewerkt!'));
    } catch (error) {
        console.error('Error updating event:', error);
        if (req.files && req.files.length > 0) {
            await ImageCleanupService.deleteImagesIfUnused(req.files.map(f => `/uploads/${f.filename}`));
        }
        res.redirect(getSafeEventRedirect(req, 'Kon evenement niet bijwerken', true));
    }
};

exports.toggleEventPublic = async (req, res) => {
    try {
        const event = await Event.findByPk(req.params.id);
        if (event) {
            const newShow = !event.showOnPublicPage;
            await event.update({
                showOnPublicPage: newShow,
                isPrivate: newShow ? false : event.isPrivate
            });
        }
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.json({
                success: true,
                showOnPublicPage: event ? event.showOnPublicPage : false,
                isPrivate: event ? event.isPrivate : false
            });
        }
        res.redirect(getSafeEventRedirect(req, 'Zichtbaarheid op startpagina aangepast.'));
    } catch (error) {
        console.error('Error toggling event public status:', error);
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.status(500).json({ success: false, error: 'Kon status niet wijzigen' });
        }
        res.redirect(getSafeEventRedirect(req, 'Kon status niet wijzigen', true));
    }
};

exports.deleteEvent = async (req, res) => {
    try {
        const event = await Event.findByPk(req.params.id);
        if (event) {
            const oldSources = [event.description, event.attachments];
            await event.destroy();
            await ImageCleanupService.deleteImagesIfUnused(oldSources);
        }
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.json({ success: true });
        }
        res.redirect(getSafeEventRedirect(req, 'Activiteit verwijderd.'));
    } catch (error) {
        console.error('Error deleting event:', error);
        if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
            return res.status(500).json({ success: false, error: 'Kon evenement niet verwijderen' });
        }
        res.redirect(getSafeEventRedirect(req, 'Kon evenement niet verwijderen', true));
    }
};

exports.getInfo = (req, res) => {
    res.render('admin/info', { title: 'Handleiding', user: req.user });
};

const getChiroGroupOrderLiteral = () => sequelize.literal(`CASE LOWER(TRIM("Registration"."group"))
    WHEN 'ribbel' THEN 1
    WHEN 'ribbels' THEN 1
    WHEN 'speelclub' THEN 2
    WHEN 'speelclubbers' THEN 2
    WHEN 'rakwi' THEN 3
    WHEN 'rakwis' THEN 3
    WHEN 'rakwi''s' THEN 3
    WHEN 'tito' THEN 4
    WHEN 'titos' THEN 4
    WHEN 'tito''s' THEN 4
    WHEN 'keti' THEN 5
    WHEN 'ketis' THEN 5
    WHEN 'keti''s' THEN 5
    WHEN 'aspi' THEN 6
    WHEN 'aspis' THEN 6
    WHEN 'aspi''s' THEN 6
    WHEN 'leiding' THEN 7
    WHEN 'hoofdleiding' THEN 7
    ELSE 8
END`);

exports.getRegistrations = async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const currentPeriod = await PeriodService.getCurrentPeriod();
        
        // 1. Get all unique periods from DB with counts
        const periodsData = await Registration.findAll({
            attributes: [
                'period',
                [sequelize.fn('COUNT', sequelize.col('id')), 'count']
            ],
            group: ['period'],
            order: [['period', 'DESC']],
            raw: true
        });

        // Map to objects with period and count
        let allPeriods = periodsData.map(p => ({
            period: p.period,
            count: parseInt(p.count) || 0
        })).filter(p => p.period);

        // Ensure current period is in the list even if no registrations yet
        if (!allPeriods.some(p => p.period === currentPeriod)) {
            allPeriods.unshift({ period: currentPeriod, count: 0 });
        }

        // 2. Determine filter settings
        const selectedPeriod = req.query.period || currentPeriod;
        const searchQuery = (req.query.search || '').trim();
        
        // Sorting
        const sortField = req.query.sort || 'default';
        const sortDirection = req.query.direction === 'DESC' ? 'DESC' : 'ASC';

        const groupOrderCase = getChiroGroupOrderLiteral();

        let order = [];
        switch (sortField) {
            case 'name':
                order = [['lastName', sortDirection], ['firstName', sortDirection]];
                break;
            case 'group':
            case 'default':
                order = [
                    [groupOrderCase, sortDirection],
                    ['type', 'DESC'],
                    ['lastName', 'ASC'],
                    ['firstName', 'ASC']
                ];
                break;
            case 'birthdate':
                order = [
                    [sequelize.literal('CASE WHEN "Registration"."birthdate" IS NULL THEN 1 ELSE 0 END'), 'ASC'],
                    ['birthdate', sortDirection === 'DESC' ? 'ASC' : 'DESC'],
                    ['lastName', 'ASC'],
                    ['firstName', 'ASC']
                ];
                break;
            case 'type': {
                const typeOrderCase = sequelize.literal(`CASE "Registration"."type" WHEN 'leiding' THEN 1 ELSE 2 END`);
                order = [
                    [typeOrderCase, sortDirection],
                    [groupOrderCase, 'ASC'],
                    ['lastName', 'ASC'],
                    ['firstName', 'ASC']
                ];
                break;
            }
            case 'period':
                order = [
                    ['period', sortDirection],
                    [groupOrderCase, 'ASC'],
                    ['lastName', 'ASC'],
                    ['firstName', 'ASC']
                ];
                break;
            default:
                order = [
                    [groupOrderCase, sortDirection],
                    ['type', 'DESC'],
                    ['lastName', 'ASC'],
                    ['firstName', 'ASC']
                ];
                break;
        }

        const where = {};

        // Filter by Period (unless 'all' is selected)
        if (selectedPeriod !== 'all') {
            where.period = selectedPeriod;
        }

        // Filter by Search
        if (searchQuery) {
            where[Op.or] = [
                { firstName: { [Op.like]: `%${searchQuery}%` } },
                { lastName: { [Op.like]: `%${searchQuery}%` } },
                { email: { [Op.like]: `%${searchQuery}%` } },
                { parentsNames: { [Op.like]: `%${searchQuery}%` } }
            ];
        }

        const registrations = await Registration.findAll({
            where,
            order
        });

        const regState = await SystemState.findOne({ where: { key: 'is_registration_open' } });
        const isRegistrationOpen = regState ? regState.value === 'true' : true; // Default to true if not set

        let formConfig = null;
        const configState = await SystemState.findOne({ where: { key: 'register_form_config' } });
        if (configState && configState.value) {
            try {
                const saved = JSON.parse(configState.value);
                formConfig = {
                    labels: { ...DEFAULT_REGISTER_FORM_CONFIG.labels, ...(saved.labels || {}) },
                    customQuestions: saved.customQuestions || []
                };
            } catch (e) {
                formConfig = JSON.parse(JSON.stringify(DEFAULT_REGISTER_FORM_CONFIG));
            }
        } else {
            formConfig = JSON.parse(JSON.stringify(DEFAULT_REGISTER_FORM_CONFIG));
        }

        const totalRegistrations = allPeriods.reduce((sum, p) => sum + p.count, 0);

        res.render('admin/registrations', { 
            title: 'Inschrijvingen', 
            registrations, 
            user: req.user, 
            currentPeriod, // The system's active period
            selectedPeriod, // The period being viewed
            allPeriods,
            totalRegistrations,
            searchQuery,
            sortField,
            sortDirection,
            canEdit: req.user.role === 'admin',
            isRegistrationOpen,
            formConfig
        });
    } catch (error) {
        console.error('Error fetching registrations:', error);
        res.redirect('/admin?error=Kon inschrijvingen niet ophalen');
    }
};

exports.postToggleRegistration = async (req, res) => {
    try {
        const { isOpen } = req.body;
        await SystemState.upsert({
            key: 'is_registration_open',
            value: isOpen === 'true' ? 'true' : 'false'
        });
        res.redirect('/admin/registrations?success=Inschrijvingsperiode bijgewerkt.');
    } catch (error) {
        console.error('Error toggling registration period:', error);
        res.redirect('/admin/registrations?error=Kon periode niet bijwerken.');
    }
};

exports.deleteRegistration = async (req, res) => {
    try {
        await Registration.destroy({ where: { id: req.params.id } });
        res.redirect('/admin/registrations?success=Inschrijving verwijderd.');
    } catch (error) {
        console.error('Error deleting registration:', error);
        res.redirect('/admin/registrations?error=Kon inschrijving niet verwijderen.');
    }
};

exports.exportRegistrationsExcel = async (req, res) => {
    const mode = req.query.mode || 'current'; // 'current' or 'all'
    let where = {};
    let filename = 'inschrijvingen.xlsx';

    if (mode === 'current') {
        const currentPeriod = await PeriodService.getCurrentPeriod();
        where.period = currentPeriod;
        filename = `inschrijvingen-${currentPeriod}.xlsx`;
    } else {
        // For 'all' mode, no 'where' clause is added for period, effectively getting all
        filename = 'inschrijvingen-alles.xlsx';
    }

    const registrations = await Registration.findAll({
        where: where, // Apply the filter for the period
        order: [
            [getChiroGroupOrderLiteral(), 'ASC'],
            ['type', 'ASC'],
            ['lastName', 'ASC']
        ]
    });

    // Load form config for custom question labels
    let customQuestions = [];
    try {
        const configState = await SystemState.findOne({ where: { key: 'register_form_config' } });
        if (configState && configState.value) {
            const parsed = JSON.parse(configState.value);
            customQuestions = parsed.customQuestions || [];
        }
    } catch (e) { /* ignore */ }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Inschrijvingen');

    // Define base columns
    const columns = [
        { header: 'Groep', key: 'group', width: 15 },
        { header: 'Rol', key: 'type', width: 10 },
        { header: 'Voornaam', key: 'firstName', width: 20 },
        { header: 'Achternaam', key: 'lastName', width: 20 },
        { header: 'Geboortedatum', key: 'birthdate', width: 15 },
        { header: 'Email', key: 'email', width: 30 },
        { header: '2e Email (Ouders)', key: 'secondEmail', width: 30 },
        { header: 'Telefoon (Ouders/Leiding)', key: 'primaryPhone', width: 20 },
        { header: '2e Telefoon (Ouders)', key: 'secondParentsPhone', width: 20 },
        { header: 'GSM Lid (Optioneel)', key: 'memberPhone', width: 20 },
        { header: 'Namen Ouders/Voogd', key: 'parentsNames', width: 30 },
        { header: 'Betaalmethode', key: 'paymentMethod', width: 35 },
        { header: 'Foto Toestemming', key: 'photoPermission', width: 20 },
        { header: 'Medische Info', key: 'medicalInfo', width: 40 }
    ];

    // Add custom question columns
    customQuestions.forEach(q => {
        columns.push({ header: q.label, key: 'cq_' + q.id, width: 30 });
    });

    worksheet.columns = columns;

    // Add rows
    registrations.forEach(reg => {
        const row = {
            group: reg.group,
            type: reg.type,
            firstName: reg.firstName,
            lastName: reg.lastName,
            birthdate: reg.birthdate,
            email: reg.email,
            secondEmail: reg.secondEmail || '',
            primaryPhone: reg.type === 'lid' ? reg.parentsPhone : reg.phone,
            secondParentsPhone: reg.secondParentsPhone || '',
            memberPhone: reg.memberPhone,
            parentsNames: reg.parentsNames,
            paymentMethod: reg.paymentMethod || 'Met QR code op de startdag',
            photoPermission: reg.photoPermission ? 'Ja' : 'Nee',
            medicalInfo: reg.medicalInfo
        };

        // Add custom answer values
        if (reg.customAnswers) {
            try {
                const answers = typeof reg.customAnswers === 'string' ? JSON.parse(reg.customAnswers) : reg.customAnswers;
                customQuestions.forEach(q => {
                    row['cq_' + q.id] = answers[q.id] || '';
                });
            } catch (e) { /* ignore parse errors */ }
        }

        worksheet.addRow(row);
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=' + filename);

    await workbook.xlsx.write(res);
    res.end();
};

exports.startNewPeriod = async (req, res) => {
    try {
        const newPeriod = await PeriodService.startNewPeriod();
        res.redirect('/admin/registrations?success=' + encodeURIComponent(`Nieuwe periode gestart: ${newPeriod}`));
    } catch (error) {
        console.error('Error starting new period:', error);
        res.redirect('/admin/registrations?error=Kon nieuwe periode niet starten');
    }
};

exports.deleteLastPeriod = async (req, res) => {
    try {
        const currentPeriod = await PeriodService.getCurrentPeriod();
        
        // Check if there are any registrations in the current period
        const count = await Registration.count({ where: { period: currentPeriod } });
        
        if (count > 0) {
            return res.redirect('/admin/registrations?error=' + encodeURIComponent(`Kan het laatste werkjaar niet verwijderen omdat er al ${count} inschrijvingen in staan.`));
        }

        const newPeriod = await PeriodService.deleteLastPeriod();
        res.redirect('/admin/registrations?success=' + encodeURIComponent(`Laatste werkjaar verwijderd. Huidige periode is nu: ${newPeriod}`));
    } catch (error) {
        console.error('Error deleting last period:', error);
        res.redirect('/admin/registrations?error=Kon laatste werkjaar niet verwijderen');
    }
};

exports.getEditRegistration = async (req, res) => {
    try {
        const registration = await Registration.findByPk(req.params.id);
        if (!registration) {
            return res.redirect('/admin/registrations?error=Inschrijving niet gevonden');
        }

        // Load form config to resolve custom question labels
        let formConfig = null;
        try {
            const configState = await SystemState.findOne({ where: { key: 'register_form_config' } });
            if (configState && configState.value) {
                formConfig = JSON.parse(configState.value);
            }
        } catch (e) { /* ignore */ }

        res.render('admin/edit_registration', { title: 'Bewerk Inschrijving', registration, user: req.user, formConfig });
    } catch (error) {
        console.error('Error fetching registration for edit:', error);
        res.redirect('/admin/registrations?error=Kon inschrijving niet ophalen');
    }
};

exports.updateRegistration = async (req, res) => {
    try {
        const registration = await Registration.findByPk(req.params.id);
        if (!registration) {
            return res.redirect('/admin/registrations?error=Inschrijving niet gevonden');
        }

        const { 
            firstName, lastName, birthdate, type, group, email, secondEmail,
            phone, parentsPhone, secondParentsPhone, memberPhone, parentsNames, medicalInfo, paymentMethod 
        } = req.body;

        const photoPermission = req.body.photoPermission === 'on';

        const formattedPhone = PhoneService.formatPhoneNumber(phone);
        const formattedParentsPhone = PhoneService.formatPhoneNumber(parentsPhone);
        const formattedSecondParentsPhone = PhoneService.formatPhoneNumber(secondParentsPhone);
        const formattedMemberPhone = PhoneService.formatPhoneNumber(memberPhone);

        if (formattedPhone && !PhoneService.isValidFormat(formattedPhone)) {
            return res.redirect(`/admin/registrations?error=Ongeldig telefoonformaat leiding. Gebruik: 0470 12 34 56`);
        }
        if (formattedParentsPhone && !PhoneService.isValidFormat(formattedParentsPhone)) {
            return res.redirect(`/admin/registrations?error=Ongeldig telefoonformaat ouders. Gebruik: 0470 12 34 56`);
        }
        if (formattedSecondParentsPhone && !PhoneService.isValidFormat(formattedSecondParentsPhone)) {
            return res.redirect(`/admin/registrations?error=Ongeldig tweede telefoonformaat ouders. Gebruik: 0470 12 34 56`);
        }
        if (formattedMemberPhone && !PhoneService.isValidFormat(formattedMemberPhone)) {
            return res.redirect(`/admin/registrations?error=Ongeldig telefoonformaat lid. Gebruik: 0470 12 34 56`);
        }

        const trimmedSecondEmail = (secondEmail || '').trim() || null;
        if (trimmedSecondEmail) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(trimmedSecondEmail)) {
                return res.redirect(`/admin/registrations?error=Ongeldig tweede e-mailadres.`);
            }
        }

        await registration.update({
            firstName, lastName, birthdate, type, group, email,
            secondEmail: type === 'lid' ? trimmedSecondEmail : null,
            phone: formattedPhone,
            parentsPhone: formattedParentsPhone,
            secondParentsPhone: type === 'lid' ? formattedSecondParentsPhone : null,
            memberPhone: formattedMemberPhone,
            parentsNames, medicalInfo,
            paymentMethod,
            photoPermission
        });

        res.redirect('/admin/registrations?success=Inschrijving bijgewerkt');
    } catch (error) {
        console.error('Error updating registration:', error);
        res.redirect(`/admin/registrations?error=Kon inschrijving niet bijwerken: ${encodeURIComponent(error.message)}`);
    }
};

exports.exportRegistrationsPDF = async (req, res) => {
    try {
        const mode = req.query.mode || 'current'; // 'current' or 'all'
        let where = {};
        let filename = 'ledenlijst.pdf';
        
        if (mode === 'current') {
            const currentPeriod = await PeriodService.getCurrentPeriod();
            where.period = currentPeriod;
            filename = `ledenlijst-${currentPeriod}.pdf`;
        } else {
            filename = 'ledenlijst-alles.pdf';
        }

        const registrations = await Registration.findAll({
            where,
            order: [['period', 'DESC'], [getChiroGroupOrderLiteral(), 'ASC'], ['lastName', 'ASC']]
        });

        const doc = new PDFDocument();
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
        
        doc.pipe(res);

        doc.fontSize(20).text('Ledenlijst Chiro Vreugdeland', { align: 'center' });
        doc.fontSize(12).text(`Export datum: ${new Date().toLocaleDateString('nl-BE')}`, { align: 'center' });
        if (mode === 'current') {
             doc.text(`Periode: ${where.period}`, { align: 'center' });
        }
        doc.moveDown();

        registrations.forEach((reg) => {
            if (doc.y > 700) doc.addPage();
            
            doc.fontSize(12).font('Helvetica-Bold').text(`${reg.firstName} ${reg.lastName} (${reg.group})`);
            doc.fontSize(10).font('Helvetica').text(`Periode: ${reg.period || 'Onbekend'} - Type: ${reg.type}`);
            let emailText = `Email: ${reg.email}`;
            if (reg.secondEmail) emailText += ` | 2e: ${reg.secondEmail}`;
            doc.text(emailText);
            let phoneText = `Telefoon: ${reg.type === 'lid' ? reg.parentsPhone : reg.phone}`;
            if (reg.type === 'lid' && reg.secondParentsPhone) phoneText += ` | 2e: ${reg.secondParentsPhone}`;
            doc.text(phoneText);
            doc.text(`Betaalmethode: ${reg.paymentMethod || 'Met QR code op de startdag'}`);
            if (reg.medicalInfo) doc.fillColor('red').text(`Medisch: ${reg.medicalInfo}`).fillColor('black');
            doc.moveDown(0.5);
        });

        doc.end();

    } catch (error) {
        console.error('Error exporting PDF:', error);
        // If headers sent, we can't redirect. But usually PDF generation is fast.
        if (!res.headersSent) {
            res.redirect('/admin/registrations?error=Kon PDF niet genereren');
        }
    }
};

exports.resetRegistrations = async (req, res) => {
    try {
        await Registration.destroy({ where: {}, truncate: false }); // SQLite truncate workaround
        res.redirect('/admin?success=Ledenlijst succesvol gewist.');
    } catch (error) {
        console.error('Reset Registrations Error:', error);
        res.redirect('/admin?error=Kon ledenlijst niet wissen.');
    }
};

exports.triggerBackup = (req, res) => {
    // Execute the existing backup script
    exec('node scripts/backup.js', (error, stdout, stderr) => {
        if (error) {
            console.error(`Backup error: ${error.message}`);
            return res.redirect('/admin?error=Backup mislukt: ' + encodeURIComponent(error.message));
        }
        console.log(`Backup output: ${stdout}`);
        res.redirect('/admin?success=Backup succesvol gemaakt!');
    });
};

exports.testPush = async (req, res) => {
    try {
        const users = await User.findAll();
        const messageData = {
            title: 'Testmelding',
            body: 'PWA push werkt!',
            url: '/feed'
        };

        const promises = users.map(user => NotificationService.sendIndividualNotification(user, messageData));
        await Promise.allSettled(promises);

        res.redirect('/admin?success=' + encodeURIComponent(`Test push verstuurd naar ${users.length} gebruikers (check logs voor details).`));
    } catch (error) {
        console.error('Test Push Error:', error);
        res.redirect('/admin?error=' + encodeURIComponent('Kon testmelding niet verzenden'));
    }
};

exports.resetWebsite = async (req, res) => {
    const { password } = req.body;
    
    if (!req.user) return res.redirect('/auth/login');

    try {
        const isMatch = await req.user.validatePassword(password);
        if (!isMatch) {
            return res.redirect('/admin?error=Fout wachtwoord. Reset geannuleerd.');
        }

        // Delete all data except Users and Uploads (Uploads are files, not DB)
        await Promise.all([
            Registration.destroy({ where: {}, truncate: false }),
            Leader.destroy({ where: {}, truncate: false }),
            Event.destroy({ where: {}, truncate: false }),
            PageContent.destroy({ where: {}, truncate: false })
        ]);

        // Delete all uploads (except .gitkeep)
        const uploadsDir = path.join(__dirname, '../public/uploads');
        const feedUploadsDir = path.join(__dirname, '../public/feed_uploads');

        const clearDir = (dirPath) => {
            if (!fs.existsSync(dirPath)) return;
            const files = fs.readdirSync(dirPath);
            for (const file of files) {
                if (file !== '.gitkeep') {
                    const fullPath = path.join(dirPath, file);
                    const stats = fs.statSync(fullPath);
                    if (stats.isDirectory()) {
                        fs.rmSync(fullPath, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(fullPath);
                    }
                }
            }
        };

        clearDir(uploadsDir);
        clearDir(feedUploadsDir);

        res.redirect('/admin?success=Website volledig gereset (inclusief afbeeldingen).');
    } catch (error) {
        console.error('Reset Website Error:', error);
        res.redirect('/admin?error=Er ging iets mis bij het resetten.');
    }
};

exports.getUsers = async (req, res) => {
    try {
        const users = await User.findAll({
            where: {
                username: { [require('sequelize').Op.ne]: 'admin' } // Exclude 'admin'
            },
            attributes: ['id', 'username', 'role', 'isActive', 'profilePicture', 'email'],
            include: [{
                model: FeedGroup,
                as: 'accessibleGroups',
                attributes: ['id', 'name', 'year'],
                through: { attributes: [] }
            }],
            order: [
                [sequelize.literal(`CASE "User"."role"
                    WHEN 'admin' THEN 1
                    WHEN 'media' THEN 2
                    WHEN 'leader' THEN 3
                    WHEN 'kookmoeke' THEN 4
                    ELSE 5
                END`), 'ASC'],
                ['username', 'ASC']
            ]
        });
        const groups = await FeedGroup.findAll({ order: [['year', 'DESC'], ['name', 'ASC']] });
        res.render('admin/users', { title: 'Beheer Gebruikers', users, groups, user: req.user });
    } catch (error) {
        console.error('Error getting users:', error);
        res.redirect('/admin');
    }
};

exports.postUser = async (req, res) => {
    const { username, password, role } = req.body;
    try {
        const name = (username || '').trim().toLowerCase();
        if (!name || !password) {
            return res.redirect('/admin/users?error=Vul een gebruikersnaam en wachtwoord in');
        }
        const exists = await User.findOne({ where: { username: name } });
        if (exists) {
            return res.redirect('/admin/users?error=Gebruikersnaam bestaat al');
        }
        const newUser = await User.create({ username: name, password, role, firstLogin: role === 'kookmoeke' ? false : true });

        // Assign groups if explicitly selected, or auto-assign to latest group if not admin/kookmoeke
        if (role !== 'admin' && role !== 'kookmoeke') {
            if (req.body.hasExplicitGroups === '1') {
                const selected = req.body.groups;
                let selectedIds = [];
                if (Array.isArray(selected)) selectedIds = selected.map(id => parseInt(id)).filter(Boolean);
                else if (selected) selectedIds = [parseInt(selected)].filter(Boolean);
                if (selectedIds.length > 0) {
                    await UserGroupAccess.bulkCreate(selectedIds.map(gid => ({
                        userId: newUser.id,
                        feedGroupId: gid,
                        role: 'member'
                    })));
                }
            } else {
                const latestGroup = await FeedGroup.findOne({
                    order: [['year', 'DESC'], ['createdAt', 'DESC']]
                });
                if (latestGroup) {
                    await UserGroupAccess.create({
                        userId: newUser.id,
                        feedGroupId: latestGroup.id,
                        role: 'member'
                    });
                }
            }
        }

        res.redirect('/admin/users?success=' + encodeURIComponent(`Gebruiker "${name}" succesvol toegevoegd!`));
    } catch (error) {
        console.error('Error creating user:', error);
        res.redirect('/admin/users?error=Kon gebruiker niet aanmaken');
    }
};

exports.deleteUser = async (req, res) => {
    if (req.params.id == req.user.id) {
        return res.redirect('/admin/users?error=Je kan jezelf niet verwijderen.');
    }
    try {
        const targetId = parseInt(req.params.id);
        const user = await User.findByPk(targetId);
        if (user) {
            const [userPosts, userGames, userKampboekje] = await Promise.all([
                Post.findAll({ where: { authorId: user.id }, attributes: ['content', 'attachments'], raw: true }),
                Game.findAll({ where: { authorId: user.id }, attributes: ['description', 'howItWorks', 'supplies', 'attachments'], raw: true }),
                KampboekjeEntry.findAll({ where: { authorId: user.id }, attributes: ['content', 'images'], raw: true })
            ]);
            const candidatePaths = [user.profilePicture, userPosts, userGames, userKampboekje];
            await user.destroy();
            await ImageCleanupService.deleteImagesIfUnused(candidatePaths);
        }
        res.redirect('/admin/users?success=' + encodeURIComponent('Gebruiker verwijderd.'));
    } catch (error) {
        console.error('Error deleting user:', error);
        res.redirect('/admin/users?error=Kon gebruiker niet verwijderen.');
    }
};

exports.toggleUserStatus = async (req, res) => {
    if (req.params.id == req.user.id) {
        return res.redirect('/admin/users?error=Je kan jezelf niet deactiveren.');
    }
    try {
        const target = await User.findByPk(req.params.id);
        let statusMsg = 'Status bijgewerkt.';
        if (target) {
            // Toggle isActive. If it's null/undefined, treat as true (active), so toggle to false.
            // If it is false, toggle to true.
            // But DB default is true.
            const currentStatus = target.isActive === false ? false : true;
            const newStatus = !currentStatus;
            const updates = { isActive: newStatus };
            if (!newStatus) {
                // If deactivated/archived, rotate calendarToken so old subscriptions immediately stop working
                updates.calendarToken = crypto.randomBytes(24).toString('hex');
                statusMsg = `"${target.username}" verplaatst naar inactief / oud-leiding.`;
            } else {
                statusMsg = `"${target.username}" is weer actief gemaakt!`;
            }
            await target.update(updates);
        }
        res.redirect('/admin/users?success=' + encodeURIComponent(statusMsg));
    } catch (error) {
        console.error('Error toggling user status:', error);
        res.redirect('/admin/users?error=Kon status niet wijzigen.');
    }
};

exports.getFeedGroups = async (req, res) => {
    try {
        const groups = await FeedGroup.findAll({
            include: [{
                model: User,
                as: 'members',
                attributes: ['id', 'username']
            }],
            order: [['year', 'DESC'], ['name', 'ASC']]
        });
        const allUsers = await User.findAll({
            where: {
                isActive: true,
                username: { [require('sequelize').Op.ne]: 'admin' }
            },
            attributes: ['id', 'username'],
            order: [['username', 'ASC']]
        });
        res.render('admin/feedgroups', { title: 'Leidingshoekjes', groups, allUsers, user: req.user });
    } catch (error) {
        console.error('Error getting feed groups:', error);
        res.redirect('/admin');
    }
};

exports.postFeedGroup = async (req, res) => {
    try {
        let { name, year, description, userIds } = req.body;
        name = (name || '').trim();
        const base = (name + (year ? '-' + year : '')).toLowerCase();
        const slug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!name) return res.redirect('/admin/feedgroups?error=Naam vereist');
        const isEvent = false;
        const group = await FeedGroup.create({ name, year, description, slug, isEvent });

        // Save access for selected users
        const targetUserIds = new Set();
        if (userIds) {
            const ids = Array.isArray(userIds) ? userIds : [userIds];
            ids.forEach(id => targetUserIds.add(parseInt(id)));
        }

        if (targetUserIds.size > 0) {
            await UserGroupAccess.bulkCreate(
                Array.from(targetUserIds).map(uid => ({
                    userId: uid,
                    feedGroupId: group.id,
                    role: 'member'
                }))
            );
        }

        res.redirect('/admin/feedgroups');
    } catch (error) {
        console.error('Error creating feed group:', error);
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.redirect('/admin/feedgroups?error=Een groep met deze naam/jaar combinatie bestaat al.');
        }
        res.redirect('/admin/feedgroups?error=Kon groep niet aanmaken');
    }
};

exports.updateFeedGroup = async (req, res) => {
    try {
        const { id } = req.params;
        let { name, year, description, userIds } = req.body;
        const group = await FeedGroup.findByPk(id);
        if (!group) return res.redirect('/admin/feedgroups?error=Niet gevonden');

        name = (name || '').trim();
        const base = (name + (year ? '-' + year : '')).toLowerCase();
        const slug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const isEvent = group.isEvent || false;

        if (!name) return res.redirect('/admin/feedgroups?error=Naam vereist');

        await group.update({ name, year, description, slug, isEvent });

        // Sync access
        const targetUserIds = new Set();
        if (userIds) {
            const ids = Array.isArray(userIds) ? userIds : [userIds];
            ids.forEach(id => targetUserIds.add(parseInt(id)));
        }

        await UserGroupAccess.destroy({ where: { feedGroupId: group.id } });
        if (targetUserIds.size > 0) {
            await UserGroupAccess.bulkCreate(
                Array.from(targetUserIds).map(uid => ({
                    userId: uid,
                    feedGroupId: group.id,
                    role: 'member'
                }))
            );
        }

        res.redirect('/admin/feedgroups?success=Aangepast');
    } catch (error) {
        console.error('Error updating feed group:', error);
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.redirect('/admin/feedgroups?error=Een groep met deze naam/jaar combinatie bestaat al.');
        }
        res.redirect('/admin/feedgroups?error=Kon groep niet bijwerken');
    }
};

exports.deleteFeedGroup = async (req, res) => {
    try {
        const group = await FeedGroup.findByPk(req.params.id);
        if (group) {
            const groupPosts = await Post.findAll({
                where: { groupId: group.id },
                attributes: ['content', 'attachments'],
                raw: true
            });
            const candidatePaths = [group.bannerImage, group.description, groupPosts];
            await group.destroy();
            await ImageCleanupService.deleteImagesIfUnused(candidatePaths);
        }
        res.redirect('/admin/feedgroups');
    } catch (error) {
        console.error('Error deleting feed group:', error);
        res.redirect('/admin/feedgroups?error=Kon groep niet verwijderen');
    }
};

exports.getEditUser = async (req, res) => {
    try {
        const target = await User.findByPk(req.params.id);
        if (!target) return res.redirect('/admin/users');
        const groups = await FeedGroup.findAll({ order: [['year', 'DESC'], ['name', 'ASC']] });
        const access = await UserGroupAccess.findAll({ where: { userId: target.id } });
        const accessIds = access.map(a => a.feedGroupId);
        res.render('admin/edit_user', { title: 'Gebruiker bewerken', target, groups, accessIds, user: req.user });
    } catch (error) {
        console.error('Error loading edit user:', error);
        res.redirect('/admin/users');
    }
};

exports.updateUser = async (req, res) => {
    try {
        const target = await User.findByPk(req.params.id);
        if (!target) return res.redirect('/admin/users');
        
        const updates = { role: req.body.role || target.role };
        
        // Handle username update
        if (req.body.username) {
            const newUsername = req.body.username.trim().toLowerCase();
            if (newUsername && newUsername !== target.username) {
                // Check uniqueness
                const exists = await User.findOne({ 
                    where: { 
                        username: newUsername,
                        id: { [require('sequelize').Op.ne]: target.id }
                    } 
                });
                
                if (exists) {
                    if (req.body.fromModal === '1') {
                        return res.redirect('/admin/users?error=Gebruikersnaam bestaat al');
                    }
                    return res.redirect(`/admin/users/${target.id}/edit?error=Gebruikersnaam bestaat al`);
                }
                updates.username = newUsername;
            }
        }

        const role = updates.role;
        
        // Handle password update if provided
        if (req.body.password && req.body.password.trim() !== '') {
            updates.password = req.body.password.trim();
        }

        await target.update(updates);

        const selected = req.body.groups;
        // Normalize to array of integers
        let selectedIds = [];
        if (Array.isArray(selected)) selectedIds = selected.map(id => parseInt(id));
        else if (selected) selectedIds = [parseInt(selected)];

        // Admins have access to all implicitly; clear explicit entries
        await UserGroupAccess.destroy({ where: { userId: target.id } });

        if (role !== 'admin' && role !== 'kookmoeke' && selectedIds.length > 0) {
            await UserGroupAccess.bulkCreate(selectedIds.map(gid => ({ userId: target.id, feedGroupId: gid, role: 'member' })));
        }

        res.redirect('/admin/users?success=' + encodeURIComponent(`Gebruiker "${updates.username || target.username}" succesvol bijgewerkt!`));
    } catch (error) {
        console.error('Error updating user:', error);
        res.redirect('/admin/users?error=Kon gebruiker niet bijwerken');
    }
};

exports.getEmailTool = async (req, res) => {
    try {
        const currentPeriod = await PeriodService.getCurrentPeriod();
        const periodsData = await Registration.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('period')), 'period']],
            order: [['period', 'DESC']],
            raw: true
        });
        const periods = periodsData.map(p => p.period).filter(p => p);
        if (!periods.includes(currentPeriod)) periods.unshift(currentPeriod);

        res.render('admin/email_tool', { 
            title: 'Email Tool', 
            user: req.user, 
            periods, 
            currentPeriod 
        });
    } catch (error) {
        console.error('Error loading email tool:', error);
        res.redirect('/admin?error=Kon email tool niet laden');
    }
};

exports.postSendEmail = async (req, res) => {
    try {
        const { subject, body, recipient_type, individual_email, group_selection } = req.body;
        let selectedPeriods = req.body['periods[]'];

        let recipients = [];

        if (recipient_type === 'individual') {
            if (!individual_email) throw new Error('Geen email adres ingevuld.');
            recipients.push(individual_email.trim());
        } else {
            // Group Selection
            const where = {};

            // Handle multiple periods
            if (selectedPeriods) {
                if (!Array.isArray(selectedPeriods)) selectedPeriods = [selectedPeriods];
                where.period = { [require('sequelize').Op.in]: selectedPeriods };
            }

            // Determine types to fetch
            let typesToFetch = [];
            if (group_selection === 'leiding') typesToFetch = ['leiding'];
            else if (group_selection === 'leden_ouders') typesToFetch = ['lid'];
            else if (group_selection === 'iedereen') typesToFetch = ['lid', 'leiding'];

            if (typesToFetch.length > 0) {
                where.type = { [require('sequelize').Op.in]: typesToFetch };
            }

            const registrations = await Registration.findAll({
                where,
                attributes: ['email']
            });

            // Extract and dedup emails
            const emails = registrations.map(r => r.email).filter(e => e && e.includes('@')); // Basic validation
            recipients = [...new Set(emails)]; // Deduplicate
        }
        if (recipients.length === 0) {
            return res.redirect('/admin/email?error=Geen ontvangers gevonden voor deze selectie.');
        }

        // Create HTML content
        const htmlContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 0; background-color: #f4f4f4; }
                    .container { max-width: 600px; margin: 20px auto; background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
                    .header { background-color: #db0029; color: #ffffff; padding: 30px 20px; text-align: center; }
                    .header h1 { margin: 0; font-size: 24px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; }
                    .content { padding: 30px; color: #333333; line-height: 1.6; }
                    .content img { max-width: 100%; height: auto; }
                    .footer { background-color: #333333; color: #cccccc; padding: 20px; text-align: center; font-size: 12px; }
                    .footer a { color: #cccccc; text-decoration: underline; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>${process.env.ORG_NAME || process.env.ORGANIZATION_NAME || 'Chiro Vreugdeland'}</h1>
                    </div>
                    <div class="content">
                        ${body}
                    </div>
                    <div class="footer">
                        <p>&copy; ${new Date().getFullYear()} ${process.env.ORG_FULL_NAME || 'Chiro Vreugdeland Meeuwen'}</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        const defaultFrom = `"${process.env.ORG_NAME || 'Chiro Vreugdeland'}" <${process.env.SMTP_USER || process.env.CONTACT_EMAIL || 'noreply@example.com'}>`;
        const mailOptions = {
            subject: subject,
            html: htmlContent,
            from: process.env.MAIL_FROM || defaultFrom
        };

        if (recipient_type === 'individual') {
            mailOptions.to = recipients[0];
        } else {
            mailOptions.to = process.env.MAIL_FROM || process.env.SMTP_USER || process.env.CONTACT_EMAIL || 'noreply@example.com';
            mailOptions.bcc = recipients;
        }

        await sendMail(mailOptions);

        res.redirect(`/admin/email?success=Email succesvol verzonden naar ${recipients.length} ontvangers.`);

    } catch (error) {
        console.error('Error sending admin email:', error);
        res.redirect('/admin/email?error=' + encodeURIComponent('Fout bij verzenden: ' + error.message));
    }
};
