const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const VIEWS_DIR = path.resolve(__dirname, '..', 'views');

const MANAGED_UPLOAD_DIRS = [
    path.resolve(PUBLIC_DIR, 'uploads'),
    path.resolve(PUBLIC_DIR, 'feed_uploads'),
    path.resolve(PUBLIC_DIR, 'game_uploads')
];

const IMAGE_EXTENSIONS = new Set([
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.webp',
    '.avif',
    '.bmp',
    '.heic',
    '.heif',
    '.svg'
]);

const UPLOAD_PATH_REGEX = /(?:https?:\/\/[^"'\s<>)]+)?\/?(?:uploads\/(?:profiles\/|feed\/)?|feed_uploads\/|game_uploads\/)[^"'\s<>\\?#)\]}]+/gi;

class ImageCleanupService {
    static _viewImageCache = null;

    /**
     * Normalize a raw image URL or path to its canonical site-relative web path,
     * or return null if it is not a valid managed image path.
     * @param {string} rawPath
     * @returns {string|null}
     */
    static normalizeImagePath(rawPath) {
        if (typeof rawPath !== 'string') return null;

        let candidate = rawPath.trim();
        if (!candidate || candidate.includes('\0')) return null;

        // Unescape JSON-escaped slashes and normalize backslashes
        candidate = candidate.replace(/\\\//g, '/').replace(/\\/g, '/');

        // Extract pathname if a full URL was provided
        if (/^https?:\/\//i.test(candidate)) {
            try {
                const parsed = new URL(candidate);
                candidate = parsed.pathname || '';
            } catch (_) {
                return null;
            }
        }

        // Strip query string and hash fragment
        candidate = candidate.split(/[?#]/)[0].trim();
        if (!candidate) return null;

        // Strip leading ./ if present
        candidate = candidate.replace(/^\.\//, '');

        // Safe URI decoding
        try {
            candidate = decodeURIComponent(candidate);
        } catch (_) {
            // Keep original string if malformed URI sequence
        }

        if (!candidate || candidate.includes('\0') || candidate.includes('..')) {
            return null;
        }

        // Collapse duplicate slashes and ensure leading /
        candidate = '/' + candidate.replace(/^\/+/, '').replace(/\/{2,}/g, '/');

        // Normalize legacy /uploads/feed/... -> /feed_uploads/...
        if (candidate.startsWith('/uploads/feed/')) {
            candidate = '/feed_uploads/' + candidate.slice('/uploads/feed/'.length);
        }

        // Must belong to one of the managed upload prefixes
        const isManagedPrefix =
            candidate.startsWith('/uploads/') ||
            candidate.startsWith('/feed_uploads/') ||
            candidate.startsWith('/game_uploads/');

        if (!isManagedPrefix) return null;

        // Validate disk containment inside one of the managed upload directories
        const diskPath = path.resolve(PUBLIC_DIR, candidate.slice(1));
        const isContained = MANAGED_UPLOAD_DIRS.some(
            dir => diskPath.startsWith(dir + path.sep)
        );
        if (!isContained) return null;

        // Never treat non-image files as deletable images
        const ext = path.extname(candidate).toLowerCase();
        if (!IMAGE_EXTENSIONS.has(ext)) return null;

        return candidate;
    }

    /**
     * Recursively extract canonical managed image paths from strings, arrays, sets, or objects.
     * @param {*} value
     * @param {Set<string>} [resultSet]
     * @returns {Set<string>}
     */
    static extractImagePaths(value, resultSet = new Set()) {
        if (value === null || value === undefined) return resultSet;

        if (typeof value === 'string') {
            const unescaped = value.replace(/\\\//g, '/');

            // Also test direct path string in case it has spaces or unusual valid characters
            const direct = this.normalizeImagePath(unescaped);
            if (direct) {
                resultSet.add(direct);
            }

            const matches = unescaped.match(UPLOAD_PATH_REGEX);
            if (matches) {
                for (const rawMatch of matches) {
                    const cleaned = rawMatch.replace(/[,;.:!]+$/, '');
                    const normalized = this.normalizeImagePath(cleaned);
                    if (normalized) {
                        resultSet.add(normalized);
                    }
                }
            }
            return resultSet;
        }

        if (Array.isArray(value) || value instanceof Set) {
            for (const item of value) {
                this.extractImagePaths(item, resultSet);
            }
            return resultSet;
        }

        if (typeof value === 'object') {
            for (const val of Object.values(value)) {
                this.extractImagePaths(val, resultSet);
            }
        }

        return resultSet;
    }

    /**
     * Recursively collect all managed image paths hardcoded in EJS view templates.
     * @param {boolean} [useCache=true]
     * @returns {Set<string>}
     */
    static getViewReferencedImagePaths(useCache = true) {
        if (useCache && this._viewImageCache) {
            return new Set(this._viewImageCache);
        }

        const refs = new Set();
        const scanDir = (dir) => {
            if (!fs.existsSync(dir)) return;
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const entry of entries) {
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    scanDir(fullPath);
                } else if (entry.isFile() && entry.name.endsWith('.ejs')) {
                    try {
                        const content = fs.readFileSync(fullPath, 'utf8');
                        this.extractImagePaths(content, refs);
                    } catch (err) {
                        console.error(`[ImageCleanup] Failed reading view ${fullPath}:`, err.message);
                    }
                }
            }
        };

        scanDir(VIEWS_DIR);
        if (useCache) {
            this._viewImageCache = new Set(refs);
        }
        return refs;
    }

    /**
     * Query all database models and view templates for every managed image path currently in use.
     * @returns {Promise<Set<string>>}
     */
    static async getAllReferencedImagePaths() {
        const {
            Leader,
            User,
            PageContent,
            CustomPage,
            Form,
            FormResponse,
            Event,
            FeedGroup,
            Post,
            Comment,
            KampboekjeEntry,
            Game,
            Announcement,
            SystemState,
            Quote
        } = require('../models');

        const queryModel = (Model, attributes) => {
            if (!Model) return Promise.resolve([]);
            return Model.findAll({ attributes, raw: true });
        };

        const modelResults = await Promise.all([
            queryModel(Leader, ['image', 'extra_info']),
            queryModel(User, ['profilePicture']),
            queryModel(PageContent, ['content']),
            queryModel(CustomPage, ['bannerImage', 'content']),
            queryModel(Form, ['bannerImage', 'description', 'fields']),
            queryModel(FormResponse, ['data']),
            queryModel(Event, ['description', 'attachments']),
            queryModel(FeedGroup, ['bannerImage', 'description']),
            queryModel(Post, ['content', 'attachments']),
            queryModel(Comment, ['content']),
            queryModel(KampboekjeEntry, ['content', 'images']),
            queryModel(Game, ['description', 'howItWorks', 'supplies', 'attachments']),
            queryModel(Announcement, ['content']),
            queryModel(SystemState, ['value']),
            queryModel(Quote, ['text'])
        ]);

        const referenced = this.getViewReferencedImagePaths();
        for (const rows of modelResults) {
            this.extractImagePaths(rows, referenced);
        }

        return referenced;
    }

    /**
     * Resolve a canonical web path to a verified disk path inside a managed upload directory.
     * @param {string} canonicalPath
     * @returns {string|null}
     */
    static _resolveManagedDiskPath(canonicalPath) {
        const normalized = this.normalizeImagePath(canonicalPath);
        if (!normalized) return null;
        const diskPath = path.resolve(PUBLIC_DIR, normalized.slice(1));
        const isContained = MANAGED_UPLOAD_DIRS.some(
            dir => diskPath.startsWith(dir + path.sep)
        );
        return isContained ? diskPath : null;
    }

    /**
     * Delete candidate images from disk ONLY if they are no longer referenced anywhere in DB or views.
     * Never throws; errors are logged so HTTP handlers are never disrupted.
     * @param {*} candidates
     * @returns {Promise<{ deleted: string[], kept: string[] }>}
     */
    static async deleteImagesIfUnused(candidates) {
        const deleted = [];
        const kept = [];

        try {
            const candidateSet = this.extractImagePaths(candidates);
            if (candidateSet.size === 0) {
                return { deleted, kept };
            }

            const referenced = await this.getAllReferencedImagePaths();

            for (const canonicalPath of candidateSet) {
                if (referenced.has(canonicalPath)) {
                    kept.push(canonicalPath);
                    continue;
                }

                const diskPath = this._resolveManagedDiskPath(canonicalPath);
                if (!diskPath) continue;

                try {
                    const stats = await fs.promises.stat(diskPath);
                    if (!stats.isFile()) continue;
                    await fs.promises.unlink(diskPath);
                    console.log(`[ImageCleanup] Deleted unused image: ${canonicalPath}`);
                    deleted.push(canonicalPath);
                } catch (err) {
                    if (err && err.code !== 'ENOENT') {
                        console.error(`[ImageCleanup] Error deleting ${canonicalPath}:`, err.message);
                    }
                }
            }
        } catch (err) {
            console.error('[ImageCleanup] Failed during deleteImagesIfUnused:', err);
        }

        return { deleted, kept };
    }

    /**
     * Compare old and new values, and delete any images that were removed and are unused elsewhere.
     * @param {*} oldValue
     * @param {*} newValue
     * @returns {Promise<{ deleted: string[], kept: string[] }>}
     */
    static async cleanupRemovedImages(oldValue, newValue) {
        try {
            const oldPaths = this.extractImagePaths(oldValue);
            if (oldPaths.size === 0) {
                return { deleted: [], kept: [] };
            }
            const newPaths = this.extractImagePaths(newValue);
            const removed = [...oldPaths].filter(p => !newPaths.has(p));
            if (removed.length === 0) {
                return { deleted: [], kept: [] };
            }
            return await this.deleteImagesIfUnused(removed);
        } catch (err) {
            console.error('[ImageCleanup] Failed during cleanupRemovedImages:', err);
            return { deleted: [], kept: [] };
        }
    }

    /**
     * Sweep upload folders for orphaned images that are not referenced anywhere and older than minAgeMs.
     * @param {Object} [options]
     * @param {number} [options.minAgeMs=86400000]
     * @param {boolean} [options.dryRun=false]
     * @returns {Promise<{ deleted: string[], kept: string[], skippedRecent: string[] }>}
     */
    static async cleanupOrphanedImages({ minAgeMs = 24 * 60 * 60 * 1000, dryRun = false } = {}) {
        const deleted = [];
        const kept = [];
        const skippedRecent = [];

        try {
            const referenced = await this.getAllReferencedImagePaths();
            const now = Date.now();

            const scanTargets = [
                { dir: path.resolve(PUBLIC_DIR, 'uploads'), prefix: 'uploads', skipManualMediaPrefix: true },
                { dir: path.resolve(PUBLIC_DIR, 'uploads', 'profiles'), prefix: 'uploads/profiles', skipManualMediaPrefix: false },
                { dir: path.resolve(PUBLIC_DIR, 'feed_uploads'), prefix: 'feed_uploads', skipManualMediaPrefix: false },
                { dir: path.resolve(PUBLIC_DIR, 'game_uploads'), prefix: 'game_uploads', skipManualMediaPrefix: false }
            ];

            for (const target of scanTargets) {
                if (!fs.existsSync(target.dir)) continue;

                let entries;
                try {
                    entries = await fs.promises.readdir(target.dir, { withFileTypes: true });
                } catch (readErr) {
                    console.error(`[ImageCleanup] Could not read directory ${target.dir}:`, readErr.message);
                    continue;
                }

                for (const entry of entries) {
                    if (!entry.isFile()) continue;
                    if (entry.name === '.gitkeep') continue;

                    // Preserve manual uploads from /admin/uploads ("Bestanden & Foto's")
                    if (target.skipManualMediaPrefix && entry.name.startsWith('file-')) {
                        continue;
                    }

                    const ext = path.extname(entry.name).toLowerCase();
                    if (!IMAGE_EXTENSIONS.has(ext)) continue;

                    const canonicalPath = this.normalizeImagePath(`/${target.prefix}/${entry.name}`);
                    if (!canonicalPath) continue;

                    if (referenced.has(canonicalPath)) {
                        kept.push(canonicalPath);
                        continue;
                    }

                    const fullPath = path.join(target.dir, entry.name);
                    try {
                        const stats = await fs.promises.stat(fullPath);
                        if (!stats.isFile()) continue;

                        if (now - stats.mtimeMs < minAgeMs) {
                            skippedRecent.push(canonicalPath);
                            continue;
                        }

                        if (!dryRun) {
                            await fs.promises.unlink(fullPath);
                            console.log(`[ImageCleanup] Orphan sweep deleted: ${canonicalPath}`);
                        }
                        deleted.push(canonicalPath);
                    } catch (fileErr) {
                        if (fileErr && fileErr.code !== 'ENOENT') {
                            console.error(`[ImageCleanup] Error processing orphan ${canonicalPath}:`, fileErr.message);
                        }
                    }
                }
            }
        } catch (err) {
            console.error('[ImageCleanup] Failed during cleanupOrphanedImages:', err);
        }

        return { deleted, kept, skippedRecent };
    }

    /**
     * Schedule background orphaned image cleanup on startup and every 24 hours.
     */
    static init() {
        console.log('ImageCleanupService: Initialized.');

        setTimeout(() => {
            this.cleanupOrphanedImages();
        }, 30000);

        setInterval(() => {
            this.cleanupOrphanedImages();
        }, 1000 * 60 * 60 * 24);
    }
}

module.exports = ImageCleanupService;
